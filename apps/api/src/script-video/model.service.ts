import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from '../access-policy.js'
import { AccessError } from '../access-policy.js'
import { ModelGatewayService } from '../model-gateway.service.js'
import type { ModelCapabilityView, ModelInvocationView } from '../mp-005-views.js'
import { PlatformGatewayService } from '../platform-gateway.service.js'
import { platformTraceId } from '../mp-005-contract.js'
import { currentTraceId } from '../observability-context.js'
import type { ScriptVideoHttpScope, ScriptVideoRoute } from './http-support.ts'
import { storyboardMessages, videoPrompt } from './prompts.ts'
import type { ScriptRow, ScriptSettings, TaskResult } from './types.ts'

const TERMINAL_WAIT_MS = 15_000
const POLL_MS = 40
const STORYBOARD_PURPOSE = 'script.storyboard'
const VIDEO_PURPOSE = 'media.generate'

export class ModelTaskError extends Error {
  readonly code: string
  readonly invocationId: string | undefined

  constructor(code: string, message: string, invocationId?: string) {
    super(message)
    this.name = 'ModelTaskError'
    this.code = code
    this.invocationId = invocationId
  }
}

type InvocationBody = { invocation: ModelInvocationView }
type GenerationBody = InvocationBody & {
  generation: { artifacts: unknown[] } | null
  registered: GenerationRegistration[]
}
type GenerationRegistration = {
  index: number
  assetId: string
  assetName: string
  version: { versionId: string; sha256: string; byteSize: number; contentType: string; fileName: string }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isTerminal(invocation: ModelInvocationView): boolean {
  return invocation.status !== 'pending' && invocation.status !== 'running'
}

function asModelError(error: unknown, invocationId?: string): ModelTaskError {
  if (error instanceof ModelTaskError) return error
  if (error instanceof AccessError) return new ModelTaskError(error.code, error.message, invocationId)
  return new ModelTaskError('SCRIPT_VIDEO_TASK_FAILED', '模型调用失败', invocationId)
}

function outputTextOf(invocation: ModelInvocationView): string {
  if (invocation.status !== 'succeeded') {
    const reason = invocation.error?.code ?? invocation.status
    throw new ModelTaskError(
      'SCRIPT_VIDEO_TASK_FAILED',
      `文本模型调用失败：${reason}`,
      invocation.invocationId,
    )
  }
  const output = invocation.output
  if (typeof output !== 'object' || output === null || Array.isArray(output)) {
    throw new ModelTaskError('SCRIPT_VIDEO_EMPTY_STORYBOARD', '没有收到拍摄提示词', invocation.invocationId)
  }
  const text = (output as Record<string, unknown>).text
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new ModelTaskError('SCRIPT_VIDEO_EMPTY_STORYBOARD', '没有收到拍摄提示词', invocation.invocationId)
  }
  return text.trim()
}

function successResult(invocation: ModelInvocationView, extra: Partial<TaskResult>): TaskResult {
  return {
    invocationId: invocation.invocationId,
    modelId: invocation.modelId,
    provider: invocation.provider,
    configVersion: invocation.configVersion,
    ...extra,
  }
}

function videoResult(invocation: ModelInvocationView, body: GenerationBody): TaskResult {
  const registration = body.registered[0]
  const artifact = body.generation?.artifacts[0] as Record<string, unknown> | undefined
  if (!registration) {
    throw new ModelTaskError('SCRIPT_VIDEO_TASK_FAILED', '视频生成未返回可用素材', invocation.invocationId)
  }
  return successResult(invocation, {
    assetId: registration.assetId,
    assetName: registration.assetName,
    assetVersionId: registration.version.versionId,
    digest: registration.version.sha256,
    byteSize: registration.version.byteSize,
    mediaType: registration.version.contentType,
    fileName: registration.version.fileName,
    ...(typeof artifact?.width === 'number' ? { width: artifact.width } : {}),
    ...(typeof artifact?.height === 'number' ? { height: artifact.height } : {}),
    ...(typeof artifact?.durationMs === 'number' ? { durationMs: artifact.durationMs } : {}),
  })
}

function videoResolution(profile: ModelCapabilityView, quality: ScriptSettings['videoQuality']) {
  const resolutions = profile.generation?.resolutions
  if (!resolutions?.length) return {}
  if (!resolutions.includes(quality)) {
    throw new ModelTaskError(
      'SCRIPT_VIDEO_RESOLUTION_UNSUPPORTED',
      `当前视频模型不支持 ${quality}，请更改清晰度或选择其他模型。`,
    )
  }
  return { resolution: quality }
}

function videoParameters(
  fields: ModelCapabilityView['parameters'],
  row: ScriptRow,
  settings: ScriptSettings,
  storyboard: string | undefined,
): Record<string, unknown> {
  if (fields.prompt?.type !== 'string') {
    throw new ModelTaskError('SCRIPT_VIDEO_PROMPT_UNSUPPORTED', '请选择支持原稿提示词的视频模型配置')
  }
  const parameters: Record<string, unknown> = {
    prompt: videoPrompt(row, settings, storyboard),
  }
  if (fields.durationSec?.type === 'integer' || fields.durationSec?.type === 'number') {
    parameters.durationSec = row.seconds
  }
  if (fields.generateAudio?.type === 'boolean') parameters.generateAudio = settings.videoGenerateAudio
  return parameters
}

export const CANCELLED = 'SCRIPT_VIDEO_CANCELLED'
export const RECEIPT_UNKNOWN = 'SCRIPT_VIDEO_RECEIPT_UNKNOWN'

function unknownReceipt(id?: string) {
  return new ModelTaskError(RECEIPT_UNKNOWN, '模型回执待核对，重试只查询原单', id)
}

function uncertain(error: unknown) {
  return (
    error instanceof AccessError &&
    ['PLATFORM_UNAVAILABLE', 'PLATFORM_RESPONSE_INVALID', 'MODEL_PROVIDER_UNAVAILABLE'].includes(error.code)
  )
}

type ModelRequest = {
  route: ScriptVideoRoute
  scope: ScriptVideoHttpScope
  profileKey: string
  idempotencyKey: string
  row: ScriptRow
  settings: ScriptSettings
  shouldStop: () => Promise<boolean>
  recovering: boolean
  invocationId: string | null
}

function checkedReceipt(current: ModelInvocationView) {
  if (current.status === 'unknown' || current.status === 'interrupted')
    throw unknownReceipt(current.invocationId)
  if (current.status === 'cancelled')
    throw new ModelTaskError(CANCELLED, '模型任务已取消', current.invocationId)
  return current
}

@Injectable()
export class ScriptVideoModelService {
  constructor(
    @Inject(ModelGatewayService) private readonly models: ModelGatewayService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}

  async listProfiles(route: ScriptVideoRoute, purpose?: string): Promise<ModelCapabilityView[]> {
    const query = purpose === undefined ? {} : { purpose }
    const result: AccessResult = await this.models.capabilities(route, query)
    const body = result.body as { profiles?: ModelCapabilityView[] }
    return body.profiles ?? []
  }

  private async waitInvocation(
    route: ScriptVideoRoute,
    invocation: ModelInvocationView,
    shouldStop?: () => Promise<boolean>,
  ): Promise<ModelInvocationView> {
    let cancelSent = false
    let current = invocation
    const deadline = Date.now() + TERMINAL_WAIT_MS
    while (!isTerminal(current)) {
      if (Date.now() >= deadline) {
        throw unknownReceipt(current.invocationId)
      }
      await sleep(POLL_MS)
      try {
        const cancel = !cancelSent && (await shouldStop?.())
        if (cancel) cancelSent = true
        const polled = cancel
          ? await this.models.cancelInvocation(route, current.invocationId, {})
          : await this.models.getInvocation(route, current.invocationId)
        current = (polled.body as InvocationBody).invocation
      } catch {
        if (Date.now() >= deadline) throw unknownReceipt(current.invocationId)
      }
    }
    return checkedReceipt(current)
  }

  private async lookup(input: ModelRequest, purpose: string): Promise<ModelInvocationView> {
    const { scope, idempotencyKey } = input
    const client = this.gateway.forModel(scope, scope.userId)
    const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
    const trace = platformTraceId(currentTraceId())
    const read = input.invocationId
      ? client.getInvocation(caller, input.invocationId, trace)
      : client.lookupInvocation(caller, idempotencyKey, trace)
    const found = await read.catch(() => {
      throw unknownReceipt(input.invocationId ?? undefined)
    })
    if (found.profileKey !== input.profileKey || found.purpose !== purpose)
      throw unknownReceipt(input.invocationId ?? undefined)
    return found
  }

  private async storyboardOrder(input: ModelRequest) {
    if (input.recovering) return this.lookup(input, STORYBOARD_PURPOSE)
    try {
      const result = await this.models.submitInvocation(input.route, {
        purpose: STORYBOARD_PURPOSE,
        profileKey: input.profileKey,
        idempotencyKey: input.idempotencyKey,
        parameters: {},
        input: { messages: storyboardMessages(input.row, input.settings) },
      })
      return (result.body as InvocationBody).invocation
    } catch (error) {
      if (!uncertain(error)) throw error
      return this.lookup(input, STORYBOARD_PURPOSE)
    }
  }

  async runStoryboard(input: ModelRequest): Promise<TaskResult> {
    try {
      const submitted = await this.storyboardOrder(input)
      const invocation = await this.waitInvocation(input.route, submitted, input.shouldStop)
      return successResult(invocation, { promptText: outputTextOf(invocation) })
    } catch (error) {
      throw asModelError(error)
    }
  }

  private async videoOrder(
    input: ModelRequest & { storyboard: string | undefined },
  ): Promise<GenerationBody> {
    if (input.recovering)
      return { invocation: await this.lookup(input, VIDEO_PURPOSE), generation: null, registered: [] }
    const profiles = await this.listProfiles(input.route, VIDEO_PURPOSE)
    const profile = profiles.find((item) => item.profileKey === input.profileKey)
    if (!profile) throw new ModelTaskError('SCRIPT_VIDEO_TASK_FAILED', '视频模型配置不可用')
    const parameters = videoParameters(profile.parameters, input.row, input.settings, input.storyboard)
    const result = await this.models
      .generateProjectArtifacts(input.route, {
        purpose: VIDEO_PURPOSE,
        profileKey: input.profileKey,
        idempotencyKey: input.idempotencyKey,
        parameters,
        kind: 'video',
        aspectRatio: input.row.ratio,
        ...videoResolution(profile, input.settings.videoQuality),
        count: 1,
      })
      .catch((error: unknown) => {
        if (uncertain(error)) throw unknownReceipt()
        throw error
      })
    return result.body as GenerationBody
  }

  async runVideo(input: ModelRequest & { storyboard: string | undefined }): Promise<TaskResult> {
    try {
      let body = await this.videoOrder(input)
      let invocation = await this.waitInvocation(input.route, body.invocation)
      if (invocation.status === 'succeeded' && (input.recovering || !isTerminal(body.invocation))) {
        const collected = (await this.models
          .collectGeneratedArtifacts(input.route, invocation.invocationId, { kind: 'video', count: '1' })
          .catch(() => {
            throw unknownReceipt(invocation.invocationId)
          })) as AccessResult
        body = collected.body as GenerationBody
        invocation = body.invocation
      }
      if (invocation.status !== 'succeeded') {
        const reason = invocation.error?.code ?? invocation.status
        throw new ModelTaskError(
          'SCRIPT_VIDEO_TASK_FAILED',
          `视频生成失败：${reason}`,
          invocation.invocationId,
        )
      }
      return videoResult(invocation, body)
    } catch (error) {
      throw asModelError(error)
    }
  }
}

import { ordinaryProfile, scriptProfile } from './video-profiles.ts'
import { ModelTaskError, unknownReceipt, uncertain, RECEIPT_UNKNOWN, CANCELLED } from './model-errors.ts'
export { ModelTaskError, CANCELLED, RECEIPT_UNKNOWN } from './model-errors.ts'
import { VideoOrderApi } from '../video-order-api.js'
import { workflowOrder, unresolved, workflowOnly } from './workflow.ts'
import { parseGenerationOutput } from '../mp-005-generation.js'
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
import type { ScriptSnapshot, ScriptRow, ScriptSettings, TaskResult, VideoPurpose } from './types.ts'

const TERMINAL_WAIT_MS = 15_000
const POLL_MS = 40
const STORYBOARD_PURPOSE = 'script.storyboard'
const MEDIA_PURPOSE = 'media.generate'

type InvocationBody = { invocation: ModelInvocationView }
type GenerationBody = InvocationBody & {
  generation: { artifacts: readonly unknown[] } | null
  registered: GenerationRegistration[]
}
type GenerationRegistration = {
  index: number
  assetId: string
  assetName: string
  version: Record<string, unknown>
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isTerminal(invocation: ModelInvocationView): boolean {
  return invocation.status !== 'pending' && invocation.status !== 'running'
}

export function asModelError(error: unknown, invocationId?: string): ModelTaskError {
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

function registeredVersion(version: Record<string, unknown>, id: string) {
  const { versionId, sha256, byteSize, contentType, fileName } = version
  if (
    typeof versionId !== 'string' ||
    typeof sha256 !== 'string' ||
    typeof byteSize !== 'number' ||
    typeof contentType !== 'string' ||
    typeof fileName !== 'string'
  )
    throw unknownReceipt(id)
  return { versionId, sha256, byteSize, contentType, fileName }
}
function videoResult(invocation: ModelInvocationView, body: GenerationBody): TaskResult {
  const registration = body.registered[0]
  const artifact = body.generation?.artifacts[0] as Record<string, unknown> | undefined
  if (!registration) {
    throw new ModelTaskError('SCRIPT_VIDEO_TASK_FAILED', '视频生成未返回可用素材', invocation.invocationId)
  }
  const { versionId, sha256, byteSize, contentType, fileName } = registeredVersion(
    registration.version,
    invocation.invocationId,
  )
  return successResult(invocation, {
    assetId: registration.assetId,
    assetName: registration.assetName,
    assetVersionId: versionId,
    digest: sha256,
    byteSize,
    mediaType: contentType,
    fileName,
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

type ModelRequest = {
  videoPurpose: VideoPurpose
  confirmation?: string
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

function checkVideoReceipt(invocation: ModelInvocationView, body?: GenerationBody) {
  const artifact = parseGenerationOutput(invocation.output, { kind: 'workflow', count: 1 })?.artifacts[0]
  if (!artifact?.mediaType.startsWith('video/') || !artifact.durationMs)
    throw new ModelTaskError(RECEIPT_UNKNOWN, '工作流未返回有效视频，重试只查询原单', invocation.invocationId)
  if (
    body &&
    (body.registered.length !== 1 || body.registered[0]?.version.contentType !== artifact.mediaType)
  )
    throw unknownReceipt(invocation.invocationId)
}

@Injectable()
export class ScriptVideoModelService {
  constructor(
    @Inject(VideoOrderApi) private readonly videoOrders: VideoOrderApi,
    @Inject(ModelGatewayService) private readonly models: ModelGatewayService,
    @Inject(PlatformGatewayService) private readonly gateway: PlatformGatewayService,
  ) {}

  async listProfiles(route: ScriptVideoRoute, purpose: string): Promise<ModelCapabilityView[]> {
    const result: AccessResult = await this.models.capabilities(route, { purpose })
    const body = result.body as { profiles?: ModelCapabilityView[] }
    return (body.profiles ?? []).filter((profile) => scriptProfile(profile, purpose))
  }

  private async waitInvocation(
    input: ModelRequest,
    invocation: ModelInvocationView,
    operation: typeof STORYBOARD_PURPOSE | VideoPurpose,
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
        const cancel = !cancelSent && (await input.shouldStop())
        if (cancel) cancelSent = true
        if (operation !== STORYBOARD_PURPOSE) {
          current =
            input.settings.videoWorkflowRef === null
              ? (await this.videoOrders.read(input.route, { invocationId: current.invocationId }, cancel))
                  .invocation
              : await this.models.readProjectInvocation(input.route, current.invocationId, cancel)
        } else {
          const polled = cancel
            ? await this.models.cancelInvocation(input.route, current.invocationId, {})
            : await this.models.getInvocation(input.route, current.invocationId)
          current = (polled.body as InvocationBody).invocation
        }
      } catch {
        if (Date.now() >= deadline) throw unknownReceipt(current.invocationId)
      }
    }
    return checkedReceipt(current)
  }

  private async recoverOrder(input: ModelRequest, operation: string) {
    const { userId } = input.scope
    const { idempotencyKey, invocationId, profileKey } = input
    const found = await this.models
      .recoverOrder(input.route, operation !== STORYBOARD_PURPOSE, {
        userId,
        operation,
        idempotencyKey,
        invocationId,
        profileKey,
      })
      .catch(() => null)
    if (!found) throw unknownReceipt(invocationId ?? undefined)
    return found
  }

  private async selectedProfile(input: ModelRequest, purpose: string) {
    const profiles = await this.listProfiles(input.route, purpose)
    const matches = profiles.filter((p) => p.purpose === purpose && p.profileKey === input.profileKey)
    if (matches.length !== 1 || !matches[0])
      throw new ModelTaskError('SCRIPT_VIDEO_TASK_FAILED', '模型配置不可用或不唯一')
    return matches[0]
  }

  private async storyboardOrder(input: ModelRequest) {
    if (input.recovering) return this.recoverOrder(input, STORYBOARD_PURPOSE)
    const { modelId, configVersion } = await this.selectedProfile(input, STORYBOARD_PURPOSE)
    try {
      const result = await this.models.submitInvocation(input.route, {
        purpose: STORYBOARD_PURPOSE,
        expectedModel: { modelId, configVersion },
        profileKey: input.profileKey,
        idempotencyKey: input.idempotencyKey,
        parameters: {},
        input: { messages: storyboardMessages(input.row, input.settings) },
      })
      return (result.body as InvocationBody).invocation
    } catch (error) {
      if (!uncertain(error)) throw error
      return this.recoverOrder(input, STORYBOARD_PURPOSE)
    }
  }

  async runStoryboard(input: ModelRequest): Promise<TaskResult> {
    try {
      const submitted = await this.storyboardOrder(input)
      const invocation = await this.waitInvocation(input, submitted, STORYBOARD_PURPOSE)
      return successResult(invocation, { promptText: outputTextOf(invocation) })
    } catch (error) {
      throw asModelError(error)
    }
  }

  async checkWorkflow(route: ScriptVideoRoute, snapshot: ScriptSnapshot, retryProfile?: string) {
    const { settings, rows } = snapshot
    if (!settings.autoGenerate) return
    const profiles = await this.listProfiles(route, MEDIA_PURPOSE)
    const matches = profiles.filter((item) => item.profileKey === (retryProfile ?? settings.videoProfileKey))
    const profile = matches[0]
    if (settings.videoWorkflowRef === null) {
      if (workflowOnly(profile)) unresolved()
      return
    }
    if (matches.length !== 1 || !profile || profile.parameters.prompt?.type !== 'string') unresolved()
    for (const row of rows) {
      workflowOrder(
        profile,
        settings,
        row,
        videoParameters(profile.parameters, row, settings, undefined),
        'sv-preflight',
      )
    }
  }

  private async submitWorkflow(
    input: ModelRequest,
    profile: ModelCapabilityView,
    parameters: Record<string, unknown>,
  ) {
    const order = workflowOrder(profile, input.settings, input.row, parameters, input.idempotencyKey)
    const { scope } = input
    const client = this.gateway.forModel(scope, scope.userId)
    const caller = { ownerNamespace: scope.ownerNamespace, actorId: scope.userId }
    try {
      const result = await client.submitInvocation(caller, order, platformTraceId(currentTraceId()))
      return result.invocation
    } catch (error) {
      if (!uncertain(error)) throw error
      return this.recoverOrder(input, MEDIA_PURPOSE)
    }
  }

  async ordinaryVideo(input: ModelRequest & { storyboard: string | undefined }, pinned?: VideoPurpose) {
    const profile = await ordinaryProfile(
      (purpose) => this.listProfiles(input.route, purpose),
      input.profileKey,
      pinned,
    )
    const parameters = videoParameters(profile.parameters, input.row, input.settings, input.storyboard)
    return {
      purpose: profile.purpose,
      expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
      profileKey: input.profileKey,
      idempotencyKey: input.idempotencyKey,
      parameters,
      kind: 'video',
      aspectRatio: input.row.ratio,
      ...videoResolution(profile, input.settings.videoQuality),
      count: 1,
    }
  }
  resumeVideo(input: ModelRequest) {
    return this.videoOrders.resume(input.route, input.videoPurpose, input.idempotencyKey)
  }
  async quoteVideo(input: ModelRequest & { storyboard: string | undefined }) {
    return this.videoOrders.quote(input.route, await this.ordinaryVideo(input, input.videoPurpose))
  }
  private async videoOrder(
    input: ModelRequest & { storyboard: string | undefined },
  ): Promise<GenerationBody> {
    if (input.settings.videoWorkflowRef !== null) {
      if (input.recovering)
        return { invocation: await this.recoverOrder(input, MEDIA_PURPOSE), generation: null, registered: [] }
      const profile = await this.selectedProfile(input, MEDIA_PURPOSE)
      const parameters = videoParameters(profile.parameters, input.row, input.settings, input.storyboard)
      const invocation = await this.submitWorkflow(input, profile, parameters)
      return { invocation, generation: null, registered: [] }
    }
    const orders = this.videoOrders
    try {
      if (input.recovering)
        return await orders.recover(input.route, {
          operation: input.videoPurpose,
          idempotencyKey: input.idempotencyKey,
        })
      return await orders.submit(input.route, {
        ...(await this.ordinaryVideo(input, input.videoPurpose)),
        confirmation: input.confirmation,
      })
    } catch (error) {
      if (input.recovering || uncertain(error)) throw unknownReceipt(input.invocationId ?? undefined)
      throw error
    }
  }

  private async collectVideo(route: ScriptVideoRoute, invocation: ModelInvocationView, workflow: boolean) {
    if (!workflow) return this.videoOrders.read(route, { invocationId: invocation.invocationId }, false)
    checkVideoReceipt(invocation)
    const kind = 'workflow'
    const collected = (await this.models
      .collectGeneratedArtifacts(route, invocation.invocationId, { kind, count: '1' })
      .catch(() => {
        throw unknownReceipt(invocation.invocationId)
      })) as AccessResult
    const body = collected.body as GenerationBody
    if (body.invocation.invocationId !== invocation.invocationId || body.invocation.status !== 'succeeded')
      throw unknownReceipt(invocation.invocationId)
    checkVideoReceipt(body.invocation, body)
    return body
  }

  async runVideo(
    input: ModelRequest & { storyboard: string | undefined },
    original?: GenerationBody,
  ): Promise<TaskResult> {
    try {
      let body = original ?? (await this.videoOrder(input))
      let invocation = await this.waitInvocation(input, body.invocation, input.videoPurpose)
      const workflow = input.settings.videoWorkflowRef !== null
      if (invocation.status === 'succeeded' && (workflow || !isTerminal(body.invocation))) {
        body = await this.collectVideo(input.route, invocation, workflow)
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
      if (error instanceof AccessError) throw error
      throw asModelError(error)
    }
  }
}

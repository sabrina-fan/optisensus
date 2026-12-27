import { createHash } from 'node:crypto'
import { AccessError, accessFail } from '../access-policy.js'
import type { PlatformGatewayService, PlatformAssetsGateway } from '../platform-gateway.service.js'
import type { ModelCapabilityView, ModelInvocationView } from '../mp-005-views.js'
import type { PopostPlatformService } from '../popost/platform.service.ts'
import type { RemakePlanHttpScope } from '../remake-plan/types.ts'
import { platformTraceId } from '../mp-006-contract.js'
import { currentTraceId } from '../observability-context.js'
import { isRecord } from '../mp-005-contract-base.js'
import type { PlatformCaller } from '../platform-assets.client.js'
import { putUploadPart } from '../imports-upload.ts'
import type { Frame } from './inspect.ts'
import type { Turn } from './direct.ts'

export class Waiting extends Error {}
type Context = {
  scope: RemakePlanHttpScope
  gateway: PlatformGatewayService
  storage: PopostPlatformService
  assets: PlatformAssetsGateway
  run: string
  speechPins: Map<string, string>
  speechVersion: unknown
}

function key(context: Context, details: unknown) {
  const { scope, run } = context
  return (
    'hypit-' +
    createHash('sha256')
      .update(JSON.stringify([scope.workspaceId, scope.projectId, scope.userId, run, details]))
      .digest('hex')
  )
}

function finished(status: string, stage: string) {
  if (status === 'succeeded') return
  if (['failed', 'cancelled', 'interrupted'].includes(status))
    accessFail('HYPIT_FAILED', stage + '失败', 422, 'hypit_failed')
  throw new Waiting(stage)
}

export async function stageImage(
  assets: PlatformAssetsGateway,
  caller: PlatformCaller,
  frame: Frame,
  beforeUpload?: (grant: import('../asset-preview-write-platform.js').PlatformWriteGrant) => Promise<void>,
) {
  const contentType = 'image/jpeg'
  const maxBytes = frame.jpeg.length
  const grant = await assets.createWriteGrant(caller, {
    contentType,
    maxBytes,
    retentionClass: 'temp',
  })
  await beforeUpload?.(grant)
  if (
    grant.contentType !== contentType ||
    grant.maxBytes !== maxBytes ||
    !(await putUploadPart(grant.url, frame.jpeg, contentType))
  ) {
    accessFail('HYPIT_FRAME_UPLOAD', '抽帧上传失败', 502, 'frame_upload')
  }
  const { version } = await assets.completeWrite(caller, grant.writeId, {
    sha256: frame.digest,
    fileName: 'frame-' + frame.timestampMs + '.jpg',
  })
  if (
    version.sha256 !== frame.digest ||
    version.byteSize !== maxBytes ||
    version.status !== 'ready' ||
    version.contentType !== contentType
  ) {
    accessFail('HYPIT_FRAME_UPLOAD', '抽帧校验失败', 502, 'frame_upload')
  }
  return {
    type: 'image_asset',
    sample: { assetVersionId: version.versionId, digest: frame.digest, mediaType: contentType },
  }
}

function verifyInvocation(
  invocation: ModelInvocationView,
  profile: ModelCapabilityView,
  purpose: 'text.generate' | 'speech.transcribe',
) {
  if (
    invocation.purpose !== purpose ||
    invocation.profileKey !== profile.profileKey ||
    invocation.modelId !== profile.modelId ||
    invocation.configVersion !== profile.configVersion
  ) {
    accessFail('PLATFORM_RESPONSE_INVALID', '模型调用回执与选定版本不一致', 502, 'model_receipt_mismatch')
  }
}

type ProfileSelection = {
  context: Context
  profileKey: string
  purpose: 'text.generate' | 'speech.transcribe'
  trace: string
  vision: boolean
}

async function selectedProfile({ context, profileKey, purpose, trace, vision }: ProfileSelection) {
  const profiles = await context.gateway.listCapabilities(
    context.scope,
    context.scope.userId,
    { purpose },
    trace,
  )
  const profile = profiles.find((item) => item.profileKey === profileKey && item.purpose === purpose)
  if (!profile || !profile.available) {
    accessFail('HYPIT_MODEL_UNAVAILABLE', '所选模型不可用，请重新选择', 422, 'hypit_model_unavailable')
  }
  if (vision && !profile.capabilities.includes('vision.analyze')) {
    accessFail(
      'HYPIT_VISION_UNAVAILABLE',
      '所选视觉模型不支持画面分析，请重新选择',
      422,
      'hypit_vision_unavailable',
    )
  }
  if (purpose === 'speech.transcribe' && profile.parameters.language === undefined) {
    accessFail(
      'HYPIT_SPEECH_UNAVAILABLE',
      '所选转写模型不支持语言参数，请重新选择',
      422,
      'hypit_speech_unavailable',
    )
  }
  return profile
}

export async function generate(context: Context, profileKey: string, turn: Turn) {
  const { gateway, scope, storage, assets } = context
  const api = gateway.forModel(scope, scope.userId)
  const caller = storage.callerOf(scope)
  const trace = platformTraceId(currentTraceId())
  const profile = await selectedProfile({
    context,
    profileKey,
    purpose: 'text.generate',
    trace,
    vision: turn.frames.length > 0,
  })
  const expectedModel = { modelId: profile.modelId, configVersion: profile.configVersion }
  const idempotencyKey = key(context, [
    profile.profileKey,
    profile.provider,
    profile.modelId,
    profile.configVersion,
    turn.system,
    turn.message,
    turn.frames.map((frame) => frame.digest),
  ])
  async function submit() {
    const content: Record<string, unknown>[] = [{ type: 'text', text: turn.message }]
    for (const frame of turn.frames) {
      content.push(
        { type: 'text', text: `视频时间 ${frame.timestampMs} 毫秒` },
        await stageImage(assets, caller, frame),
      )
    }
    const input = {
      messages: [
        { role: 'system', content: turn.system },
        { role: 'user', content },
      ],
    }
    const result = await api.submitInvocation(
      caller,
      { idempotencyKey, purpose: 'text.generate', profileKey, parameters: {}, input, expectedModel },
      trace,
    )
    return result.invocation
  }
  const result = await api.lookupInvocation(caller, idempotencyKey, trace).catch((error: unknown) => {
    if (error instanceof AccessError && error.code === 'MODEL_INVOCATION_NOT_FOUND') return submit()
    throw error
  })
  verifyInvocation(result, profile, 'text.generate')
  finished(result.status, turn.frames.length ? '按时间码分析画面' : '撰写复刻提示词')
  return isRecord(result.output) && typeof result.output.text === 'string' ? result.output.text : ''
}

function speechTimecode(beginMs: number) {
  const totalSeconds = Math.max(0, Math.floor(beginMs / 1000))
  return Math.floor(totalSeconds / 60) + ':' + String(totalSeconds % 60).padStart(2, '0')
}

type SpeechView = Awaited<ReturnType<ReturnType<PlatformGatewayService['forSpeech']>['lookupTranscription']>>

function pinSpeechSelection(context: Context, runKey: string, idempotencyKey: string, configVersion: number) {
  const pinned = context.speechPins.get(runKey)
  const selectionChanged = pinned !== undefined && pinned !== idempotencyKey
  const versionChanged = context.speechVersion !== undefined && context.speechVersion !== configVersion
  if (selectionChanged || versionChanged) {
    accessFail(
      'HYPIT_SPEECH_CHANGED',
      '转写档案已变更，请重新选择后发起新分析',
      409,
      'speech_profile_changed',
    )
  }
  if (pinned !== undefined) return
  if (context.speechPins.size >= 1024) context.speechPins.delete(context.speechPins.keys().next().value!)
  context.speechPins.set(runKey, idempotencyKey)
}

function transcriptText(result: SpeechView) {
  const text = result.timeline?.text.trim()
  if (!text) {
    accessFail('HYPIT_EMPTY_SPEECH', '没有识别到语音，请检查原片语言或关闭语音转写', 422, 'empty_speech')
  }
  return (
    result.timeline?.sentences
      .map((sentence) =>
        sentence.beginMs === null ? sentence.text : speechTimecode(sentence.beginMs) + ' ' + sentence.text,
      )
      .join('\n')
      .trim() || text
  )
}

export async function transcribe(
  context: Context,
  source: { objectVersion: string; sha256: string; byteSize: number },
  profileKey: string,
  language: string,
) {
  if (!language) return ''
  const { gateway, scope, storage } = context
  const api = gateway.forSpeech(scope, scope.userId)
  const caller = storage.callerOf(scope)
  const trace = platformTraceId(currentTraceId())
  const profile = await selectedProfile({
    context,
    profileKey,
    purpose: 'speech.transcribe',
    trace,
    vision: false,
  })
  const model = { purpose: 'speech.transcribe', profileKey, parameters: { language } }
  const idempotencyKey = key(context, [
    profile.profileKey,
    profile.provider,
    profile.modelId,
    profile.configVersion,
    model,
    source,
  ])
  // 旧客户端缺少版本字段。对同一运行保留首次选择，禁止按新档案重建语音单。
  const runKey = key(context, ['speech.transcribe', source])
  pinSpeechSelection(context, runKey, idempotencyKey, profile.configVersion)
  const request = { idempotencyKey, model, source: { readGrant: source } }
  const result = await api.lookupTranscription(caller, request, trace).then(
    (order) => {
      if (order.status !== 'normalizing' && order.status !== 'transcribing') return order
      return api.getTranscription(caller, order.transcriptionId, trace, request)
    },
    async (error: unknown) => {
      if (!(error instanceof AccessError && error.code === 'SPEECH_NOT_FOUND')) throw error
      const { url, expiresAt } = await storage.transferGrant(caller, source.objectVersion)
      return api.submitTranscription(
        caller,
        { idempotencyKey, model, source: { readGrant: { ...source, url, expiresAt } } },
        trace,
      )
    },
  )
  finished(result.status, '语音转写')
  return transcriptText(result)
}

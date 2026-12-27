import type { ModelAuthorizationView, ModelInvocationView } from '../mp-005-views.js'
import { validHttpsUrl } from '../mp-003-validation-common.js'
import { submitGenerationWithLookup } from '../model-gateway-generation.js'
import { isRecord } from '../mp-005-contract-base.js'
import { AccessError } from '../access-policy.js'
import { stageImage, Waiting } from '../hypit-remake/gateway.js'
import type { Frame } from '../hypit-remake/inspect.js'
import { visionSystem, parseObservation } from '../hypit-remake/direct.js'
import { platformTraceId } from '../mp-005-contract.js'
import { videoSource, type MediaRequest, type Source } from './media-action.js'
import { assistantFail } from './errors.js'
import { deniedMedia } from './media-fields.js'
import { digest } from './turn-key.js'
import type { visionSelection } from './video-analysis-input.js'

type Selection = ReturnType<typeof visionSelection>
type Batch = { startMs: number; endMs: number; frames: Frame[]; question: string; canReview: boolean }
async function reauthorize(req: MediaRequest, source: Source) {
  const { scope, services, store, grantId } = req
  const current = await services.workbench.authorizeProjectScope(
    { ...req.route, action: 'assistant.media.confirm' },
    true,
  )
  if (current.userId !== scope.userId || current.ownerNamespace !== scope.ownerNamespace) deniedMedia()
  const canvas = await services.openCanvas()
  if (canvas.id !== req.canvas.id || canvas.version !== req.expectedVersion)
    assistantFail('ASSISTANT_CHANGE_STALE', '画布已变化')
  const grant = await store.getGrant({ scope, grantId, canvasId: canvas.id })
  if (grant?.status !== 'active' || !grant.allowedTools.includes(req.name))
    return assistantFail('ASSISTANT_GRANT_REVOKED', '授权已失效')
  const validated = await videoSource({
    ...req,
    canvas,
    allowedNodeIds: grant.allowedNodeIds,
    binding: { projectId: scope.projectId, assets: [] },
  })
  if (digest(validated) !== digest(source)) deniedMedia()
}

function authorized(auth: ModelAuthorizationView) {
  return (
    auth.authorized &&
    auth.state === 'active' &&
    (auth.expiresAt === null || Date.parse(auth.expiresAt) > Date.now())
  )
}

function answer(result: ModelInvocationView, batch: Batch) {
  const output = result.output
  const raw = isRecord(output) ? output.text : undefined
  if (result.status !== 'succeeded' || typeof raw !== 'string' || raw.length > 32000)
    throw Error('视觉回执无效')
  const { text, reviews } = parseObservation(raw, batch.canReview, batch.startMs, batch.endMs)
  if (!text || text.length > 6000 || text.includes('\0') || /[\uD800-\uDFFF]/u.test(text))
    throw Error('视觉观察无效')

  return { text, reviews }
}
function connection(req: MediaRequest, source: Source, selection: Selection) {
  const { scope, services } = req
  const { expectedModel, profileKey } = selection
  const client = services.gateway.forModel(scope, scope.userId)
  const caller = { actorId: scope.userId, ownerNamespace: scope.ownerNamespace }
  const trace = platformTraceId(undefined)
  const purpose = 'text.generate'
  async function check() {
    const profiles = await client.listCapabilities(caller, { purpose }, trace)
    const [profile, ambiguous] = profiles.filter((p) => p.profileKey === profileKey && p.purpose === purpose)
    if (
      ambiguous ||
      !profile?.available ||
      !authorized(profile.authorization) ||
      !profile.capabilities.includes('vision.analyze') ||
      !profile.capabilities.includes(purpose) ||
      profile.modelId !== expectedModel.modelId ||
      profile.configVersion !== expectedModel.configVersion
    )
      return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '视觉档案不可用或版本变化')
    await reauthorize(req, source)
    return profile
  }

  async function invoke(idempotencyKey: string, message: string, frames: Frame[]) {
    return client.lookupInvocation(caller, idempotencyKey, trace).catch(async (error: unknown) => {
      if (!(error instanceof AccessError && error.code === 'MODEL_INVOCATION_NOT_FOUND')) throw error
      const content: Record<string, unknown>[] = [{ type: 'text', text: message }]
      const assets = services.gateway.forAssets()
      for (const frame of frames) {
        content.push(
          { type: 'text', text: '视频时间 ' + frame.timestampMs + ' 毫秒' },
          await stageImage(assets, caller, frame, async (grant) => {
            if (
              !validHttpsUrl(grant.url) ||
              grant.method !== 'PUT' ||
              !(Date.parse(grant.expiresAt) > Date.now())
            )
              throw Error('无效的帧上传授权')
            await reauthorize(req, source)
          }),
        )
      }
      const input = {
        messages: [
          { role: 'system', content: visionSystem },
          { role: 'user', content },
        ],
      }
      await check()
      const submitted = await submitGenerationWithLookup(
        client,
        caller,
        { idempotencyKey, purpose, profileKey, parameters: {}, expectedModel, input },
        trace,
      )
      return submitted.invocation
    })
  }
  return { check, invoke }
}
export function visionGateway(req: MediaRequest, source: Source, selection: Selection) {
  const { scope } = req
  const { profileKey, expectedModel } = selection
  const { check, invoke } = connection(req, source, selection)
  async function ask(batch: Batch) {
    const { startMs, endMs, frames, question, canReview } = batch
    const profile = await check()
    const message = JSON.stringify({
      question,
      canReview,
      reviewWindow: { startMs, endMs },
      sampledFromMs: frames[0]!.timestampMs,
      sampledToMs: frames.at(-1)!.timestampMs,
    })
    const evidence = frames.map(({ timestampMs, digest }) => ({ timestampMs, digest }))
    const fingerprint = digest([req.key, scope.projectId, source, selection, visionSystem, message, evidence])
    await req.store.beginTurn({
      scope,
      canvasId: req.canvas.id,
      id: 'aud_' + digest([req.key, 'video-vision', startMs, endMs, canReview]),
      fingerprint,
      version: req.expectedVersion,
    })
    const idempotencyKey = 'ica-video-' + fingerprint

    const result = await invoke(idempotencyKey, message, frames)
    if (
      result.purpose !== profile.purpose ||
      result.profileKey !== profileKey ||
      result.modelId !== expectedModel.modelId ||
      result.configVersion !== expectedModel.configVersion ||
      result.provider !== profile.provider
    )
      deniedMedia()
    if (['pending', 'running', 'unknown'].includes(result.status)) throw new Waiting('视觉分析待核对')

    const { text, reviews } = answer(result, batch)
    return {
      observation: {
        startMs,
        endMs,
        text,
        evidence,
        invocationId: result.invocationId,
        usageId: result.usageId,
      },
      review: reviews[0],
    }
  }
  return { check, ask }
}

import { asRecord } from '../../identity-client.ts'
import { sha256Hex } from '../../canvas-archive-wire.ts'
import {
  collectVideoGeneration,
  preflightVideoGeneration,
  videoHistory,
  videoPath,
} from '../../video-generation-client.ts'
import type { ModelCapability } from '../../model-settings-types.ts'
import type { VideoGenerationRequestBody } from '../../video-generation-types.ts'
import { nodeVideo } from './canvas-node-video.ts'

export type DraftScope = { workspaceId: string; projectId: string; profile: ModelCapability }
export function hasPromotion(profile: ModelCapability) {
  const config = asRecord(asRecord(profile)?.generation)
  const resolutions = asRecord(asRecord(config?.videoControls)?.draftPromotion)?.resolutions
  return Array.isArray(resolutions) && resolutions.includes('1080p')
}
export async function promotionRequest(scope: DraftScope, invocationId: string) {
  const { profile, workspaceId, projectId } = scope
  const { purpose, profileKey, modelId, configVersion } = profile
  if (!hasPromotion(profile) || (purpose !== 'media.generate' && purpose !== 'video.generate'))
    throw Error('此模型未授权草稿转正片')
  const receipt = await collectVideoGeneration(workspaceId, projectId, invocationId)
  const { sourceDraft, promotion } = sourceOf(profile, invocationId, receipt)
  const key = await sha256Hex(new TextEncoder().encode(JSON.stringify([workspaceId, projectId, sourceDraft])))
  const body: VideoGenerationRequestBody = {
    purpose,
    profileKey,
    kind: 'video',
    resolution: '1080p',
    expectedModel: { modelId, configVersion },
    parameters: {},
    references: [],
    count: 1,
    idempotencyKey: 'promote-' + key,
    sourceDraft,
  }
  return { body, sourceDraft, expiresAt: promotion.expiresAt, canPromote: promotion.canPromote === true }
}
export async function draftOrders({ workspaceId, projectId, profile }: DraftScope) {
  const rows = await videoHistory(videoPath(workspaceId, projectId))
  return rows.flatMap((r) =>
    r.model === profile.modelId &&
    r.operation === profile.purpose &&
    r.status === 'succeeded' &&
    r.invocationId &&
    !r.idempotencyKey.startsWith('promote-')
      ? [r.invocationId]
      : [],
  )
}
export async function promoteDraft(scope: DraftScope, draft: Awaited<ReturnType<typeof promotionRequest>>) {
  const { body, expiresAt, canPromote } = draft
  const check = async () => {
    if (typeof expiresAt !== 'string' || !(Date.parse(expiresAt) > Date.now()))
      throw Error('草稿已过期，无法生成正片')
    if (!canPromote) throw Error('草稿转正授权不可用')
    await preflightVideoGeneration(scope.workspaceId, scope.projectId, body)
  }
  const result = await nodeVideo(scope, body, null, check)
  const v = result.invocation
  if (
    v.profileKey !== body.profileKey ||
    v.configVersion !== scope.profile.configVersion ||
    v.modelId !== scope.profile.modelId
  )
    throw Error('正片回执与原稿模型不匹配')
  window.dispatchEvent(new Event('video-order-change'))
  return result.output ? '1080p 正片 · ' + result.output : '正片任务 ' + v.invocationId + ' · ' + v.status
}

function sourceOf(
  profile: ModelCapability,
  invocationId: string,
  receipt: Awaited<ReturnType<typeof collectVideoGeneration>>,
) {
  const { profileKey, configVersion, modelId, purpose } = profile
  const { invocation: v } = receipt
  if (
    v.profileKey !== profileKey ||
    v.configVersion !== configVersion ||
    v.modelId !== modelId ||
    v.purpose !== purpose
  )
    throw Error('请选回生成原稿时的模型与版本')
  return promotionOf(receipt, invocationId)
}
function promotionOf(
  { invocation: v, generation }: Awaited<ReturnType<typeof collectVideoGeneration>>,
  invocationId: string,
) {
  const promotion = asRecord(asRecord(v.output)?.draftPromotion)
  const platformVersionId = generation?.artifacts[0]?.platformVersionId
  if (
    !platformVersionId ||
    v.parameters.draft !== true ||
    promotion?.invocationId !== invocationId ||
    promotion.platformVersionId !== platformVersionId
  )
    throw Error('该任务缺少有效的草稿转正凭证')
  const sourceDraft = { invocationId, platformVersionId }
  return { sourceDraft, promotion }
}

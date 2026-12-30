import { randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.js'
import { mapBudgetError } from './budgeted-call-errors.js'
import type { BudgetedCallService } from './budgeted-call.service.js'
import type { VideoOwner, VideoOrder } from './video-order-types.js'
import type { ModelGatewayApi } from './platform-gateway-types.js'
import type { ModelGenerationSubmission } from './mp-005-contract.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { parseGenerationOutput } from './mp-005-generation.js'

function sameModel(source: VideoOrder, request: ModelGenerationSubmission) {
  return (
    source.profileKey === request.profileKey &&
    source.operation === request.purpose &&
    source.model === request.expectedModel?.modelId &&
    source.configVersion === request.expectedModel.configVersion
  )
}

function receiptMatches(value: ModelInvocationView, order: VideoOrder) {
  return (
    value.status === 'succeeded' &&
    value.parameters.draft === true &&
    value.profileKey === order.profileKey &&
    value.purpose === order.operation &&
    value.provider === order.provider &&
    value.modelId === order.model &&
    value.configVersion === order.configVersion &&
    value.inputDigest === order.inputDigest
  )
}

export async function requireDraft(
  owner: VideoOwner,
  request: ModelGenerationSubmission,
  budgeted: BudgetedCallService,
  client: ModelGatewayApi,
) {
  const source = request.sourceDraft
  if (!source) return
  const orders = await budgeted.videoOrders()
  const handle = await orders.byInvocation(owner, source.invocationId).catch(mapBudgetError)
  if (!handle || !sameModel(handle.video, request) || handle.video.invocationId !== source.invocationId)
    accessFail('ASSET_FORBIDDEN', '原草稿不存在、无权使用或模型版本已变更', 403, 'draft_unavailable')
  const caller = { actorId: owner.userId, ownerNamespace: owner.scope.ownerNamespace }
  const value = await client.getInvocation(caller, source.invocationId, randomUUID())
  checkPromotion(value, handle.video, source)
}
function checkPromotion(
  value: ModelInvocationView,
  order: VideoOrder,
  source: NonNullable<ModelGenerationSubmission['sourceDraft']>,
) {
  const promotion = parseGenerationOutput(value.output, { kind: 'video', count: 1 })?.draftPromotion
  if (
    !promotion?.canPromote ||
    promotion.invocationId !== source.invocationId ||
    promotion.platformVersionId !== source.platformVersionId ||
    value.invocationId !== source.invocationId ||
    !receiptMatches(value, order)
  )
    accessFail('INVALID_INPUT', '草稿与原任务不匹配或不支持转正片', 422, 'draft_mismatch')
  if (Date.parse(promotion.expiresAt) <= Date.now())
    accessFail('INVALID_INPUT', '草稿已过期', 422, 'draft_expired')
}

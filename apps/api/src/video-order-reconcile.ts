import { legacyMicros, FEE_UNIT } from './budget-cny.js'
import type { UsageDetailReader, BudgetedReconcileOutcome } from './budgeted-call-types.js'
import type { VideoOrder } from './video-order-types.js'
import type { VideoBill } from './video-order-ledger.js'
import type { TaskStore } from './task-store.js'
import type { ModelInvocationView } from './mp-005-views.js'
import type { ModelCost } from './model-cost.js'
import { errorCode } from './budgeted-call-errors.js'

function costOf(order: VideoOrder, i: ModelInvocationView, cost: ModelCost) {
  if (
    cost.subjectKind !== 'model_invocation' ||
    cost.subjectId !== i.invocationId ||
    cost.usageId !== i.usageId
  )
    return { review: 'usage_reference_mismatch' }
  if (
    cost.priceVersion !== order.priceVersion ||
    (cost.priceSource ?? null) !== order.source ||
    legacyMicros(cost.estimatedCny, undefined) !== order.estimate
  )
    return { review: 'price_mismatch' }
  return { ...confirmedCost(cost), ...(order.meterOnly && { calculatedCny: cost.calculatedCny }) }
}
function confirmedCost(cost: ModelCost) {
  const gross = legacyMicros(cost.chargedCny, undefined)
  if (cost.state !== 'confirmed' || gross === null) return { review: 'cost_' + cost.state }
  const refunded = legacyMicros(cost.refundedCny, undefined) ?? 0
  return { charge: { gross, refunded } }
}

async function readBill(
  order: VideoOrder,
  invocation: ModelInvocationView,
  read: UsageDetailReader,
): Promise<VideoBill> {
  const bill: VideoBill = { invocation }
  try {
    const id = invocation.usageId!
    const detail = await read(id)
    if (
      detail.subjectKind !== 'model_invocation' ||
      detail.subjectId !== invocation.invocationId ||
      detail.usageId !== id
    )
      return { invocation, review: 'usage_reference_mismatch' }
    if (
      detail.receipts.some(
        (r) =>
          r.usageId !== id ||
          r.provider !== order.provider ||
          (r.providerRequestId &&
            invocation.providerRequestId &&
            r.providerRequestId !== invocation.providerRequestId),
      )
    )
      return { invocation, review: 'receipt_mismatch' }
    if (detail.state === 'released') bill.released = true
    if (detail.state === 'settled')
      bill.measured = Object.fromEntries(
        detail.totals
          .filter((t) => t.unit !== FEE_UNIT && t.measured !== null && !t.unknownCount)
          .map((t) => [t.unit, t.measured!]),
      )
    if (!read.readCost) return { ...bill, review: 'cost_missing' }
    return { ...bill, ...costOf(order, invocation, await read.readCost(id)) }
  } catch (error) {
    return { ...bill, review: 'billing_unavailable:' + errorCode(error) }
  }
}

export async function reconcileVideo(
  store: TaskStore,
  order: VideoOrder,
  invocation: ModelInvocationView,
  read?: UsageDetailReader,
): Promise<BudgetedReconcileOutcome> {
  // 先固化受理号。后续费用读取失败或进程退出仍能按原单续查。
  const result = await store.videoOrders.observe(order, { invocation })
  if (!invocation.usageId || !read || invocation.status === 'running' || invocation.status === 'pending')
    return result
  return store.videoOrders.observe(order, await readBill(order, invocation, read))
}

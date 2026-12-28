import { accessFail } from './access-policy.js'
import type { BudgetedCallHandle, BudgetedCallInput, ConfirmedCallPrice } from './budgeted-call-types.js'
import type { VideoOrder } from './video-order-types.js'

// forModel 保留服务端报价对象的引用。只有本次提交的确认对象能消费已锁定的预留。
// 客户端 JSON、旧键重放和并发请求都无法构造这份一次性凭据。
const pending = new WeakMap<ConfirmedCallPrice, BudgetedCallHandle & { video: VideoOrder }>()
export function approvedVideo(handle: BudgetedCallHandle & { video: VideoOrder }): ConfirmedCallPrice {
  if (!handle.attemptId || handle.attemptId !== handle.video.attemptId || handle.video.state !== 'submitting')
    conflict()
  const price = { taskKind: 'model_invocation', pricingRuleId: handle.video.pricingRuleId }
  pending.set(price, handle)
  return price
}
function conflict(): never {
  accessFail('LEDGER_IDEMPOTENCY_CONFLICT', '视频确认与原单不一致', 409, 'video_conflict')
}
export function takeApprovedVideo(input: BudgetedCallInput, taskId: string) {
  if (!input.price) return
  const handle = pending.get(input.price)
  if (!handle) return
  pending.delete(input.price)
  if (
    handle.taskId !== taskId ||
    input.userId !== handle.userId ||
    input.price.pricingRuleId !== handle.video.pricingRuleId
  )
    conflict()
  return handle
}
export function verifyVideoRequest(video: VideoOrder, proof: Record<string, unknown>) {
  if (
    proof.modelRequestDigest !== video.requestDigest ||
    proof.modelInputDigest !== video.inputDigest ||
    proof.modelPriceVersion !== video.priceVersion ||
    proof.modelProfileKey !== video.profileKey
  )
    conflict()
}

import type { JmTaskRecord } from './types.ts'

export function meterVideo(task: Pick<JmTaskRecord, 'feeCurrency'>) {
  return task.feeCurrency === 'CNY' && process.env.OPTISENSUS_MODEL_METER_ONLY === 'true'
}

// 已取得成片和可信用量，仅等待实扣的原单仍逐笔查账。受理未明、费用冲突和人工待核均不放行。
export function awaitingCharge(task: JmTaskRecord, req: JmTaskRecord['budgetRequests'][number]) {
  if (
    !meterVideo(task) ||
    !req.unheldAccountId ||
    !req.usageId ||
    req.status !== 'review_required' ||
    req.reviewReason !== 'platform_usage_cost_pending' ||
    req.cost?.state !== 'pending'
  )
    return false
  return (
    task.generationState?.records.some(
      (r) =>
        r.budgetRequestKey === req.idempotencyKey &&
        r.status === 'succeeded' &&
        r.versionId &&
        r.budgetIntent?.kind === 'platform' &&
        r.budgetIntent.usageId === req.usageId,
    ) === true
  )
}
export function chargeOnlyRow(task: JmTaskRecord, row: { active_request_id: string | null }) {
  return (
    !!row.active_request_id &&
    task.budgetRequests.some((r) => r.idempotencyKey === row.active_request_id && awaitingCharge(task, r))
  )
}

import { TaskError } from './task-policy.js'
import { firstAttempt } from './budget-reservation-policy.js'
import { isDeepStrictEqual } from 'node:util'
import type { BudgetReservationRecord } from './budget-records.js'
import type { ModelCost } from './model-cost.js'
import type { UnifiedUsageDetail } from './unified-usage.js'
import { parseCny, formatCny } from './cny.js'

export type MeterEvidence = { detail: UnifiedUsageDetail; cost?: ModelCost }

function net(cost: ModelCost) {
  if (!cost.chargedCny) return null
  return formatCny(parseCny(cost.chargedCny) - (cost.refundedCny ? parseCny(cost.refundedCny) : 0n))
}

// 只保留计量与费用字段。挂在原预留的元数据上，预算变动与供应商实扣分开。
export function meterEvidence(
  rows: BudgetReservationRecord[],
  original: BudgetReservationRecord,
  { detail, cost }: MeterEvidence,
) {
  const row = rows.find((r) => r.id === original.id)
  if (!row?.metadata?.meterOnly || row.usageId !== detail.usageId || row.userId !== original.userId)
    throw new TaskError('LEDGER_IDEMPOTENCY_CONFLICT', '用量与计量原单不一致')
  const metadata = mergeReceipt(row.metadata, detail, cost)
  if (!metadata || isDeepStrictEqual(row.metadata, metadata)) return
  return { id: row.id, metadata }
}

function mergeReceipt(metadata: Record<string, unknown>, detail: UnifiedUsageDetail, cost?: ModelCost) {
  const previous = metadata.cost as ModelCost | undefined
  // 账单没有可排序的修订号。已确认后出现冲突，普通查回不能解除争议。
  if (metadata.lastConfirmedCost) return
  const disputed = previous?.state === 'confirmed' && cost?.state === 'conflict'
  if (!disputed && staleCost(previous, cost)) return
  return {
    ...metadata,
    ...(disputed ? { lastConfirmedCost: previous } : { usage: detail.totals }),
    ...(cost && { cost: { ...cost, netCny: net(cost) } }),
  }
}

function staleCost(previous: ModelCost | undefined, cost?: ModelCost) {
  if (
    previous?.chargedCny &&
    (!cost?.chargedCny ||
      previous.chargedCny.amount !== cost.chargedCny.amount ||
      (previous.refundedCny &&
        parseCny(previous.refundedCny) > (cost.refundedCny ? parseCny(cost.refundedCny) : 0n)))
  )
    return true
  return false
}
export function refreshable(rows: readonly BudgetReservationRecord[]) {
  return rows.some(settledMeter)
}
export function settledMeter(row: BudgetReservationRecord) {
  return row.status === 'settled' && row.metadata?.meterOnly
}
export function meterReplay(handle: import('./budgeted-call-types.js').BudgetedCallHandle) {
  return (
    !handle.video &&
    handle.reservations.some(
      (r) =>
        r.metadata?.meterOnly && (r.metadata.modelRequestDigest || !firstAttempt(r, handle.attemptId ?? '')),
    )
  )
}

export function frameEvidence(
  rows: BudgetReservationRecord[],
  input: import('./budget-records.js').MeasuredUsageInput,
) {
  const row = rows.find((r) => r.metadata?.meterOnly && r.metadata.operation === 'media.frame')
  if (!row) return
  const usage = Object.entries(input.measured).map(([unit, measured]) => ({ unit, measured }))
  return { id: row.id, metadata: { ...row.metadata, usage } }
}
export function closedReservations(rows: BudgetReservationRecord[]) {
  return rows.length > 0 && rows.every((r) => r.status !== 'reserved')
}

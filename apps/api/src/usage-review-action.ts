import { randomUUID } from 'node:crypto'
import { budgetReviewRequestDigest, type BudgetReviewAction } from './budget-review-state.js'
import { ledgerScope, type BudgetReservationRecord, type LedgerEntryRecord } from './budget-records.js'
import { TaskError } from './task-policy.js'
import { ledgerEntryView } from './usage-record-views.js'
import {
  actionPublicView,
  recordOf,
  type CaseSnapshot,
  type ReviewSnapshot,
} from './usage-review-reconciliation.js'
import type { UsageReviewActionInput } from './usage-review-types.js'
import type { ApplyBudgetReviewActionInput, BudgetReviewActionResponse } from './usage-store-types.js'

const PROVIDER_FEE_UNIT = 'provider_fee_micros'

type ReviewAmount = UsageReviewActionInput['amounts'][number]

export type ReviewActionAmountPlan = {
  readonly effective: Record<string, unknown>[]
  readonly byReservation: ReadonlyMap<string, ReviewAmount>
}

export function normalizedReviewDigest(input: ApplyBudgetReviewActionInput): string {
  return budgetReviewRequestDigest({
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
    projectId: input.projectId,
    reviewId: input.reviewId,
    actorUserId: input.actorUserId,
    expectedVersion: input.expectedVersion,
    action: input.action,
    reason: input.reason,
    basis: input.basis,
    idempotencyKey: input.idempotencyKey,
    amounts: [...input.amounts]
      .sort((left, right) => left.reservationId.localeCompare(right.reservationId))
      .map((amount) => ({
        reservationId: amount.reservationId,
        amount: amount.amount,
        requireCny: amount.requireCny,
        ...(amount.measuredQuantity === undefined ? {} : { measuredQuantity: amount.measuredQuantity }),
      })),
  })
}

function responseFromStored(
  payload: Record<string, unknown>,
  actionEntry: LedgerEntryRecord,
  replayed: boolean,
): BudgetReviewActionResponse {
  const result = recordOf(payload.result)
  if (
    result === null ||
    recordOf(result.review) === null ||
    !Array.isArray(result.accounts) ||
    recordOf(result.totals) === null ||
    !Array.isArray(result.ledgerEntries) ||
    recordOf(result.reconciliation) === null
  ) {
    throw new TaskError('BUDGET_ACCOUNT_INCONSISTENT', '预算待核审计快照不完整')
  }
  return {
    status: 'ok',
    replayed,
    action: actionPublicView(payload, actionEntry.createdAt),
    review: result.review as Record<string, unknown>,
    accounts: result.accounts as Record<string, unknown>[],
    totals: result.totals as Record<string, unknown>,
    ...(Array.isArray(result.totalsByUnit)
      ? { totalsByUnit: result.totalsByUnit as Record<string, unknown>[] }
      : {}),
    ledgerEntries: [...(result.ledgerEntries as Record<string, unknown>[]), ledgerEntryView(actionEntry)],
    reconciliation: result.reconciliation as Record<string, unknown>,
  }
}

export function replayReviewAction(
  entry: LedgerEntryRecord,
  actorUserId: string,
  requestDigest: string,
): BudgetReviewActionResponse {
  const payload = entry.reviewAction
  if (payload === null || payload.actorUserId !== actorUserId || payload.requestDigest !== requestDigest) {
    throw new TaskError('BUDGET_REVIEW_CONFLICT', '预算待核项幂等键对应不同请求')
  }
  return responseFromStored(payload, entry, true)
}

export function storedReviewResponse(
  payload: Record<string, unknown>,
  actionEntry: LedgerEntryRecord,
): BudgetReviewActionResponse {
  return responseFromStored(payload, actionEntry, false)
}

function requireCnyAmount(row: BudgetReservationRecord, amount: ReviewAmount): void {
  if (amount.requireCny && (row.unit !== PROVIDER_FEE_UNIT || row.feeCurrency !== 'CNY')) {
    throw new TaskError('INVALID_INPUT', '批准金额币种与预留不匹配')
  }
}

function fixedAmounts(rows: readonly BudgetReservationRecord[]): ReviewActionAmountPlan {
  return {
    effective: rows.map((row) => ({ reservationId: row.id, amount: row.estimatedAmount })),
    byReservation: new Map(),
  }
}

function emptyAmountAction(
  action: 'review' | 'release',
  rows: readonly BudgetReservationRecord[],
  amounts: readonly ReviewAmount[],
): ReviewActionAmountPlan {
  if (amounts.length > 0) {
    throw new TaskError(
      'INVALID_INPUT',
      action === 'review' ? '人工核对不接受金额参数' : '释放预留不接受金额参数',
    )
  }
  if (action === 'release' && rows.some((row) => row.status !== 'reserved')) {
    throw new TaskError('BUDGET_REVIEW_CONFLICT', '仅待核预留可以释放')
  }
  return fixedAmounts(rows)
}

function amountForRow(
  rows: readonly BudgetReservationRecord[],
  amounts: readonly ReviewAmount[],
): Map<string, ReviewAmount> {
  if (amounts.length !== rows.length) {
    throw new TaskError('INVALID_INPUT', '结算金额需覆盖全部待核预留')
  }
  const expected = new Set(rows.map((row) => row.id))
  const mapped = new Map<string, ReviewAmount>()
  for (const amount of amounts) {
    if (!expected.has(amount.reservationId) || mapped.has(amount.reservationId)) {
      throw new TaskError('INVALID_INPUT', '结算金额需覆盖全部待核预留')
    }
    mapped.set(amount.reservationId, amount)
  }
  return mapped
}

function settleAmounts(
  rows: readonly BudgetReservationRecord[],
  amounts: readonly ReviewAmount[],
): ReviewActionAmountPlan {
  const mapped = amountForRow(rows, amounts)
  const effective = rows.map((row) => {
    const amount = mapped.get(row.id)!
    requireCnyAmount(row, amount)
    return {
      reservationId: row.id,
      amount: amount.amount,
      requireCny: amount.requireCny,
      ...(amount.measuredQuantity === undefined ? {} : { measuredQuantity: amount.measuredQuantity }),
    }
  })
  return { effective, byReservation: mapped }
}

function reverseAmounts(
  rows: readonly BudgetReservationRecord[],
  amounts: readonly ReviewAmount[],
): ReviewActionAmountPlan {
  if (amounts.length === 0) throw new TaskError('INVALID_INPUT', '冲正金额不能为空')
  if (new Set(amounts.map((amount) => amount.reservationId)).size !== amounts.length) {
    throw new TaskError('INVALID_INPUT', '冲正金额包含重复预留')
  }
  if (rows.some((row) => row.status !== 'settled')) {
    throw new TaskError('BUDGET_REVIEW_CONFLICT', '仅已结算预留可以冲正')
  }
  const rowById = new Map(rows.map((row) => [row.id, row]))
  const mapped = new Map<string, ReviewAmount>()
  for (const amount of amounts) {
    const row = rowById.get(amount.reservationId)
    if (row === undefined) throw new TaskError('INVALID_INPUT', '冲正金额包含非当前待核预留')
    requireCnyAmount(row, amount)
    if (amount.amount > row.settledAmount - row.reversedAmount) {
      throw new TaskError('REVERSAL_EXCEEDS_SETTLED', '冲正金额超过可冲正结算额')
    }
    mapped.set(row.id, amount)
  }
  return {
    effective: [...mapped.values()].map((amount) => ({
      reservationId: amount.reservationId,
      amount: amount.amount,
      requireCny: amount.requireCny,
    })),
    byReservation: mapped,
  }
}

export function reviewActionAmounts(
  action: BudgetReviewAction,
  rows: readonly BudgetReservationRecord[],
  amounts: readonly ReviewAmount[],
): ReviewActionAmountPlan {
  if (action === 'review' || action === 'release') return emptyAmountAction(action, rows, amounts)
  if (action === 'settle') return settleAmounts(rows, amounts)
  return reverseAmounts(rows, amounts)
}

function reviewResult(snapshot: CaseSnapshot): ReviewSnapshot {
  return { ...snapshot.views }
}

export function reviewActionPayload(input: {
  readonly request: ApplyBudgetReviewActionInput
  readonly actionId: string
  readonly taskId: string
  readonly traceId: string
  readonly requestDigest: string
  readonly effectiveAmounts: Record<string, unknown>[]
  readonly beforeStatus: string
  readonly snapshot: CaseSnapshot
}): Record<string, unknown> {
  return {
    id: input.actionId,
    reviewId: input.request.reviewId,
    taskId: input.taskId,
    actorUserId: input.request.actorUserId,
    action: input.request.action,
    reason: input.request.reason,
    basis: input.request.basis,
    amounts: input.effectiveAmounts,
    idempotencyKey: input.request.idempotencyKey,
    traceId: input.traceId,
    requestDigest: input.requestDigest,
    beforeStatus: input.beforeStatus,
    afterStatus: input.snapshot.state.status,
    reviewVersion: input.snapshot.state.version,
    createdAt: input.request.now.toISOString(),
    result: reviewResult(input.snapshot),
  }
}

export type ReviewActionEntryInput = {
  readonly first: BudgetReservationRecord
  readonly reason: string
  readonly idempotencyKey: string
  readonly actionId: string
  readonly payload: Record<string, unknown>
  readonly now: Date
}

export function reviewActionEntry(input: ReviewActionEntryInput) {
  return {
    id: `bldg_${randomUUID()}`,
    ...ledgerScope(input.first),
    taskId: input.first.taskId,
    reservationId: null,
    kind: 'review_action',
    reservedDelta: 0n,
    settledDelta: 0n,
    reversedDelta: 0n,
    idempotencyKey: `review-action:${input.actionId}`,
    reason: input.reason,
    createdAt: input.now,
    reviewActionId: input.actionId,
    reviewActionKey: input.idempotencyKey,
    reviewAction: input.payload,
  }
}

import { randomUUID } from 'node:crypto'
import type { BusinessTransaction } from '@optisensus/database'
import type { BudgetReservationRecord, LedgerEntryRecord } from './budget-records.js'
import {
  manualBudgetReviewStatus,
  reviewAuditText,
  type BudgetReviewAction,
  type BudgetReviewStatus,
  type BudgetReviewTarget,
} from './budget-review-state.js'
import { currentTraceId } from './observability-context.js'
import { TaskError } from './task-policy.js'
import {
  normalizedReviewDigest,
  replayReviewAction,
  reviewActionAmounts,
  reviewActionPayload,
  storedReviewResponse,
} from './usage-review-action.js'
import { snapshotGroup, type CaseSnapshot } from './usage-review-reconciliation.js'
import type { ReviewAmountInput } from './usage-review-types.js'
import type {
  ApplyBudgetReviewActionInput,
  BudgetReviewActionResponse,
  LedgerScope,
  UsageAdminWrite,
} from './usage-store-types.js'

type ReviewActionPlan = {
  readonly actionId: string
  readonly reason: string
  readonly basis: string
  readonly requestDigest: string
  readonly beforeVersion: number
  readonly beforeStatus: string
  readonly nextStatus: string
  readonly amounts: ReturnType<typeof reviewActionAmounts>
}

type ReviewContext = {
  readonly tx: BusinessTransaction
  readonly input: ApplyBudgetReviewActionInput
  readonly scope: LedgerScope
  readonly db: BudgetReviewActionDb
}

type ReviewReverseInput = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId: string
  readonly reservationId: string
  readonly amount: number
  readonly requireCny: boolean
  readonly reason: string
  readonly idempotencyKey: string
  readonly entryIdempotencyKey: string
  readonly reviewActionId: string
  readonly syncReview: false
  readonly now: Date
}

export type BudgetReviewActionDb = {
  lock(
    tx: BusinessTransaction,
    input: LedgerScope & { readonly projectId: string; readonly reviewId: string },
  ): Promise<void>
  rows(
    tx: BusinessTransaction,
    scope: LedgerScope,
    projectId: string,
    reviewId: string,
  ): Promise<BudgetReservationRecord[]>
  findAction(tx: BusinessTransaction, taskId: string, key: string): Promise<LedgerEntryRecord | null>
  markReviewed(
    tx: BusinessTransaction,
    input: {
      readonly taskId: string
      readonly reviewId: string
      readonly version: number
      readonly now: Date
    },
  ): Promise<number>
  release(
    tx: BusinessTransaction,
    rows: readonly BudgetReservationRecord[],
    reason: string,
    now: Date,
    actionId: string,
  ): Promise<BudgetReservationRecord[]>
  settle(
    tx: BusinessTransaction,
    input: {
      readonly taskId: string
      readonly rows: readonly BudgetReservationRecord[]
      readonly amounts: ReadonlyMap<string, ReviewAmountInput>
      readonly now: Date
      readonly actionId: string
    },
  ): Promise<void>
  reverse(tx: BusinessTransaction, input: ReviewReverseInput): Promise<void>
  close(
    tx: BusinessTransaction,
    taskId: string,
    target: BudgetReviewTarget,
    now: Date,
    force: boolean,
  ): Promise<boolean>
  snapshot(
    tx: BusinessTransaction,
    scope: LedgerScope,
    projectId: string,
    rows: readonly BudgetReservationRecord[],
  ): Promise<CaseSnapshot>
  createAction(
    tx: BusinessTransaction,
    input: {
      readonly taskId: string
      readonly first: BudgetReservationRecord
      readonly reason: string
      readonly idempotencyKey: string
      readonly actionId: string
      readonly payload: Record<string, unknown>
      readonly now: Date
    },
  ): Promise<LedgerEntryRecord>
}

function actionError(error: unknown, fallback: string): never {
  if (error instanceof TaskError) throw error
  const code = error instanceof Error ? error.message : fallback
  if (code === 'budget_exceeded_on_settlement') {
    throw new TaskError('BUDGET_EXCEEDED', '用户预算不足，暂停结算')
  }
  if (code === 'account_inconsistent') {
    throw new TaskError('BUDGET_ACCOUNT_INCONSISTENT', '预算账户状态不一致')
  }
  throw new TaskError('BUDGET_REVIEW_CONFLICT', '预算待核处置发生并发冲突')
}

async function applyReviewAction(
  context: ReviewContext,
  rows: readonly BudgetReservationRecord[],
  plan: ReviewActionPlan,
): Promise<void> {
  const { db, tx, input } = context
  const taskId = rows[0]!.taskId
  if (input.action === 'review') {
    const changed = await db.markReviewed(tx, {
      taskId,
      reviewId: reviewIdFor(input, rows),
      version: plan.beforeVersion,
      now: input.now,
    })
    if (changed !== rows.length) throw new TaskError('BUDGET_REVIEW_CONFLICT', '预算待核项并发更新冲突')
    return
  }
  if (input.action === 'release') {
    const released = await db.release(tx, rows, plan.reason, input.now, plan.actionId)
    if (released.length !== rows.length) {
      throw new TaskError('BUDGET_REVIEW_CONFLICT', '预算待核释放状态发生冲突')
    }
    await closeOrConflict(context, taskId, 'released', false)
    return
  }
  if (input.action === 'settle') {
    try {
      await db.settle(tx, {
        taskId,
        rows,
        amounts: plan.amounts.byReservation,
        now: input.now,
        actionId: plan.actionId,
      })
    } catch (error) {
      actionError(error, 'budget_review_settle_failed')
    }
    await closeOrConflict(context, taskId, 'settled', false)
    return
  }
  await applyReverse(context, rows, plan)
}

function reviewIdFor(input: ApplyBudgetReviewActionInput, rows: readonly BudgetReservationRecord[]): string {
  return rows[0]?.reviewId ?? input.reviewId
}

async function closeOrConflict(
  context: ReviewContext,
  taskId: string,
  target: BudgetReviewTarget,
  force: boolean,
): Promise<void> {
  if (!(await context.db.close(context.tx, taskId, target, context.input.now, force))) {
    throw new TaskError('BUDGET_REVIEW_CONFLICT', '预算待核状态转换未完成')
  }
}

async function applyReverse(
  context: ReviewContext,
  rows: readonly BudgetReservationRecord[],
  plan: ReviewActionPlan,
): Promise<void> {
  const { db, tx, input } = context
  const taskId = rows[0]!.taskId
  for (const row of rows) {
    const amount = plan.amounts.byReservation.get(row.id)
    if (amount === undefined) continue
    try {
      await db.reverse(tx, {
        workspaceId: input.workspaceId,
        ownerNamespace: input.ownerNamespace,
        workbench: input.workbench,
        projectId: input.projectId,
        reservationId: row.id,
        amount: amount.amount,
        requireCny: amount.requireCny,
        reason: plan.reason,
        idempotencyKey: input.idempotencyKey,
        entryIdempotencyKey: `review:${plan.actionId}:reverse:${row.id}`,
        reviewActionId: plan.actionId,
        syncReview: false,
        now: input.now,
      })
    } catch (error) {
      actionError(error, 'budget_review_reverse_failed')
    }
  }
  await closeOrConflict(context, taskId, 'reversed', true)
}

function nextStatusOf(status: BudgetReviewStatus, action: BudgetReviewAction): string {
  const next = manualBudgetReviewStatus(status, action)
  if (next === null) throw new TaskError('BUDGET_REVIEW_CONFLICT', '预算待核项当前状态不允许该操作')
  return next
}

export async function executeBudgetReviewAction(
  run: UsageAdminWrite,
  input: ApplyBudgetReviewActionInput,
  db: BudgetReviewActionDb,
): Promise<BudgetReviewActionResponse> {
  const reason = reviewAuditText(input.reason, 256)
  const basis = reviewAuditText(input.basis, 1000)
  if (reason === null || basis === null) {
    throw new TaskError('INVALID_INPUT', '核对原因或依据不合法')
  }
  const normalized = { ...input, reason, basis }
  const requestDigest = normalizedReviewDigest(normalized)
  const traceId = currentTraceId() ?? 'trace-unavailable'
  const scope = {
    workspaceId: input.workspaceId,
    ownerNamespace: input.ownerNamespace,
    workbench: input.workbench,
  }
  const writeScope = {
    ...scope,
    actorUserId: input.actorUserId,
    ...(input.entitlementId === undefined ? {} : { entitlementId: input.entitlementId }),
    ...(input.projectId.length === 0 ? {} : { projectId: input.projectId }),
  }
  return run(
    writeScope,
    (tx) => db.lock(tx, { ...scope, projectId: input.projectId, reviewId: input.reviewId }),
    (tx) => runReviewTransaction({ tx, input: normalized, scope, db }, requestDigest, traceId),
  )
}

async function runReviewTransaction(
  context: ReviewContext,
  requestDigest: string,
  traceId: string,
): Promise<BudgetReviewActionResponse> {
  const { db, tx, input, scope } = context
  const rows = await db.rows(tx, scope, input.projectId, input.reviewId)
  if (rows.length === 0) throw new TaskError('BUDGET_REVIEW_NOT_FOUND', '预算待核项不存在或无权访问')
  const existing = await db.findAction(tx, rows[0]!.taskId, input.idempotencyKey)
  if (existing !== null) return replayReviewAction(existing, input.actorUserId, requestDigest)
  const before = snapshotGroup(rows, input.reviewId)
  if (before.version !== input.expectedVersion) {
    throw new TaskError('BUDGET_REVIEW_CONFLICT', '核对依据已更新，请刷新后再确认')
  }
  const plan: ReviewActionPlan = {
    actionId: `braction_${randomUUID()}`,
    reason: input.reason,
    basis: input.basis,
    requestDigest,
    beforeVersion: before.version,
    beforeStatus: before.status,
    nextStatus: nextStatusOf(before.status, input.action),
    amounts: reviewActionAmounts(input.action, rows, input.amounts),
  }
  await applyReviewAction(context, rows, plan)
  return finishAction(context, plan, traceId)
}

async function finishAction(
  context: ReviewContext,
  plan: ReviewActionPlan,
  traceId: string,
): Promise<BudgetReviewActionResponse> {
  const { db, tx, input, scope } = context
  const afterRows = await db.rows(tx, scope, input.projectId, input.reviewId)
  if (afterRows.length === 0) throw new TaskError('BUDGET_REVIEW_NOT_FOUND', '预算待核项不存在或无权访问')
  const snapshot = await db.snapshot(tx, scope, input.projectId, afterRows)
  if (snapshot.views.reconciliation.consistent !== true) {
    throw new TaskError('BUDGET_ACCOUNT_INCONSISTENT', '预算待核处置后汇总不一致')
  }
  if (snapshot.state.status !== plan.nextStatus || snapshot.state.version !== plan.beforeVersion + 1) {
    throw new TaskError('BUDGET_REVIEW_CONFLICT', '预算待核状态转换结果不一致')
  }
  const payload = reviewActionPayload({
    request: input,
    actionId: plan.actionId,
    taskId: afterRows[0]!.taskId,
    traceId,
    requestDigest: plan.requestDigest,
    effectiveAmounts: plan.amounts.effective,
    beforeStatus: plan.beforeStatus,
    snapshot,
  })
  const entry = await db.createAction(tx, {
    taskId: afterRows[0]!.taskId,
    first: afterRows[0]!,
    reason: plan.reason,
    idempotencyKey: input.idempotencyKey,
    actionId: plan.actionId,
    payload,
    now: input.now,
  })
  return storedReviewResponse(payload, entry)
}

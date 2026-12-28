import { saveJournal, settleVideo } from './video-journal.ts'
import { sameSettledInput, invalidCharge } from './model-cost.ts'
import { isDeepStrictEqual } from 'node:util'

import type { JmBudgetLedgerTx } from '../jm-budget-ledger.ts'
import {
  loadBudgetDetail,
  loadTaskWithMedia,
  mapTaskBudgetError,
  requireRequest,
} from './budget-ops-helpers.ts'
import type { ReverseBudgetBodyInput } from './budget-policy.ts'
import { JM_BUDGET_UNIT } from './budget-estimate.ts'
import { requestViewOf, type JmBudgetDetailView, type JmBudgetRequestView } from './budget-views.ts'
import { JmError } from './errors.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import type { JmBudgetRequestRecord, JmTaskMediaRecord, JmTaskRecord } from './types.ts'

export { buildRequestMetadata } from './budget-ops-helpers.ts'

export type BudgetOpOutcome = {
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  budget: JmBudgetDetailView
  replayed?: boolean
  request?: JmBudgetRequestView
  targetUserId?: string | null
}

export type LockedBudgetResult = {
  task: JmTaskRecord
  requestId: string
  replayed: boolean
  targetUserId?: string | null
}

import type { EffectiveReview, TrustedSettleInput } from './budget-types.ts'
export type { TrustedSettleInput } from './budget-types.ts'
import type { TrustedReleaseInput, TrustedReviewInput } from './budget-types.ts'
export type { TrustedReleaseInput, TrustedReviewInput } from './budget-types.ts'
type LockOptions = { readonly lockGeneration?: boolean }

export async function withBudgetTaskLock<T>(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  fn: (tx: JmBudgetLedgerTx, task: JmTaskRecord) => Promise<T>,
  options: LockOptions = {},
): Promise<T> {
  const budget = await deps.budget()
  return budget.withJmBudgetLock(taskId, context.scope, async (tx) => {
    if (options.lockGeneration === true) await tx.lockGeneration()
    const task = await deps.store.taskById(taskId, context.scope)
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    return fn(tx, task)
  })
}

async function patchProviderRequestId(
  tx: JmBudgetLedgerTx,
  req: JmBudgetRequestRecord,
  providerRequestId: string | null | undefined,
  now: Date,
): Promise<void> {
  if (typeof providerRequestId !== 'string' || providerRequestId.length === 0) return
  if (providerRequestId === req.providerRequestId) return
  await tx.updateReservationMetadata(req.ledgerTaskKey, { providerRequestId }, now)
}

export async function finishBudgetOutcome(
  deps: JmOperationDeps,
  context: JmProjectContext,
  result: LockedBudgetResult,
): Promise<BudgetOpOutcome> {
  let task = result.task
  if (!result.replayed) {
    const bumped = await deps.store.bumpTaskVersion(task.id, context.scope, deps.now())
    const refreshed = bumped ? await deps.store.taskById(task.id, context.scope) : null
    if (refreshed) task = refreshed
  }
  const loaded = await loadTaskWithMedia(deps, context, task)
  const request = task.budgetRequests.find((entry) => entry.idempotencyKey === result.requestId)
  if (!request) throw new JmError('JM_STATE_INCONSISTENT', '缺少对应预算预留记录')
  return {
    ...loaded,
    replayed: result.replayed,
    request: requestViewOf(request),
    ...(result.targetUserId === undefined ? {} : { targetUserId: result.targetUserId }),
    budget: await loadBudgetDetail(deps, context, task),
  }
}

function differs(existing: string | null, incoming: string | null | undefined): boolean {
  return existing !== null && incoming !== null && incoming !== undefined && existing !== incoming
}

function referencesConflict(req: JmBudgetRequestRecord, input: Omit<TrustedReviewInput, 'reason'>): boolean {
  // 旧待核意图可能把调用号当成执行号。禁止重放时首次绑定，也不覆盖已落账的引用。
  if (input.executionId && input.executionId !== input.providerRequestId) return true
  return (
    differs(req.executionId, input.executionId) ||
    differs(req.usageId, input.usageId) ||
    differs(req.providerRequestId, input.providerRequestId)
  )
}

function effectiveReview(req: JmBudgetRequestRecord, input: TrustedReviewInput): EffectiveReview {
  if (input.reason === 'usage_reference_mismatch' || referencesConflict(req, input)) {
    return {
      reason: 'usage_reference_mismatch',
      desiredExecutionId: req.executionId,
      desiredUsageId: req.usageId,
      desiredProviderRequestId: req.providerRequestId,
      bindExecutionId: null,
      bindUsageId: null,
      patchProvider: null,
    }
  }
  const provider = input.providerRequestId ?? req.providerRequestId
  return {
    reason: input.reason,
    desiredExecutionId: input.executionId ?? req.executionId,
    desiredUsageId: input.usageId ?? req.usageId,
    desiredProviderRequestId: provider,
    bindExecutionId: input.executionId ?? null,
    bindUsageId: input.usageId ?? null,
    patchProvider:
      typeof input.providerRequestId === 'string' && input.providerRequestId !== req.providerRequestId
        ? input.providerRequestId
        : null,
  }
}

function sameReview(req: JmBudgetRequestRecord, eff: EffectiveReview): boolean {
  return (
    req.status === 'review_required' &&
    req.reviewReason === eff.reason &&
    req.executionId === eff.desiredExecutionId &&
    req.usageId === eff.desiredUsageId &&
    req.providerRequestId === eff.desiredProviderRequestId
  )
}

export async function applyTrustedReviewInLock(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  req: JmBudgetRequestRecord,
  input: TrustedReviewInput,
  now: Date,
): Promise<LockedBudgetResult> {
  if (['settled', 'released', 'cancelled'].includes(req.status)) {
    return { task, requestId: req.idempotencyKey, replayed: true }
  }
  const eff = effectiveReview(req, input)
  const cost = eff.reason === input.reason ? input.cost : undefined
  if (sameReview(req, eff) && (!cost || isDeepStrictEqual(req.cost, cost)))
    return { task, requestId: req.idempotencyKey, replayed: true }
  if (req.unheldAccountId)
    return saveJournal(
      tx,
      task,
      {
        ...req,
        ...(cost && { cost }),
        status: 'review_required',
        reviewReason: eff.reason,
        executionId: eff.desiredExecutionId,
        usageId: eff.desiredUsageId,
        providerRequestId: eff.desiredProviderRequestId,
      },
      now,
    )
  try {
    await tx.markBudgetReview(req.ledgerTaskKey, eff.reason, {
      executionId: eff.bindExecutionId,
      usageId: eff.bindUsageId,
      now,
    })
  } catch (error) {
    mapTaskBudgetError(error)
  }
  if (cost) await tx.updateReservationMetadata(req.ledgerTaskKey, { cost }, now)
  await patchProviderRequestId(tx, req, eff.patchProvider, now)
  return { task: await tx.hydrateTask(task), requestId: req.idempotencyKey, replayed: false }
}

function releaseReferencesConflict(req: JmBudgetRequestRecord, input: TrustedReleaseInput): boolean {
  return (
    differs(req.usageId, input.usageId) ||
    (req.executionId !== null && req.executionId !== input.providerRequestId) ||
    (req.providerRequestId !== null && req.providerRequestId !== input.providerRequestId)
  )
}

export async function applyTrustedReleaseInLock(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  req: JmBudgetRequestRecord,
  input: TrustedReleaseInput,
  now: Date,
): Promise<LockedBudgetResult> {
  if (req.status === 'released' || req.status === 'cancelled' || req.status === 'settled') {
    return { task, requestId: req.idempotencyKey, replayed: true }
  }
  if (input.usageId && releaseReferencesConflict(req, input)) {
    return applyTrustedReviewInLock(tx, task, req, { reason: 'usage_reference_mismatch' }, now)
  }
  if (req.unheldAccountId)
    return saveJournal(
      tx,
      task,
      { ...req, status: input.releaseKind, releaseReason: input.reason, releasedAt: now.toISOString() },
      now,
    )
  try {
    await tx.releaseTaskBudget(req.ledgerTaskKey, input.reason, now, input.releaseKind)
  } catch (error) {
    mapTaskBudgetError(error)
  }
  await patchProviderRequestId(tx, req, input.providerRequestId, now)
  return { task: await tx.hydrateTask(task), requestId: req.idempotencyKey, replayed: false }
}

function settlementIssue(req: JmBudgetRequestRecord, input: TrustedSettleInput) {
  if (referencesConflict(req, input)) return 'usage_reference_mismatch'
  return invalidCharge(req, input) ? 'platform_usage_cost_unavailable' : null
}
function settledReviewInput(
  outcome: { readonly reason: string; readonly kind: 'review' },
  input: TrustedSettleInput,
) {
  const mismatch = outcome.reason === 'usage_reference_mismatch'
  return {
    reason: outcome.reason,
    executionId: mismatch ? null : input.executionId,
    usageId: mismatch ? null : input.usageId,
    providerRequestId: input.providerRequestId,
  }
}

function assertSameSettled(req: JmBudgetRequestRecord, input: TrustedSettleInput): void {
  if (!sameSettledInput(req, input)) {
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '已结算请求参数与真实回执不一致，禁止覆盖')
  }
}

export async function applyTrustedSettleInLock(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  req: JmBudgetRequestRecord,
  input: TrustedSettleInput,
  now: Date,
): Promise<LockedBudgetResult> {
  if (confirmedVideo(req, input)) return settleVideo(tx, task, req, input, now)
  if (req.status === 'settled') {
    assertSameSettled(req, input)
    return { task, requestId: req.idempotencyKey, replayed: true }
  }
  if (['released', 'cancelled'].includes(req.status)) {
    throw new JmError('JM_BUDGET_STATE_INVALID', '已释放预留不能结算')
  }
  const reason = settlementIssue(req, input)
  if (reason) return applyTrustedReviewInLock(tx, task, req, { reason }, now)
  const measured = measuredUsage(input.measuredFeeMicros)
  let outcome: Awaited<ReturnType<JmBudgetLedgerTx['settleTaskBudget']>>
  try {
    outcome = await tx.settleTaskBudget(req.ledgerTaskKey, {
      executionId: input.executionId,
      usageId: input.usageId,
      measured,
      now,
    })
  } catch (error) {
    mapTaskBudgetError(error)
  }
  if (outcome.kind === 'skipped') throw new JmError('JM_STATE_INCONSISTENT', '缺少对应预留记录')
  if (outcome.kind === 'already_settled') {
    assertSameSettled(req, input)
    return { task: await tx.hydrateTask(task), requestId: req.idempotencyKey, replayed: true }
  }
  if (outcome.kind === 'review') {
    return applyTrustedReviewInLock(tx, task, req, settledReviewInput(outcome, input), now)
  }
  if (input.cost) await tx.updateReservationMetadata(req.ledgerTaskKey, { cost: input.cost }, now)
  await patchProviderRequestId(tx, req, input.providerRequestId, now)
  return { task: await tx.hydrateTask(task), requestId: req.idempotencyKey, replayed: false }
}

type TrustedLockArgs<T extends object> = {
  readonly deps: JmOperationDeps
  readonly context: JmProjectContext
  readonly taskId: string
  readonly requestId: string
  readonly input: T
  readonly apply: (
    tx: JmBudgetLedgerTx,
    task: JmTaskRecord,
    req: JmBudgetRequestRecord,
    input: T,
    now: Date,
  ) => Promise<LockedBudgetResult>
}

async function trustedLocked<T extends object>(args: TrustedLockArgs<T>): Promise<LockedBudgetResult> {
  return withBudgetTaskLock(
    args.deps,
    args.context,
    args.taskId,
    async (tx, task) => {
      const req = requireRequest(task, args.requestId)
      return args.apply(tx, task, req, args.input, args.deps.now())
    },
    { lockGeneration: true },
  )
}

export async function trustedSettleSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: TrustedSettleInput,
): Promise<BudgetOpOutcome> {
  const result = await trustedLocked({
    deps,
    context,
    taskId,
    requestId,
    input,
    apply: applyTrustedSettleInLock,
  })
  return finishBudgetOutcome(deps, context, result)
}

export async function trustedReleaseSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: TrustedReleaseInput,
): Promise<BudgetOpOutcome> {
  const result = await trustedLocked({
    deps,
    context,
    taskId,
    requestId,
    input,
    apply: applyTrustedReleaseInLock,
  })
  return finishBudgetOutcome(deps, context, result)
}

export async function trustedMarkSegmentBudgetReview(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: TrustedReviewInput,
): Promise<BudgetOpOutcome> {
  const result = await trustedLocked({
    deps,
    context,
    taskId,
    requestId,
    input,
    apply: applyTrustedReviewInLock,
  })
  return finishBudgetOutcome(deps, context, result)
}

export async function reverseSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: ReverseBudgetBodyInput,
): Promise<BudgetOpOutcome> {
  const result = await withBudgetTaskLock(
    deps,
    context,
    taskId,
    async (tx, task) => {
      const req = requireRequest(task, requestId)
      if (input.feeCurrency && req.feeCurrency !== input.feeCurrency)
        throw new JmError('JM_BUDGET_INVALID', '预留币种不匹配')
      if (!req.reservationId) throw new JmError('JM_BUDGET_REQUEST_NOT_FOUND', '预留尚未绑定账本记录')
      const now = deps.now()
      let reversed: Awaited<ReturnType<JmBudgetLedgerTx['reverseReservation']>>
      try {
        reversed = await tx.reverseReservation({
          workspaceId: context.scope.workspaceId,
          ownerNamespace: context.scope.ownerNamespace,
          workbench: context.scope.workbench,
          reservationId: req.reservationId,
          amount: input.amount,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
          now,
        })
      } catch (error) {
        mapTaskBudgetError(error)
      }
      const reservation = await tx.reservationForTaskKey(req.ledgerTaskKey)
      return {
        task: await tx.hydrateTask(task),
        requestId: req.idempotencyKey,
        replayed: reversed.kind === 'replayed',
        targetUserId: reservation?.userId ?? null,
      }
    },
    { lockGeneration: true },
  )
  return finishBudgetOutcome(deps, context, result)
}
function confirmedVideo(req: JmBudgetRequestRecord, input: TrustedSettleInput) {
  return input.cost && !settlementIssue(req, input) && !['released', 'cancelled'].includes(req.status)
}

function measuredUsage(value: number | null) {
  return value === null ? {} : { [JM_BUDGET_UNIT]: value }
}

import {
  applyTrustedReleaseInLock,
  applyTrustedReviewInLock,
  applyTrustedSettleInLock,
  finishBudgetOutcome,
  withBudgetTaskLock,
  type BudgetOpOutcome,
  type LockedBudgetResult,
} from './budget-settle.ops.ts'
import { mapTaskBudgetError, requireRequest } from './budget-ops-helpers.ts'
import type { MarkReviewBodyInput, ReleaseBudgetBodyInput, SettleBudgetBodyInput } from './budget-policy.ts'
import { JmError } from './errors.ts'
import type { JmBudgetLedgerTx } from '../jm-budget-ledger.ts'
import { resolveUserSettleAction, type BudgetAction } from './budget-receipt.ts'
import { activeGenerationRecord, isGenerationActive, type JmGenerationRecord } from './generation-types.ts'
import { recordOfAttempt, stateOf } from './generation-view.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import type { JmBudgetRequestRecord, JmTaskRecord } from './types.ts'

async function requireOwnedReservation(
  tx: JmBudgetLedgerTx,
  req: JmBudgetRequestRecord,
  context: JmProjectContext,
): Promise<void> {
  const reservation = await tx.reservationForTaskKey(req.ledgerTaskKey)
  if (!reservation) throw new JmError('JM_BUDGET_REQUEST_NOT_FOUND', '未找到对应的预算预留记录')
  if (reservation.userId !== context.userId) {
    throw new JmError('JM_AUTHORIZATION_DENIED', '只能操作自己的预算预留')
  }
}

function linkedRecordOf(task: JmTaskRecord, req: JmBudgetRequestRecord): JmGenerationRecord | null {
  const matches = stateOf(task).records.filter((record) => record.budgetRequestKey === req.idempotencyKey)
  return matches.at(-1) ?? null
}

function recordOwnedBy(task: JmTaskRecord, record: JmGenerationRecord, context: JmProjectContext): boolean {
  if (record.origin === null) return false
  return (
    record.origin.actorId === context.userId &&
    record.origin.ownerNamespace === task.ownerNamespace &&
    record.origin.projectId === task.projectId
  )
}

function assertReleaseUnlinked(task: JmTaskRecord, req: JmBudgetRequestRecord): void {
  const state = stateOf(task)
  if (state.records.some((record) => record.budgetRequestKey === req.idempotencyKey)) {
    throw new JmError('JM_BUDGET_STATE_INVALID', '生成已关联，不能通过用户释放预留')
  }
  if (activeGenerationRecord(state, req.segmentIndex)) {
    throw new JmError('JM_BUDGET_STATE_INVALID', '生成进行中，不能通过用户释放预留')
  }
}

function terminalInvalid(): never {
  throw new JmError('JM_BUDGET_STATE_INVALID', '当前预留状态不允许该操作')
}

type ReservationEdit = {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  requestId: string
}

async function editOwnedReservation(
  { deps, context, taskId, requestId }: ReservationEdit,
  apply: (
    tx: JmBudgetLedgerTx,
    task: JmTaskRecord,
    request: JmBudgetRequestRecord,
  ) => Promise<'replay' | 'changed'>,
): Promise<BudgetOpOutcome> {
  const result = await withBudgetTaskLock(
    deps,
    context,
    taskId,
    async (tx, task) => {
      const req = requireRequest(task, requestId)
      await requireOwnedReservation(tx, req, context)
      try {
        const replayed = (await apply(tx, task, req)) === 'replay'
        return { task: replayed ? task : await tx.hydrateTask(task), requestId: req.idempotencyKey, replayed }
      } catch (error) {
        mapTaskBudgetError(error)
      }
    },
    { lockGeneration: true },
  )
  return finishBudgetOutcome(deps, context, result)
}

export function releaseSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: ReleaseBudgetBodyInput,
): Promise<BudgetOpOutcome> {
  return editOwnedReservation({ deps, context, taskId, requestId }, async (tx, task, req) => {
    if (req.status === 'released' || req.status === 'cancelled') return 'replay'
    if (req.status === 'settled') terminalInvalid()
    if (req.status === 'review_required') {
      throw new JmError('JM_BUDGET_REVIEW_REQUIRED', '回执待核对期间禁止通过用户释放预留')
    }
    assertReleaseUnlinked(task, req)
    await tx.releaseTaskBudget(req.ledgerTaskKey, input.reason, deps.now(), input.kind)
    return 'changed'
  })
}

function assertReviewReferences(
  req: JmBudgetRequestRecord,
  input: MarkReviewBodyInput & { executionId?: string; usageId?: string },
): void {
  const providerChanged =
    input.providerRequestId !== undefined && input.providerRequestId !== req.providerRequestId
  const executionChanged = input.executionId !== undefined && input.executionId !== req.executionId
  const usageChanged = input.usageId !== undefined && input.usageId !== req.usageId
  if (providerChanged || executionChanged || usageChanged) {
    throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '预算回执引用只能由平台真实回执写入')
  }
}

function sameUserReview(
  req: JmBudgetRequestRecord,
  input: MarkReviewBodyInput & { executionId?: string; usageId?: string },
): boolean {
  return (
    req.status === 'review_required' &&
    req.reviewReason === input.reason &&
    req.providerRequestId === (input.providerRequestId ?? req.providerRequestId) &&
    req.executionId === (input.executionId ?? req.executionId) &&
    req.usageId === (input.usageId ?? req.usageId)
  )
}

export function markSegmentBudgetReview(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: MarkReviewBodyInput & { executionId?: string; usageId?: string },
): Promise<BudgetOpOutcome> {
  return editOwnedReservation({ deps, context, taskId, requestId }, async (tx, _task, req) => {
    if (req.status === 'settled' || req.status === 'released' || req.status === 'cancelled') terminalInvalid()
    assertReviewReferences(req, input)
    if (sameUserReview(req, input)) return 'replay'
    await tx.markBudgetReview(req.ledgerTaskKey, input.reason, {
      executionId: null,
      usageId: null,
      now: deps.now(),
    })
    return 'changed'
  })
}

function sameUserSettledInput(req: JmBudgetRequestRecord, input: SettleBudgetBodyInput): boolean {
  return (
    req.executionId === input.executionId &&
    req.usageId === input.usageId &&
    req.measuredQuantity === input.measuredFeeMicros
  )
}

type SettlePreflight =
  | { readonly kind: 'replay'; readonly task: JmTaskRecord }
  | {
      readonly kind: 'resolved'
      readonly task: JmTaskRecord
      readonly record: JmGenerationRecord
      readonly attemptId: string
    }

async function settlePreflightInLock(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  requestId: string,
  input: SettleBudgetBodyInput,
  context: JmProjectContext,
): Promise<SettlePreflight> {
  const req = requireRequest(task, requestId)
  await requireOwnedReservation(tx, req, context)
  if (req.status === 'settled') {
    if (!sameUserSettledInput(req, input)) {
      throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '已结算请求参数与真实回执不一致，禁止覆盖')
    }
    return { kind: 'replay', task }
  }
  if (req.status === 'released' || req.status === 'cancelled') terminalInvalid()
  const record = linkedRecordOf(task, req)
  if (!record) {
    throw new JmError('JM_BUDGET_STATE_INVALID', '缺少已关联的真实生成记录，不能手动结算')
  }
  if (!recordOwnedBy(task, record, context)) {
    throw new JmError('JM_AUTHORIZATION_DENIED', '只能结算自己提交的生成记录')
  }
  if (isGenerationActive(record.status)) {
    throw new JmError('JM_BUDGET_STATE_INVALID', '生成尚未结束，不能通过用户结算预留')
  }
  return { kind: 'resolved', task, record, attemptId: record.attemptId }
}

function applyResolvedAction(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  req: JmBudgetRequestRecord,
  action: BudgetAction,
  now: Date,
): Promise<LockedBudgetResult> {
  if (action.kind === 'settle') {
    return applyTrustedSettleInLock(
      tx,
      task,
      req,
      {
        executionId: action.executionId,
        usageId: action.usageId,
        measuredFeeMicros: action.measuredFeeMicros,
        ...(action.providerRequestId === undefined ? {} : { providerRequestId: action.providerRequestId }),
      },
      now,
    )
  }
  if (action.kind === 'release') {
    return applyTrustedReleaseInLock(
      tx,
      task,
      req,
      { releaseKind: action.releaseKind, reason: action.reason },
      now,
    )
  }
  return applyTrustedReviewInLock(
    tx,
    task,
    req,
    {
      reason: action.reason,
      ...(action.providerRequestId === undefined ? {} : { providerRequestId: action.providerRequestId }),
      ...(action.executionId === undefined ? {} : { executionId: action.executionId }),
      ...(action.usageId === undefined ? {} : { usageId: action.usageId }),
    },
    now,
  )
}

type FinalSettleInput = {
  readonly requestId: string
  readonly attemptId: string
  readonly action: BudgetAction
  readonly context: JmProjectContext
}

async function settleFinalInLock(
  tx: JmBudgetLedgerTx,
  task: JmTaskRecord,
  input: FinalSettleInput,
  now: Date,
): Promise<LockedBudgetResult> {
  const req = requireRequest(task, input.requestId)
  await requireOwnedReservation(tx, req, input.context)
  const record = recordOfAttempt(stateOf(task), input.attemptId)
  if (!record || record.budgetRequestKey !== req.idempotencyKey) {
    throw new JmError('JM_BUDGET_STATE_INVALID', '关联的生成记录已变化，请刷新后重试')
  }
  if (!recordOwnedBy(task, record, input.context)) {
    throw new JmError('JM_AUTHORIZATION_DENIED', '只能结算自己提交的生成记录')
  }
  if (isGenerationActive(record.status)) {
    throw new JmError('JM_BUDGET_STATE_INVALID', '生成尚未结束，不能通过用户结算预留')
  }
  return applyResolvedAction(tx, task, req, input.action, now)
}

export async function settleSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: SettleBudgetBodyInput,
): Promise<BudgetOpOutcome> {
  const preflight = await withBudgetTaskLock(
    deps,
    context,
    taskId,
    async (tx, task) => settlePreflightInLock(tx, task, requestId, input, context),
    { lockGeneration: true },
  )
  if (preflight.kind === 'replay') {
    return finishBudgetOutcome(deps, context, {
      task: preflight.task,
      requestId,
      replayed: true,
    })
  }
  const action = await resolveUserSettleAction({
    deps,
    context,
    task: preflight.task,
    record: preflight.record,
  })
  const result = await withBudgetTaskLock(
    deps,
    context,
    taskId,
    async (tx, task) =>
      settleFinalInLock(tx, task, { requestId, attemptId: preflight.attemptId, action, context }, deps.now()),
    { lockGeneration: true },
  )
  return finishBudgetOutcome(deps, context, result)
}

import {
  loadBudgetDetail,
  loadTaskWithMedia,
  mapTaskBudgetError,
  replaceRequest,
  requireRequest,
} from './budget-ops-helpers.ts'
import type {
  MarkReviewBodyInput,
  ReleaseBudgetBodyInput,
  ReserveBudgetBodyInput,
  ReverseBudgetBodyInput,
  SettleBudgetBodyInput,
} from './budget-policy.ts'
import { JM_BUDGET_UNIT, taskCommittedAmount } from './budget-estimate.ts'
import { requestViewOf, type JmBudgetDetailView, type JmBudgetRequestView } from './budget-views.ts'
import { JmError } from './errors.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import type { JmBudgetRequestRecord, JmTaskMediaRecord, JmTaskRecord } from './types.ts'

export type BudgetOpOutcome = {
  task: JmTaskRecord
  media: JmTaskMediaRecord[]
  budget: JmBudgetDetailView
  replayed?: boolean
  request?: JmBudgetRequestView
}

export async function finishBudgetOutcome(
  deps: JmOperationDeps,
  context: JmProjectContext,
  result: { task: JmTaskRecord; request: JmBudgetRequestRecord; replayed: boolean },
): Promise<BudgetOpOutcome> {
  const loaded = await loadTaskWithMedia(deps, context, result.task)
  return {
    ...loaded,
    replayed: result.replayed,
    request: requestViewOf(result.request),
    budget: await loadBudgetDetail(deps, context, result.task),
  }
}

type BuildRequestInput = {
  task: JmTaskRecord
  body: ReserveBudgetBodyInput
  digest: string
  ledgerTaskKey: string
  durationSec: number
  modelId: string
  modelConfigVersion: number
  profile: { resolution: '480p' | '720p' | '1080p'; aspectRatio: '9:16'; mode: 'standard' | 'draft' }
  rule: { id: string; version: number; ratePerSecond: number }
  signature: string
  reservation: {
    id: string
    status: 'reserved' | 'settled' | 'released'
    estimatedAmount: number
    settledAmount: number
    reversedAmount: number
    measuredQuantity: number | null
    executionId: string | null
    usageId: string | null
    releaseReason: string | null
    settledAt: Date | null
    releasedAt: Date | null
  }
  nowIso: string
}

export function buildRequestFromReservation(input: BuildRequestInput): JmBudgetRequestRecord {
  const res = input.reservation
  const baseMeta = {
    idempotencyKey: input.body.idempotencyKey,
    requestDigest: input.digest,
    ledgerTaskKey: input.ledgerTaskKey,
    reservationId: res.id,
    segmentIndex: input.body.segmentIndex,
    durationSec: input.durationSec,
    resolution: input.profile.resolution,
    aspectRatio: input.profile.aspectRatio,
    mode: input.profile.mode,
    quoteSignature: input.signature,
    pricingRuleId: input.rule.id,
    pricingRuleVersion: input.rule.version,
    ratePerSecond: input.rule.ratePerSecond,
    modelProfileKey: input.task.modelProfileKey ?? '',
    modelConfigVersion: input.modelConfigVersion,
    modelId: input.modelId,
    unit: JM_BUDGET_UNIT,
  }
  return {
    ...baseMeta,
    status: res.status,
    estimatedAmount: res.estimatedAmount,
    reservedAmount: res.status === 'reserved' ? res.estimatedAmount : 0,
    settledAmount: res.settledAmount,
    reversedAmount: res.reversedAmount,
    measuredQuantity: res.measuredQuantity,
    executionId: res.executionId,
    usageId: res.usageId,
    providerRequestId: null,
    reviewReason: null,
    releaseReason: res.releaseReason,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
    settledAt: res.settledAt?.toISOString() ?? null,
    releasedAt: res.releasedAt?.toISOString() ?? null,
  }
}

export async function releaseSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: ReleaseBudgetBodyInput,
): Promise<BudgetOpOutcome> {
  const result = await deps.store.withTaskBudgetLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const req = requireRequest(task, requestId)
    if (req.status === 'released' || req.status === 'cancelled') {
      return { task, request: req, replayed: true }
    }
    if (req.status === 'settled') {
      throw new JmError('JM_BUDGET_STATE_INVALID', '已结算预留不能释放，请使用冲正对账')
    }
    if (req.status === 'review_required' && !input.confirmedNotCharged) {
      throw new JmError('JM_BUDGET_REVIEW_REQUIRED', '回执待核对期间禁止直接释放预留，请先确认未被扣费')
    }
    const now = deps.now()
    const ledger = await deps.budget()
    try {
      await ledger.transaction((ltx) => ltx.releaseBudget(req.ledgerTaskKey, input.reason, now))
    } catch (error) {
      mapTaskBudgetError(error)
    }
    const updatedReq: JmBudgetRequestRecord = {
      ...req,
      status: input.kind,
      reservedAmount: 0,
      releaseReason: input.reason,
      updatedAt: now.toISOString(),
      releasedAt: now.toISOString(),
    }
    const nextRequests = replaceRequest(task.budgetRequests, updatedReq)
    const saved = await tx.saveBudgetState({
      budgetRequests: nextRequests,
      spent: taskCommittedAmount(nextRequests),
      now,
    })
    return { task: saved, request: updatedReq, replayed: false }
  })
  return finishBudgetOutcome(deps, context, result)
}

export async function markSegmentBudgetReview(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: MarkReviewBodyInput,
): Promise<BudgetOpOutcome> {
  const result = await deps.store.withTaskBudgetLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const req = requireRequest(task, requestId)
    if (req.status === 'settled' || req.status === 'released' || req.status === 'cancelled') {
      throw new JmError('JM_BUDGET_STATE_INVALID', '当前预留状态不能转为待核对')
    }
    const nextProvider = input.providerRequestId ?? req.providerRequestId
    if (
      req.status === 'review_required' &&
      req.reviewReason === input.reason &&
      req.providerRequestId === nextProvider
    ) {
      return { task, request: req, replayed: true }
    }
    const now = deps.now()
    const updatedReq: JmBudgetRequestRecord = {
      ...req,
      status: 'review_required',
      reviewReason: input.reason,
      providerRequestId: nextProvider,
      updatedAt: now.toISOString(),
    }
    const nextRequests = replaceRequest(task.budgetRequests, updatedReq)
    const saved = await tx.saveBudgetState({
      budgetRequests: nextRequests,
      spent: taskCommittedAmount(nextRequests),
      now,
    })
    return { task: saved, request: updatedReq, replayed: false }
  })
  return finishBudgetOutcome(deps, context, result)
}

function sameSettledInput(req: JmBudgetRequestRecord, input: SettleBudgetBodyInput): boolean {
  return (
    req.executionId === input.executionId &&
    req.usageId === input.usageId &&
    req.measuredQuantity === input.measuredFeeMicros
  )
}

function settledRecordFrom(
  req: JmBudgetRequestRecord,
  reservation: {
    settledAmount: number
    reversedAmount: number
    measuredQuantity: number | null
    executionId: string | null
    usageId: string | null
    settledAt: Date | null
  },
  providerRequestId: string | undefined,
  nowIso: string,
): JmBudgetRequestRecord {
  return {
    ...req,
    status: 'settled',
    reservedAmount: 0,
    settledAmount: reservation.settledAmount,
    reversedAmount: reservation.reversedAmount,
    measuredQuantity: reservation.measuredQuantity,
    executionId: reservation.executionId,
    usageId: reservation.usageId,
    providerRequestId: providerRequestId ?? req.providerRequestId,
    reviewReason: null,
    updatedAt: nowIso,
    settledAt: reservation.settledAt?.toISOString() ?? nowIso,
  }
}

async function applySettleOutcome(input: {
  deps: JmOperationDeps
  tx: Parameters<Parameters<JmOperationDeps['store']['withTaskBudgetLock']>[2]>[0]
  task: JmTaskRecord
  req: JmBudgetRequestRecord
  body: SettleBudgetBodyInput
  now: Date
}) {
  const ledger = await input.deps.budget()
  const outcome = await ledger.settleTaskBudget(input.req.ledgerTaskKey, {
    executionId: input.body.executionId,
    usageId: input.body.usageId,
    measured: input.body.measuredFeeMicros === null ? {} : { [JM_BUDGET_UNIT]: input.body.measuredFeeMicros },
    now: input.now,
  })
  const nowIso = input.now.toISOString()
  if (outcome.kind === 'review') {
    const reviewReq: JmBudgetRequestRecord = {
      ...input.req,
      status: 'review_required',
      executionId: input.body.executionId,
      usageId: input.body.usageId,
      providerRequestId: input.body.providerRequestId ?? input.req.providerRequestId,
      reviewReason: outcome.reason,
      updatedAt: nowIso,
    }
    const nextRequests = replaceRequest(input.task.budgetRequests, reviewReq)
    const saved = await input.tx.saveBudgetState({
      budgetRequests: nextRequests,
      spent: taskCommittedAmount(nextRequests),
      now: input.now,
    })
    return { task: saved, request: reviewReq, replayed: false }
  }
  const reservation = (await ledger.listReservations(input.req.ledgerTaskKey)).find(
    (entry) => entry.unit === JM_BUDGET_UNIT,
  )
  if (!reservation) throw new JmError('JM_STATE_INCONSISTENT', '缺少对应预留记录')
  const settledReq = settledRecordFrom(input.req, reservation, input.body.providerRequestId, nowIso)
  const nextRequests = replaceRequest(input.task.budgetRequests, settledReq)
  const saved = await input.tx.saveBudgetState({
    budgetRequests: nextRequests,
    spent: taskCommittedAmount(nextRequests),
    now: input.now,
  })
  return { task: saved, request: settledReq, replayed: outcome.kind === 'already_settled' }
}

export async function settleSegmentBudget(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  requestId: string,
  input: SettleBudgetBodyInput,
): Promise<BudgetOpOutcome> {
  const result = await deps.store.withTaskBudgetLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const req = requireRequest(task, requestId)
    if (req.status === 'settled') {
      if (!sameSettledInput(req, input)) {
        throw new JmError('JM_BUDGET_REQUEST_CONFLICT', '已结算请求参数不一致，禁止覆盖')
      }
      return { task, request: req, replayed: true }
    }
    if (req.status === 'released' || req.status === 'cancelled') {
      throw new JmError('JM_BUDGET_STATE_INVALID', '已释放预留不能结算')
    }
    return applySettleOutcome({ deps, tx, task, req, body: input, now: deps.now() })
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
  const result = await deps.store.withTaskBudgetLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) throw new JmError('JM_TASK_NOT_FOUND', '任务不存在或无权访问')
    const req = requireRequest(task, requestId)
    if (!req.reservationId) throw new JmError('JM_BUDGET_REQUEST_NOT_FOUND', '预留尚未绑定账本记录')
    const now = deps.now()
    const ledger = await deps.budget()
    let reversed: Awaited<ReturnType<typeof ledger.reverseReservation>>
    try {
      reversed = await ledger.reverseReservation({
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
    const updatedReq: JmBudgetRequestRecord = {
      ...req,
      reversedAmount: reversed.reservation.reversedAmount,
      updatedAt: now.toISOString(),
    }
    const nextRequests = replaceRequest(task.budgetRequests, updatedReq)
    const saved = await tx.saveBudgetState({
      budgetRequests: nextRequests,
      spent: taskCommittedAmount(nextRequests),
      now,
    })
    return { task: saved, request: updatedReq, replayed: reversed.kind === 'replayed' }
  })
  return finishBudgetOutcome(deps, context, result)
}

import { actionFromIntent, resolveSavedPlatformIntent, type BudgetAction } from './budget-receipt.ts'
import {
  trustedMarkSegmentBudgetReview,
  trustedReleaseSegmentBudget,
  trustedSettleSegmentBudget,
} from './budget-settle.ops.ts'
import { invocationMatches, originalCallerOf } from './generation-reconcile-context.ts'
import { recordOfAttempt, stateOf } from './generation-view.ts'
import { replaceGenerationRecord, type JmBudgetIntent, type JmGenerationRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import type { JmBudgetRequestRecord, JmTaskRecord } from './types.ts'

function originMismatch(task: JmTaskRecord, record: JmGenerationRecord): boolean {
  if (record.origin === null) return false
  return record.origin.ownerNamespace !== task.ownerNamespace || record.origin.projectId !== task.projectId
}

function mismatchReview(record: JmGenerationRecord): Extract<BudgetAction, { kind: 'review' }> {
  const action: Extract<BudgetAction, { kind: 'review' }> = {
    kind: 'review',
    reason: 'usage_reference_mismatch',
  }
  const executionId = record.providerRequestId
  if (executionId !== null) action.executionId = executionId
  if (record.providerRequestId !== null) action.providerRequestId = record.providerRequestId
  return action
}

type ResolveInput = {
  readonly deps: JmOperationDeps
  readonly context: JmProjectContext
  readonly task: JmTaskRecord
  readonly record: JmGenerationRecord
  readonly intent: JmBudgetIntent
}

async function actionForIntent(input: ResolveInput): Promise<BudgetAction | null> {
  if (originMismatch(input.task, input.record)) return mismatchReview(input.record)
  if (input.intent.kind === 'platform') {
    return resolveSavedPlatformIntent({
      deps: input.deps,
      context: input.context,
      task: input.task,
      record: input.record,
      intent: input.intent,
    })
  }
  return actionFromIntent(input.intent)
}

function ledgerContextOf(
  task: JmTaskRecord,
  record: JmGenerationRecord,
  fallback: JmProjectContext,
): JmProjectContext {
  return {
    userId: record.origin?.actorId ?? fallback.userId,
    scope: {
      workspaceId: task.workspaceId,
      ownerNamespace: task.ownerNamespace,
      workbench: task.workbench,
      projectId: task.projectId,
    },
  }
}

type ApplyInput = {
  readonly deps: JmOperationDeps
  readonly context: JmProjectContext
  readonly task: JmTaskRecord
  readonly record: JmGenerationRecord
  readonly action: BudgetAction
}

async function applyTrustedAction(input: ApplyInput): Promise<void> {
  const { deps, context, task, record, action } = input
  const requestId = record.budgetRequestKey
  if (action.kind === 'settle') {
    await trustedSettleSegmentBudget(deps, context, task.id, requestId, action)
    return
  }
  if (action.kind === 'release') {
    await trustedReleaseSegmentBudget(deps, context, task.id, requestId, action)
    return
  }
  await trustedMarkSegmentBudgetReview(deps, context, task.id, requestId, action)
}

const RETRYABLE_REVIEWS = [
  'usage_detail_unavailable:',
  'platform_usage_',
  'measured_usage_missing:',
  'usage_reference_missing',
  'usage_reference_mismatch',
] as const

function retryablePlatformReview(intent: JmBudgetIntent, action: BudgetAction): boolean {
  if (intent.kind !== 'platform' || action.kind !== 'review') return false
  return RETRYABLE_REVIEWS.some((prefix) => action.reason.startsWith(prefix))
}

function sameIntent(left: JmBudgetIntent, right: JmBudgetIntent): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

type ReplaceBudgetIntentInput = {
  readonly deps: JmOperationDeps
  readonly context: JmProjectContext
  readonly taskId: string
  readonly attemptId: string
  readonly intent: JmBudgetIntent
  readonly replacement: JmBudgetIntent | null
}

async function replaceBudgetIntent(input: ReplaceBudgetIntentInput): Promise<boolean> {
  return input.deps.store.withTaskGenerationLock(input.taskId, input.context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) return false
    const state = stateOf(task)
    const record = recordOfAttempt(state, input.attemptId)
    if (!record || record.budgetIntent === null) return false
    if (!sameIntent(record.budgetIntent, input.intent)) return false
    await tx.saveGenerationState(
      replaceGenerationRecord(state, { ...record, budgetIntent: input.replacement }),
      input.deps.now(),
    )
    return true
  })
}

type PlatformBudgetIntent = Extract<JmBudgetIntent, { kind: 'platform' }>

type UsageRecoveryTarget = {
  readonly intent: PlatformBudgetIntent
  readonly request: JmBudgetRequestRecord
}

function usageRecoveryTargetOf(input: ResolveInput): UsageRecoveryTarget | null {
  const { task, record, intent } = input
  if (intent.kind !== 'platform' || intent.usageId !== null) return null
  if (!record.origin || originMismatch(task, record) || record.invocationId !== intent.invocationId) {
    return null
  }
  const request = task.budgetRequests.find((entry) => entry.idempotencyKey === record.budgetRequestKey)
  return request?.status === 'review_required' ? { intent, request } : null
}

function recoveredUsage(
  intent: PlatformBudgetIntent,
  usageId: string,
  providerRequestId: string | null,
): JmBudgetIntent {
  return {
    ...intent,
    usageId,
    providerRequestId: intent.providerRequestId ?? providerRequestId,
  }
}

function expectedInvocationStatus(record: JmGenerationRecord): JmGenerationRecord['status'] {
  return record.status === 'stopped' || record.status === 'superseded' ? 'succeeded' : record.status
}

// 首次缺号先保留预留，恢复时只从原调用获取候选用量号。
async function recoverUsageId(input: ResolveInput): Promise<JmBudgetIntent> {
  const target = usageRecoveryTargetOf(input)
  if (!target) return input.intent
  const invocation = await input.deps.models
    .getInvocation(
      originalCallerOf(input.record, input.context),
      target.intent.invocationId,
      input.deps.traceId,
    )
    .catch(() => null)
  if (!invocation?.usageId || !invocationMatches(input.record, invocation)) return input.intent
  if (invocation.status !== expectedInvocationStatus(input.record)) return input.intent
  if (target.request.usageId && target.request.usageId !== invocation.usageId) return input.intent
  return recoveredUsage(target.intent, invocation.usageId, invocation.providerRequestId)
}

export async function processRecordBudgetIntent(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  taskId: string
  attemptId: string
}): Promise<void> {
  const { deps, context, taskId, attemptId } = input
  const task = await deps.store.taskById(taskId, context.scope)
  if (!task) return
  const record = recordOfAttempt(stateOf(task), attemptId)
  if (!record || record.budgetIntent === null) return
  const ledgerContext = ledgerContextOf(task, record, context)
  const intent = await recoverUsageId({
    deps,
    context: ledgerContext,
    task,
    record,
    intent: record.budgetIntent,
  })
  const action = await actionForIntent({ deps, context: ledgerContext, task, record, intent })
  if (!action) return
  if (intent !== record.budgetIntent) {
    // 待核明细不能证明补号有效。保留缺号意图，下一次仍从原调用查起。
    if (action.kind === 'review') return
    const saved = await replaceBudgetIntent({
      deps,
      context: ledgerContext,
      taskId,
      attemptId,
      intent: record.budgetIntent,
      replacement: intent,
    })
    if (!saved) return
  }
  await applyTrustedAction({ deps, context: ledgerContext, task, record, action })
  if (retryablePlatformReview(intent, action)) return
  await replaceBudgetIntent({
    deps,
    context: ledgerContext,
    taskId,
    attemptId,
    intent,
    replacement: null,
  })
}

export async function refreshConfirmedCost(
  deps: JmOperationDeps,
  context: JmProjectContext,
  task: JmTaskRecord,
  record: JmGenerationRecord,
) {
  const req = task.budgetRequests.find((r) => r.idempotencyKey === record.budgetRequestKey)
  if (
    req?.status !== 'settled' ||
    !req.usageId ||
    req.feeCurrency !== 'CNY' ||
    !record.invocationId ||
    !record.origin
  )
    return
  const ledger = ledgerContextOf(task, record, context)
  const action = await actionForIntent({
    deps,
    context: ledger,
    task,
    record,
    intent: {
      kind: 'platform',
      invocationId: record.invocationId,
      usageId: req.usageId,
      providerRequestId: req.providerRequestId,
      releaseKind: 'released',
      reason: 'refund',
    },
  })
  if (action?.kind === 'settle') await applyTrustedAction({ deps, context: ledger, task, record, action })
}

import { actionFromIntent, resolvePlatformIntent, type BudgetAction } from './budget-receipt.ts'
import {
  trustedMarkSegmentBudgetReview,
  trustedReleaseSegmentBudget,
  trustedSettleSegmentBudget,
} from './budget-settle.ops.ts'
import { recordOfAttempt, stateOf } from './generation-view.ts'
import { replaceGenerationRecord, type JmBudgetIntent, type JmGenerationRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import type { JmTaskRecord } from './types.ts'

function originMismatch(task: JmTaskRecord, record: JmGenerationRecord): boolean {
  if (record.origin === null) return false
  return record.origin.ownerNamespace !== task.ownerNamespace || record.origin.projectId !== task.projectId
}

function mismatchReview(record: JmGenerationRecord): Extract<BudgetAction, { kind: 'review' }> {
  const action: Extract<BudgetAction, { kind: 'review' }> = {
    kind: 'review',
    reason: 'usage_reference_mismatch',
  }
  const executionId = record.providerRequestId ?? record.invocationId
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
    return resolvePlatformIntent({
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
    await trustedSettleSegmentBudget(deps, context, task.id, requestId, {
      executionId: action.executionId,
      usageId: action.usageId,
      measuredFeeMicros: action.measuredFeeMicros,
      ...(action.providerRequestId === undefined ? {} : { providerRequestId: action.providerRequestId }),
    })
    return
  }
  if (action.kind === 'release') {
    await trustedReleaseSegmentBudget(deps, context, task.id, requestId, {
      releaseKind: action.releaseKind,
      reason: action.reason,
    })
    return
  }
  await trustedMarkSegmentBudgetReview(deps, context, task.id, requestId, {
    reason: action.reason,
    ...(action.providerRequestId === undefined ? {} : { providerRequestId: action.providerRequestId }),
    ...(action.executionId === undefined ? {} : { executionId: action.executionId }),
    ...(action.usageId === undefined ? {} : { usageId: action.usageId }),
  })
}

const RETRYABLE_REVIEWS = [
  'usage_detail_unavailable:',
  'platform_usage_',
  'measured_usage_missing:',
  'usage_reference_missing',
] as const

function retryablePlatformReview(intent: JmBudgetIntent, action: BudgetAction): boolean {
  if (intent.kind !== 'platform' || action.kind !== 'review') return false
  return RETRYABLE_REVIEWS.some((prefix) => action.reason.startsWith(prefix))
}

function sameIntent(left: JmBudgetIntent, right: JmBudgetIntent): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

async function clearBudgetIntent(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  attemptId: string,
  intent: JmBudgetIntent,
): Promise<void> {
  await deps.store.withTaskGenerationLock(taskId, context.scope, async (tx) => {
    const task = await tx.readTask()
    if (!task) return
    const state = stateOf(task)
    const record = recordOfAttempt(state, attemptId)
    if (!record || record.budgetIntent === null) return
    if (!sameIntent(record.budgetIntent, intent)) return
    await tx.saveGenerationState(
      replaceGenerationRecord(state, { ...record, budgetIntent: null }),
      deps.now(),
    )
  })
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
  const intent = record.budgetIntent
  const ledgerContext = ledgerContextOf(task, record, context)
  const action = await actionForIntent({ deps, context: ledgerContext, task, record, intent })
  if (!action) return
  await applyTrustedAction({ deps, context: ledgerContext, task, record, action })
  if (retryablePlatformReview(intent, action)) return
  await clearBudgetIntent(deps, ledgerContext, taskId, attemptId, intent)
}

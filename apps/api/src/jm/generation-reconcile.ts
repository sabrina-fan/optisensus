import type { PlatformCaller } from '../platform-assets.client.js'
import type { ModelInvocationView } from '../mp-005-views.js'
import { JmError } from './errors.js'
import { applyInvocationResult } from './generation-apply.js'
import { errorInfo } from './generation-budget.js'
import {
  budgetCanResume,
  errorMessageOf,
  invocationMatches,
  isNotFound,
  loadOutcome,
  originalContextOf,
  taskContextOf,
  type ReconcileOutcome,
} from './generation-reconcile-context.js'
import {
  markMismatch,
  markUncertainAndReview,
  reviewBudget,
  stopUnacceptedSubmission,
} from './generation-reconcile-marks.js'
import { assertSendModel } from './budget-ops-helpers.js'
import { invocationInputOf, SUBMIT_LEASE_MS } from './generation-submit.js'
import { isGenerationActive, replaceGenerationRecord, type JmGenerationRecord } from './generation-types.js'
import { processRecordBudgetIntent } from './generation-budget-intent.js'
import { recordOfAttempt, stateOf } from './generation-view.js'
import { callerOf, type JmOperationDeps, type JmProjectContext } from './ops-shared.js'
import type { JmTaskRecord } from './types.js'

export type { ReconcileOutcome } from './generation-reconcile-context.js'
export { originalCallerOf, originalContextOf } from './generation-reconcile-context.js'

type ReconcileInput = {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  attemptId: string
  context: JmProjectContext
  original: JmProjectContext
  caller: PlatformCaller
}

async function applyInvocationOrMismatch(input: {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  attemptId: string
  original: JmProjectContext
  invocation: ModelInvocationView
}): Promise<void> {
  const { deps, task, record, attemptId, original, invocation } = input
  if (!invocationMatches(record, invocation)) {
    await markMismatch({
      deps,
      task,
      record,
      context: original,
      providerRequestId: invocation.providerRequestId,
    })
    return
  }
  await applyInvocationResult({
    deps,
    context: original,
    taskId: task.id,
    attemptId,
    invocation,
  })
}

function alreadyUnderReview(task: JmTaskRecord, record: JmGenerationRecord): boolean {
  if (record.status !== 'uncertain' || record.budgetIntent !== null || record.errorCode === null) return false
  const request = task.budgetRequests.find((entry) => entry.idempotencyKey === record.budgetRequestKey)
  return (
    request?.status === 'review_required' &&
    request.reviewReason === `uncertain_${record.errorCode}`.slice(0, 256)
  )
}

async function handleUncertainLookupFailure(input: {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  context: JmProjectContext
  error: unknown
}): Promise<void> {
  const { deps, task, record, context, error } = input
  if (alreadyUnderReview(task, record)) return
  if (!isNotFound(error)) {
    await markUncertainAndReview({
      deps,
      task,
      record,
      context,
      code: errorInfo(error).code,
      message: errorMessageOf(error),
      keepExisting: true,
    })
    return
  }
  const code = record.errorCode === null ? 'MODEL_INVOCATION_NOT_FOUND' : record.errorCode
  await reviewBudget({
    deps,
    context,
    taskId: task.id,
    record,
    code,
    providerRequestId: record.providerRequestId,
  })
}

async function reconcileUncertain(input: ReconcileInput): Promise<ReconcileOutcome> {
  const { deps, task, record, attemptId, context, original, caller } = input
  try {
    const invocation = await deps.models.lookupInvocation(caller, record.modelIdempotencyKey, deps.traceId)
    await applyInvocationOrMismatch({ deps, task, record, attemptId, original, invocation })
  } catch (error) {
    await handleUncertainLookupFailure({ deps, task, record, context: original, error })
  }
  return loadOutcome(deps, context, task.id, attemptId)
}

type SubmittingLookup = 'applied' | 'not_found' | 'failed'

async function lookupSubmitting(input: ReconcileInput): Promise<SubmittingLookup> {
  const { deps, task, record, attemptId, original, caller } = input
  try {
    const invocation = await deps.models.lookupInvocation(caller, record.modelIdempotencyKey, deps.traceId)
    await applyInvocationOrMismatch({ deps, task, record, attemptId, original, invocation })
    return 'applied'
  } catch (error) {
    if (isNotFound(error)) return 'not_found'
    await markUncertainAndReview({
      deps,
      task,
      record,
      context: original,
      code: errorInfo(error).code,
      message: errorMessageOf(error),
    })
    return 'failed'
  }
}

async function resubmitSubmitting(input: ReconcileInput): Promise<void> {
  const { deps, task, record, attemptId, original, caller } = input
  try {
    await assertSendModel(deps, original, task, record)
    const submitted = await deps.models.submitInvocation(caller, invocationInputOf(record), deps.traceId)
    await applyInvocationOrMismatch({
      deps,
      task,
      record,
      attemptId,
      original,
      invocation: submitted.invocation,
    })
  } catch (error) {
    await markUncertainAndReview({
      deps,
      task,
      record,
      context: original,
      code: errorInfo(error).code,
      message: errorMessageOf(error),
    })
  }
}

// 后台扫描和手动刷新共用任务锁。只在认领时持锁，网关请求在事务外执行。
async function claimSubmission(input: ReconcileInput): Promise<number | null> {
  const { deps, task, attemptId, context } = input
  if ((input.record.submitLeaseUntil ?? 0) > deps.now().getTime()) return null
  return deps.store.withTaskGenerationLock(task.id, context.scope, async (tx) => {
    const current = await tx.readTask()
    if (!current) return null
    const state = stateOf(current)
    const record = recordOfAttempt(state, attemptId)
    const now = deps.now()
    if (
      !record ||
      record.status !== 'submitting' ||
      record.invocationId !== null ||
      (record.submitLeaseUntil ?? 0) > now.getTime()
    )
      return null
    const claimed = { ...record, submitLeaseUntil: now.getTime() + SUBMIT_LEASE_MS }
    await tx.saveGenerationState(replaceGenerationRecord(state, claimed), now)
    return claimed.submitLeaseUntil
  })
}

function ownsSubmission(record: JmGenerationRecord, deadline: number, now: Date): boolean {
  return record.status === 'submitting' && record.submitLeaseUntil === deadline && deadline > now.getTime()
}

async function reconcileSubmitting(input: ReconcileInput): Promise<ReconcileOutcome> {
  const { deps, task, record, attemptId, context, original } = input
  const claimed = await claimSubmission(input)
  if (!claimed) return loadOutcome(deps, context, task.id, attemptId)
  const outcome = await lookupSubmitting(input)
  if (outcome === 'failed') return loadOutcome(deps, context, task.id, attemptId)
  if (outcome === 'not_found') {
    const fresh = await loadOutcome(deps, context, task.id, attemptId)
    if (!ownsSubmission(fresh.record, claimed, deps.now())) return fresh
    if (fresh.state.stoppedAt !== null || fresh.record.stopRequested) {
      await stopUnacceptedSubmission({ deps, task, record, context: original })
    } else if (!budgetCanResume(fresh.task, fresh.record)) {
      await markUncertainAndReview({
        deps,
        task,
        record,
        context: original,
        code: 'JM_BUDGET_STATE_INVALID',
        message: '原预留状态不可继续提交，已转入待核对',
      })
    } else {
      await resubmitSubmitting({ ...input, task: fresh.task, record: fresh.record })
    }
  }
  return loadOutcome(deps, context, task.id, attemptId)
}

async function reconcileWithoutInvocationId(input: ReconcileInput): Promise<ReconcileOutcome> {
  const { deps, task, record, attemptId, context, original } = input
  if (record.status === 'uncertain') return reconcileUncertain(input)
  if (record.status !== 'submitting') {
    await markUncertainAndReview({
      deps,
      task,
      record,
      context: original,
      code: 'MODEL_INVOCATION_UNKNOWN',
      message: '生成任务缺少供应商调用号，已转入待核对',
      keepExisting: true,
    })
    return loadOutcome(deps, context, task.id, attemptId)
  }
  return reconcileSubmitting(input)
}

function samePendingInvocation(record: JmGenerationRecord, invocation: ModelInvocationView): boolean {
  if (invocation.status !== 'pending' && invocation.status !== 'running') return false
  if (record.status !== invocation.status) return false
  if (record.errorCode !== null) return false
  if (record.invocationId !== invocation.invocationId) return false
  const provider = invocation.providerRequestId ?? record.providerRequestId
  return record.providerRequestId === provider
}

async function applyFetchedInvocation(input: {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  attemptId: string
  original: JmProjectContext
  invocation: ModelInvocationView
}): Promise<void> {
  const { deps, task, record, attemptId, original, invocation } = input
  if (!invocationMatches(record, invocation)) {
    await markMismatch({
      deps,
      task,
      record,
      context: original,
      providerRequestId: invocation.providerRequestId,
    })
    return
  }
  if (samePendingInvocation(record, invocation)) return
  await applyInvocationResult({
    deps,
    context: original,
    taskId: task.id,
    attemptId,
    invocation,
  })
}

async function markGetFailure(input: {
  deps: JmOperationDeps
  task: JmTaskRecord
  record: JmGenerationRecord
  context: JmProjectContext
  error: unknown
}): Promise<void> {
  if (alreadyUnderReview(input.task, input.record)) return
  const code = isNotFound(input.error) ? 'MODEL_INVOCATION_NOT_FOUND' : errorInfo(input.error).code
  await markUncertainAndReview({
    deps: input.deps,
    task: input.task,
    record: input.record,
    context: input.context,
    code,
    message: errorMessageOf(input.error),
    keepExisting: true,
  })
}

async function reconcileWithInvocationId(
  input: ReconcileInput & { invocationId: string },
): Promise<ReconcileOutcome> {
  const { deps, task, record, attemptId, context, original, caller, invocationId } = input
  try {
    const invocation = await deps.models.getInvocation(caller, invocationId, deps.traceId)
    await applyFetchedInvocation({ deps, task, record, attemptId, original, invocation })
  } catch (error) {
    await markGetFailure({ deps, task, record, context: original, error })
  }
  return loadOutcome(deps, context, task.id, attemptId)
}

export async function reconcileGenerationRecord(input: {
  deps: JmOperationDeps
  task: JmTaskRecord
  attemptId: string
  context: JmProjectContext
}): Promise<ReconcileOutcome> {
  const { deps, task, attemptId, context } = input
  const state = stateOf(task)
  const record = recordOfAttempt(state, attemptId)
  if (!record) throw new JmError('JM_GENERATION_NOT_FOUND', '未找到对应的生成记录')
  if (!isGenerationActive(record.status)) {
    if (record.budgetIntent !== null) {
      await processRecordBudgetIntent({ deps, context, taskId: task.id, attemptId })
      return loadOutcome(deps, context, task.id, attemptId)
    }
    return { task, state, record }
  }
  const original = originalContextOf(task, record, context)
  const caller = callerOf(original)
  if (record.invocationId === null) {
    return reconcileWithoutInvocationId({
      deps,
      task,
      record,
      attemptId,
      context,
      original,
      caller,
    })
  }
  return reconcileWithInvocationId({
    deps,
    task,
    record,
    attemptId,
    context,
    original,
    caller,
    invocationId: record.invocationId,
  })
}

export async function recoverTaskGenerations(deps: JmOperationDeps, task: JmTaskRecord): Promise<void> {
  const scopeContext = taskContextOf(task)
  const attemptIds = stateOf(task)
    .records.filter((record) => isGenerationActive(record.status) || record.budgetIntent !== null)
    .map((record) => record.attemptId)
  for (const attemptId of attemptIds) {
    const fresh = await deps.store.taskById(task.id, scopeContext.scope)
    if (!fresh) return
    const record = recordOfAttempt(stateOf(fresh), attemptId)
    if (!record) continue
    if (isGenerationActive(record.status)) {
      await reconcileGenerationRecord({
        deps,
        task: fresh,
        attemptId,
        context: scopeContext,
      })
    } else if (record.budgetIntent !== null) {
      await processRecordBudgetIntent({ deps, context: scopeContext, taskId: fresh.id, attemptId })
    }
  }
}

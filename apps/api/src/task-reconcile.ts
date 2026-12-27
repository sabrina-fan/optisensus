import { taskRequestOf } from './task-policy.js'
import type { OutboxRecord, TaskRecord } from './task-records.js'
import { isTerminalTaskStatus } from './task-records.js'
import { isAuthorizationInvalid, markAuthorizationBlocked } from './task-authorization.js'
import { dispatchTask } from './task-dispatch.js'
import { cancelIfRequested, cancelLocal, syncExecution } from './task-execution.js'
import { lookupAndResume } from './task-lookup.js'
import { lookupRetryPending } from './task-lookup-retry.js'
import { cancelStateSettled, isRecord, requireTask, type TaskRuntime } from './task-service-shared.js'
import type { TaskStore } from './task-store.js'
import { settleTaskUsage } from './task-usage.js'
import { isTerminalConflictFrozen } from './task-terminal-guard.js'

function approvalHold(task: TaskRecord): boolean {
  return (
    task.status === 'awaiting_approval' ||
    task.approvalStatus === 'pending' ||
    task.approvalStatus === 'rejected'
  )
}

function shouldSkipReconcile(task: TaskRecord): boolean {
  return isTerminalTaskStatus(task.status) || approvalHold(task)
}

async function findSubmitOutbox(store: TaskStore, taskId: string): Promise<OutboxRecord | null> {
  const entries = await store.listOutbox(taskId)
  return entries.find((entry) => entry.operation === 'submit') ?? null
}

function isCoolingDown(outbox: OutboxRecord | null, now: Date): boolean {
  if (outbox === null || outbox.status !== 'pending' || outbox.nextAttemptAt === null) return false
  return outbox.nextAttemptAt.getTime() > now.getTime()
}

function needsLookup(task: TaskRecord): boolean {
  return task.submissionUnknown || (task.localAttempts > 0 && task.status === 'dispatching')
}

function hasActiveLease(task: TaskRecord): boolean {
  return (
    task.leaseOwner !== null && task.leaseExpiresAt !== null && task.leaseExpiresAt.getTime() > Date.now()
  )
}

async function waitForLeaseRelease(
  runtime: TaskRuntime,
  task: TaskRecord,
  timeoutMs = 5_000,
): Promise<TaskRecord | null> {
  const deadline = Date.now() + timeoutMs
  let current = task
  while (hasActiveLease(current)) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return null
    await new Promise((resolve) => setTimeout(resolve, Math.min(25, Math.max(1, remaining))))
    const fresh = await runtime.store.findTask(runtime.scope, task.id)
    if (fresh === null) return null
    current = fresh
  }
  return current
}

async function continueExistingExecution(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  let current = task
  if (current.cancelRequested && !cancelStateSettled(current)) {
    current = await cancelIfRequested(runtime, current, now)
  }
  if (lookupRetryPending(current, now)) return
  await syncExecution(runtime, current, now)
}

async function loadReconcilableTask(runtime: TaskRuntime, taskId: string): Promise<TaskRecord | null> {
  const task = await requireTask(runtime.store, runtime.scope, taskId)
  if (runtime.lease !== undefined || isTerminalTaskStatus(task.status) || !hasActiveLease(task)) {
    return task
  }
  return waitForLeaseRelease(runtime, task)
}

function needsLeaseWaitAfterDispatch(fresh: TaskRecord | null): fresh is TaskRecord {
  return (
    fresh !== null &&
    !isTerminalTaskStatus(fresh.status) &&
    fresh.executionId === null &&
    hasActiveLease(fresh)
  )
}

async function dispatchAndWait(
  runtime: TaskRuntime,
  task: TaskRecord,
  request: ReturnType<typeof taskRequestOf>,
  now: Date,
): Promise<void> {
  await dispatchTask(runtime, task, request, now)
  if (runtime.lease !== undefined) return
  const fresh = await runtime.store.findTask(runtime.scope, task.id)
  if (needsLeaseWaitAfterDispatch(fresh)) await waitForLeaseRelease(runtime, fresh)
}

type ReconcileOptions = { readonly forceDeferredLookup?: boolean }

function hasDeferredLookup(task: TaskRecord): boolean {
  return isRecord(task.errorJson) && isRecord(task.errorJson.deferredLookup)
}

async function reconcileWithoutExecution(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
  options: ReconcileOptions,
): Promise<void> {
  const submitOutbox = await findSubmitOutbox(runtime.store, task.id)
  if (isCoolingDown(submitOutbox, now)) return
  if (needsLookup(task)) {
    const forceDeferred = options.forceDeferredLookup === true && hasDeferredLookup(task)
    if (lookupRetryPending(task, now) && !forceDeferred) return
    const result = await lookupAndResume(runtime, task, now, submitOutbox)
    if (result === 'resubmit') await reconcileInternal(runtime, task.id, options)
    return
  }
  const request = taskRequestOf(task.requestJson)
  if (task.cancelRequested) {
    await cancelLocal(runtime, task, now, 'before_dispatch')
    return
  }
  if (isAuthorizationInvalid(task, now)) {
    await markAuthorizationBlocked(runtime, task, now)
    return
  }
  await dispatchAndWait(runtime, task, request, now)
}

export async function reconcileInternal(
  runtime: TaskRuntime,
  taskId: string,
  options: ReconcileOptions = {},
): Promise<void> {
  const task = await loadReconcilableTask(runtime, taskId)
  if (task === null) return
  const now = new Date()
  if (isTerminalConflictFrozen(task)) return
  if (task.status === 'succeeded') {
    await settleTaskUsage(runtime, task, now)
    return
  }
  if (shouldSkipReconcile(task)) return
  if (task.executionId !== null) {
    await continueExistingExecution(runtime, task, now)
    return
  }
  await reconcileWithoutExecution(runtime, task, now, options)
}

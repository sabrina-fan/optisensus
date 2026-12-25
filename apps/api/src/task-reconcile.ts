import { taskRequestOf } from './task-policy.js'
import type { OutboxRecord, TaskRecord } from './task-records.js'
import { isTerminalTaskStatus } from './task-records.js'
import { isAuthorizationInvalid, markAuthorizationBlocked } from './task-authorization.js'
import { dispatchTask } from './task-dispatch.js'
import { cancelIfRequested, cancelLocal, syncExecution } from './task-execution.js'
import { lookupAndResume } from './task-lookup.js'
import { lookupRetryPending } from './task-lookup-retry.js'
import { cancelStateSettled, requireTask, type TaskRuntime } from './task-service-shared.js'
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

async function continueExistingExecution(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  let current = task
  if (current.cancelRequested && !cancelStateSettled(current)) {
    current = await cancelIfRequested(runtime, current, now)
  }
  if (lookupRetryPending(current, now)) return
  await syncExecution(runtime, current, now)
}

export async function reconcileInternal(runtime: TaskRuntime, taskId: string): Promise<void> {
  const task = await requireTask(runtime.store, runtime.scope, taskId)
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
  const submitOutbox = await findSubmitOutbox(runtime.store, task.id)
  if (isCoolingDown(submitOutbox, now)) return
  if (needsLookup(task)) {
    const result = await lookupAndResume(runtime, task, now)
    if (result === 'resubmit') await reconcileInternal(runtime, task.id)
    return
  }
  const request = taskRequestOf(task.requestJson)
  if (task.cancelRequested) {
    await cancelLocal(runtime.store, runtime.scope, task, now, 'before_dispatch')
    return
  }
  if (isAuthorizationInvalid(task, now)) {
    await markAuthorizationBlocked(runtime, task, now)
    return
  }
  await dispatchTask(runtime, task, request, now)
}

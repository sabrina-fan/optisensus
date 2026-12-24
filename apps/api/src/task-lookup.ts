import { retryDelayMs, taskRequestOf } from './task-policy.js'
import type { TaskRecord } from './task-records.js'
import { cancelIfRequested, syncExecution } from './task-execution.js'
import {
  cancelStateSettled,
  markOutboxDone,
  updateOutbox,
  type ExecutionValue,
  type TaskRuntime,
} from './task-service-shared.js'
import { releaseBudgetInTx } from './task-usage.js'

async function adoptFoundExecution(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  now: Date,
): Promise<TaskRecord> {
  return runtime.store.transaction(async (tx) => {
    const updated = await tx.updateTask(
      task.id,
      {
        executionId: execution.executionId,
        executionStatus: execution.status,
        usageId: execution.usageId,
        status: execution.status === 'running' ? 'running' : 'accepted',
        progress: Math.max(task.progress, Math.min(100, Math.floor(execution.progress))),
        submissionUnknown: false,
        errorJson: null,
      },
      now,
    )
    await markOutboxDone(tx, task.id, 'submit', null, now)
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.lookup_found',
      {
        executionId: execution.executionId,
        status: execution.status,
        idempotencyKey: task.intentKey,
      },
      now,
    )
    return updated
  })
}

async function resumeFoundExecution(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  now: Date,
): Promise<void> {
  let current = await adoptFoundExecution(runtime, task, execution, now)
  if (current.cancelRequested && current.executionId !== null && !cancelStateSettled(current)) {
    current = await cancelIfRequested(runtime, current, now)
  }
  await syncExecution(runtime, current, now)
}

async function cancelAfterNotAccepted(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    await tx.updateTask(
      task.id,
      {
        cancelRequested: true,
        cancelState: 'completed',
        status: 'cancelled',
        submissionUnknown: false,
        errorJson: null,
        terminalAt: now,
      },
      now,
    )
    await markOutboxDone(tx, task.id, 'submit', 'CANCELLED_AUTHORITATIVE_NOT_ACCEPTED', now)
    await markOutboxDone(tx, task.id, 'cancel', null, now)
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.lookup_not_accepted',
      { autoResubmit: false, cancelRequested: true },
      now,
    )
    await tx.insertEvent(runtime.scope, task.id, 'task.cancelled', { reason: 'platform_not_accepted' }, now)
    await releaseBudgetInTx(tx, runtime.scope, task.id, 'cancelled_before_dispatch', now)
  })
}

async function prepareNotAcceptedResubmit(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.lookup_not_accepted',
      { autoResubmit: true, idempotencyKey: task.intentKey },
      now,
    )
    await tx.updateTask(task.id, { status: 'ready', submissionUnknown: false }, now)
  })
}

async function markLookupNotFound(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    await tx.updateTask(
      task.id,
      {
        status: 'awaiting_verification',
        submissionUnknown: true,
        errorJson: { code: 'LOOKUP_NOT_FOUND', retryable: false },
      },
      now,
    )
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'blocked', nextAttemptAt: null, lastErrorCode: 'LOOKUP_NOT_FOUND' },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.review_required',
      { reason: 'lookup_404', idempotencyKey: task.intentKey, autoResubmit: false },
      now,
    )
  })
}

async function scheduleLookupRetry(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  const request = taskRequestOf(task.requestJson)
  const delay = retryDelayMs(request.retryPolicy, Math.max(1, task.localAttempts))
  const nextAt = new Date(now.getTime() + delay)
  await runtime.store.transaction(async (tx) => {
    await tx.updateTask(
      task.id,
      {
        status: 'awaiting_verification',
        submissionUnknown: true,
        errorJson: { code: 'LOOKUP_UNAVAILABLE', retryable: true },
      },
      now,
    )
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'pending', nextAttemptAt: nextAt, lastErrorCode: 'LOOKUP_UNAVAILABLE' },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.review_required',
      {
        reason: 'timeout-or-unavailable',
        idempotencyKey: task.intentKey,
        autoResubmit: false,
        nextAttemptAt: nextAt.toISOString(),
      },
      now,
    )
  })
}

export type LookupResumeResult = 'done' | 'resubmit'

export async function lookupAndResume(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<LookupResumeResult> {
  const lookup = await runtime.gateway.lookup(task)
  if (lookup.kind === 'found') {
    await resumeFoundExecution(runtime, task, lookup.execution, now)
    return 'done'
  }
  if (lookup.kind === 'authoritative-not-accepted') {
    if (task.cancelRequested) {
      await cancelAfterNotAccepted(runtime, task, now)
      return 'done'
    }
    await prepareNotAcceptedResubmit(runtime, task, now)
    return 'resubmit'
  }
  if (lookup.kind === 'not-found') {
    await markLookupNotFound(runtime, task, now)
    return 'done'
  }
  await scheduleLookupRetry(runtime, task, now)
  return 'done'
}

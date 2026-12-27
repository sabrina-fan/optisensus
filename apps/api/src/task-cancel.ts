import { isTerminalTaskStatus } from './task-records.js'
import type { TaskRecord } from './task-records.js'
import { cancelIfRequested, syncExecution } from './task-execution.js'
import { reconcileInternal } from './task-reconcile.js'
import { cancelStateSettled, ensureOutbox, updateOutbox, type TaskRuntime } from './task-service-shared.js'
import { releaseBudgetInTx } from './task-usage.js'
import { isTerminalConflictFrozen } from './task-terminal-guard.js'

async function recordCancelIgnored(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
  reason = 'terminal',
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(task.id, task.version, {}, now, runtime.lease)
    if (claimed === null) return
    await tx.insertEvent(runtime.scope, task.id, 'task.cancel_ignored', { reason, status: task.status }, now)
  })
}

async function cancelBeforeDispatch(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        cancelRequested: true,
        cancelState: 'completed',
        status: 'cancelled',
        errorJson: { code: 'CANCELLED_BEFORE_DISPATCH', retryable: false },
        terminalAt: now,
      },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      task.id,
      'submit',
      {
        status: 'done',
        lastErrorCode: 'CANCELLED_BEFORE_DISPATCH',
        nextAttemptAt: null,
        completedAt: now,
      },
      now,
    )
    await tx.insertEvent(runtime.scope, task.id, 'task.cancel_requested', { stage: 'before_dispatch' }, now)
    await tx.insertEvent(runtime.scope, task.id, 'task.cancelled', { reason: 'before_dispatch' }, now)
    await releaseBudgetInTx(tx, runtime.scope, task.id, 'cancelled_before_dispatch', now)
  })
}

async function markCancelRequested(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<TaskRecord | null> {
  const reopening = task.cancelState === null || task.cancelState === 'blocked'
  return runtime.store.transaction(async (tx) => {
    const updated = await tx.claimTask(
      task.id,
      task.version,
      { cancelRequested: true, cancelState: reopening ? 'requested' : (task.cancelState ?? 'requested') },
      now,
      runtime.lease,
    )
    if (updated === null) return null
    const cancelOutbox = await ensureOutbox({
      tx,
      scope: runtime.scope,
      taskId: task.id,
      operation: 'cancel',
      maxAttempts: 2,
      now,
    })
    if (
      task.cancelState === 'blocked' &&
      cancelOutbox.status !== 'sending' &&
      (cancelOutbox.status === 'blocked' || cancelOutbox.attempts >= cancelOutbox.maxAttempts)
    ) {
      await tx.updateOutbox(
        cancelOutbox.id,
        {
          status: 'pending',
          attempts: 0,
          lastErrorCode: null,
          nextAttemptAt: null,
          completedAt: null,
        },
        now,
        {
          status: cancelOutbox.status,
          attempts: cancelOutbox.attempts,
          updatedAt: cancelOutbox.updatedAt,
        },
      )
    }
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.cancel_requested',
      {
        stage: task.executionId === null ? 'dispatch_unknown' : 'execution_known',
        executionId: task.executionId,
      },
      now,
    )
    return updated
  })
}

function isBeforeDispatch(task: TaskRecord): boolean {
  return task.executionId === null && !task.submissionUnknown && task.localAttempts === 0
}

async function continueRequestedCancel(
  runtime: TaskRuntime,
  requested: TaskRecord,
  now: Date,
): Promise<void> {
  let current = requested
  if (!cancelStateSettled(current)) {
    current = await cancelIfRequested(runtime, current, now)
  }
  await syncExecution(runtime, current, now)
}

export async function performCancel(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  if (isTerminalConflictFrozen(task)) {
    await recordCancelIgnored(runtime, task, now, 'terminal_conflict')
    return
  }
  if (isTerminalTaskStatus(task.status)) {
    await recordCancelIgnored(runtime, task, now)
    return
  }
  if (isBeforeDispatch(task)) {
    await cancelBeforeDispatch(runtime, task, now)
    return
  }
  const requested = await markCancelRequested(runtime, task, now)
  if (requested === null) return
  if (requested.executionId !== null) {
    await continueRequestedCancel(runtime, requested, now)
    return
  }
  await reconcileInternal(runtime, requested.id, { forceDeferredLookup: true })
}

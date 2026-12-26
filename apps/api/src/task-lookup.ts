import { isAuthorizationInvalid, markAuthorizationBlocked } from './task-authorization.js'
import type { TaskRecord } from './task-records.js'
import { cancelIfRequested, syncExecution } from './task-execution.js'
import { recordLookupFailure } from './task-lookup-retry.js'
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
    const updated = await tx.claimTask(
      task.id,
      task.version,
      {
        executionId: execution.executionId,
        executionStatus: execution.status,
        usageId: execution.usageId,
        status: execution.status === 'running' ? 'running' : 'accepted',
        progress: Math.max(task.progress, Math.min(100, Math.floor(execution.progress))),
        submissionUnknown: false,
        executionReboundAt: now,
        errorJson: null,
      },
      now,
      runtime.lease,
    )
    if (updated === null) return (await tx.findTask(runtime.scope, task.id)) ?? task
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
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        cancelRequested: true,
        cancelState: 'completed',
        status: 'cancelled',
        submissionUnknown: false,
        errorJson: null,
        terminalAt: now,
      },
      now,
      runtime.lease,
    )
    if (claimed === null) return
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

async function prepareNotAcceptedResubmit(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<boolean> {
  let claimed = false
  await runtime.store.transaction(async (tx) => {
    const updated = await tx.claimTask(
      task.id,
      task.version,
      { status: 'ready', submissionUnknown: false, errorJson: null },
      now,
      runtime.lease,
    )
    if (updated === null) return
    claimed = true
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'pending', nextAttemptAt: null, lastErrorCode: null },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.lookup_not_accepted',
      { autoResubmit: true, idempotencyKey: task.intentKey },
      now,
    )
  })
  return claimed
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
    if (isAuthorizationInvalid(task, now)) {
      await markAuthorizationBlocked(runtime, task, now)
      return 'done'
    }
    const claimed = await prepareNotAcceptedResubmit(runtime, task, now)
    return claimed ? 'resubmit' : 'done'
  }
  const notFound = lookup.kind === 'not-found'
  await recordLookupFailure({
    runtime,
    task,
    now,
    code: notFound ? 'LOOKUP_NOT_FOUND' : 'LOOKUP_UNAVAILABLE',
    reason: notFound ? 'lookup_404' : 'timeout-or-unavailable',
    via: 'key',
  })
  return 'done'
}

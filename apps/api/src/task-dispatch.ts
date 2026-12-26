import type { SubmitOutcome } from './mp-003-client.js'
import { retryDelayMs, type TaskRequest } from './task-policy.js'
import { syncExecution } from './task-execution.js'
import { isTerminalTaskStatus, type TaskRecord, type TaskScope } from './task-records.js'
import { markOutboxDone, requireTask, updateOutbox, type TaskRuntime } from './task-service-shared.js'
import type { TaskTx } from './task-store.js'
import { releaseBudgetInTx } from './task-usage.js'

type AcceptedOutcome = Extract<SubmitOutcome, { kind: 'accepted' }>
type ConflictOutcome = Extract<SubmitOutcome, { kind: 'conflict' }>
type RejectedOutcome = Extract<SubmitOutcome, { kind: 'rejected' }>
type AmbiguousOutcome = Extract<SubmitOutcome, { kind: 'ambiguous' }>

function sendingOutboxData(attemptNumber: number): Record<string, unknown> {
  return { status: 'sending', attempts: attemptNumber, nextAttemptAt: null, lastErrorCode: null }
}

async function markOutboxSending(
  tx: TaskTx,
  input: {
    readonly scope: TaskScope
    readonly taskId: string
    readonly maxAttempts: number
    readonly attemptNumber: number
    readonly now: Date
  },
): Promise<void> {
  const outbox = await tx.findOutbox(input.taskId, 'submit')
  if (outbox === null) {
    const created = await tx.createOutbox({
      taskId: input.taskId,
      scope: input.scope,
      operation: 'submit',
      maxAttempts: input.maxAttempts,
      now: input.now,
    })
    await tx.updateOutbox(created.id, sendingOutboxData(input.attemptNumber), input.now)
    return
  }
  await tx.updateOutbox(outbox.id, sendingOutboxData(input.attemptNumber), input.now)
}

async function beginDispatch(
  runtime: TaskRuntime,
  task: TaskRecord,
  request: TaskRequest,
  attemptNumber: number,
  now: Date,
): Promise<TaskRecord | null> {
  return runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      { status: 'dispatching', submissionUnknown: true, localAttempts: attemptNumber, errorJson: null },
      now,
      runtime.lease,
    )
    if (claimed === null) return null
    await markOutboxSending(tx, {
      scope: runtime.scope,
      taskId: task.id,
      maxAttempts: request.retryPolicy.maxAttempts,
      attemptNumber,
      now,
    })
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.dispatch_started',
      { attempt: attemptNumber, idempotencyKey: task.intentKey },
      now,
    )
    return claimed
  })
}

type AcceptedWrite = {
  readonly expectedVersion: number
  readonly outcome: AcceptedOutcome
  readonly attemptNumber: number
  readonly settledAt: Date
}

async function claimSubmitAccepted(
  runtime: TaskRuntime,
  task: TaskRecord,
  write: AcceptedWrite,
): Promise<TaskRecord | null> {
  return runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      write.expectedVersion,
      {
        executionId: write.outcome.executionId,
        executionStatus: 'queued',
        status: 'accepted',
        submissionUnknown: false,
        executionReboundAt: write.settledAt,
        errorJson: null,
      },
      write.settledAt,
      runtime.lease,
    )
    if (claimed === null) return null
    await markOutboxDone(tx, task.id, 'submit', null, write.settledAt)
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.submitted',
      {
        executionId: write.outcome.executionId,
        attempt: write.attemptNumber,
        idempotencyKey: task.intentKey,
      },
      write.settledAt,
    )
    return claimed
  })
}

function canRetryWebAccepted(fresh: TaskRecord | null, task: TaskRecord): fresh is TaskRecord {
  return (
    fresh !== null &&
    fresh.intentKey === task.intentKey &&
    fresh.executionId === null &&
    !isTerminalTaskStatus(fresh.status) &&
    (fresh.status === 'dispatching' || fresh.status === 'ready')
  )
}

async function recordSubmitAccepted(
  runtime: TaskRuntime,
  task: TaskRecord,
  outcome: AcceptedOutcome,
  attemptNumber: number,
  settledAt: Date,
): Promise<void> {
  const write = { expectedVersion: task.version, outcome, attemptNumber, settledAt }
  let claimed = await claimSubmitAccepted(runtime, task, write)
  if (claimed === null && runtime.lease === undefined) {
    const fresh = await runtime.store.findTask(runtime.scope, task.id)
    if (canRetryWebAccepted(fresh, task)) {
      claimed = await claimSubmitAccepted(runtime, task, { ...write, expectedVersion: fresh.version })
    }
  }
  if (claimed === null) return
  const accepted = await requireTask(runtime.store, runtime.scope, task.id)
  if (accepted.executionId !== null) await syncExecution(runtime, accepted, settledAt)
}

async function recordSubmitConflict(
  runtime: TaskRuntime,
  task: TaskRecord,
  outcome: ConflictOutcome,
  settledAt: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        status: 'awaiting_verification',
        submissionUnknown: false,
        errorJson: { code: outcome.code, retryable: false },
      },
      settledAt,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'blocked', nextAttemptAt: null, lastErrorCode: outcome.code },
      settledAt,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.review_required',
      { reason: 'platform_conflict', code: outcome.code },
      settledAt,
    )
  })
}

async function recordSubmitRejected(
  runtime: TaskRuntime,
  task: TaskRecord,
  outcome: RejectedOutcome,
  settledAt: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        status: 'failed',
        submissionUnknown: false,
        errorJson: { code: outcome.code, retryable: outcome.retryable },
        terminalAt: settledAt,
      },
      settledAt,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'blocked', nextAttemptAt: null, lastErrorCode: outcome.code },
      settledAt,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.failed',
      { code: outcome.code, status: outcome.status, retryable: outcome.retryable },
      settledAt,
    )
    await releaseBudgetInTx(tx, runtime.scope, task.id, 'submit_rejected', settledAt)
  })
}

async function recordRateLimitRetry(
  runtime: TaskRuntime,
  task: TaskRecord,
  input: { readonly attemptNumber: number; readonly nextAt: Date; readonly maxAttempts: number },
  now: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        status: 'rate_limited',
        submissionUnknown: false,
        errorJson: { code: 'RATE_LIMITED', retryable: true },
      },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'pending', nextAttemptAt: input.nextAt, lastErrorCode: 'RATE_LIMITED' },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.retry_scheduled',
      {
        code: 'RATE_LIMITED',
        attempt: input.attemptNumber,
        nextAttemptAt: input.nextAt.toISOString(),
        maxAttempts: input.maxAttempts,
      },
      now,
    )
  })
}

async function recordRateLimitExhausted(
  runtime: TaskRuntime,
  task: TaskRecord,
  request: TaskRequest,
  attemptNumber: number,
  now: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        status: 'rate_limited',
        submissionUnknown: false,
        errorJson: { code: 'RATE_LIMITED', retryable: true },
      },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'blocked', nextAttemptAt: null, lastErrorCode: 'RATE_LIMITED' },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.retry_exhausted',
      {
        code: 'RATE_LIMITED',
        attempts: attemptNumber,
        maxAttempts: request.retryPolicy.maxAttempts,
      },
      now,
    )
  })
}

async function applyRateLimited(
  runtime: TaskRuntime,
  task: TaskRecord,
  request: TaskRequest,
  attemptNumber: number,
  now: Date,
): Promise<void> {
  const retryAllowed =
    request.retryPolicy.retryOn.includes('RATE_LIMITED') && attemptNumber < request.retryPolicy.maxAttempts
  if (!retryAllowed) {
    await recordRateLimitExhausted(runtime, task, request, attemptNumber, now)
    return
  }
  const nextAt = new Date(now.getTime() + retryDelayMs(request.retryPolicy, attemptNumber))
  await recordRateLimitRetry(
    runtime,
    task,
    { attemptNumber, nextAt, maxAttempts: request.retryPolicy.maxAttempts },
    now,
  )
}

async function recordReceiptLost(
  runtime: TaskRuntime,
  task: TaskRecord,
  input: {
    readonly request: TaskRequest
    readonly outcome: AmbiguousOutcome
    readonly attemptNumber: number
    readonly settledAt: Date
  },
): Promise<void> {
  const { request, outcome, attemptNumber, settledAt } = input
  const delay = retryDelayMs(request.retryPolicy, attemptNumber)
  const nextAt = new Date(settledAt.getTime() + delay)
  const reasonCode = outcome.reason === 'timeout' ? 'SUBMIT_TIMEOUT' : 'SUBMIT_UNAVAILABLE'
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        status: 'dispatching',
        submissionUnknown: true,
        errorJson: { code: reasonCode, retryable: true },
      },
      settledAt,
      runtime.lease,
    )
    if (claimed === null) return
    await updateOutbox(
      tx,
      task.id,
      'submit',
      { status: 'pending', nextAttemptAt: nextAt, lastErrorCode: reasonCode },
      settledAt,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.receipt_lost',
      {
        reason: outcome.reason,
        attempt: attemptNumber,
        idempotencyKey: task.intentKey,
        nextAttemptAt: nextAt.toISOString(),
      },
      settledAt,
    )
  })
}

export async function dispatchTask(
  runtime: TaskRuntime,
  task: TaskRecord,
  request: TaskRequest,
  now: Date,
): Promise<void> {
  const attemptNumber = task.localAttempts + 1
  const current = await beginDispatch(runtime, task, request, attemptNumber, now)
  if (current === null) return
  const outcome = await runtime.gateway.submit(current, attemptNumber, now)
  const settledAt = new Date()
  if (outcome.kind === 'accepted') {
    await recordSubmitAccepted(runtime, current, outcome, attemptNumber, settledAt)
    return
  }
  if (outcome.kind === 'conflict') {
    await recordSubmitConflict(runtime, current, outcome, settledAt)
    return
  }
  if (outcome.kind === 'rate_limited') {
    await applyRateLimited(runtime, current, request, attemptNumber, settledAt)
    return
  }
  if (outcome.kind === 'rejected') {
    await recordSubmitRejected(runtime, current, outcome, settledAt)
    return
  }
  await recordReceiptLost(runtime, current, { request, outcome, attemptNumber, settledAt })
}

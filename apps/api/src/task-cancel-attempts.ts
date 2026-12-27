import type { OutboxRecord, TaskRecord } from './task-records.js'
import type { TaskTx } from './task-store.js'
import { cancelStateSettled, ensureOutbox, type TaskRuntime } from './task-service-shared.js'

type ReservedCancel = {
  readonly kind: 'reserved'
  readonly attempts: number
  readonly maxAttempts: number
  readonly reservedAt: Date
}

type CancelReservation =
  | ReservedCancel
  | { readonly kind: 'blocked'; readonly outbox: OutboxRecord }
  | { readonly kind: 'busy' }

type CancelCommit = {
  readonly cancelState: 'accepted' | 'requested' | 'blocked'
  readonly outbox: Record<string, unknown>
  readonly event: { readonly type: string; readonly payload: unknown }
}

type CancelOutcomeContext = {
  readonly runtime: TaskRuntime
  readonly task: TaskRecord
  readonly reservation: ReservedCancel
  readonly now: Date
}

class CancelAttemptMoved extends Error {}

function cancelStateAfterOutcome(task: TaskRecord, fallback: CancelCommit['cancelState']): string {
  if (task.status === 'cancelled') return 'completed'
  if (task.status === 'succeeded') return 'superseded'
  return fallback
}

function ownsCancelAttempt(outbox: OutboxRecord | null, reservation: ReservedCancel): outbox is OutboxRecord {
  return (
    outbox?.status === 'sending' &&
    outbox.attempts === reservation.attempts &&
    outbox.updatedAt.getTime() === reservation.reservedAt.getTime()
  )
}

async function tryCommitCancelOutcome(
  context: CancelOutcomeContext,
  input: CancelCommit,
): Promise<TaskRecord | null> {
  try {
    return await context.runtime.store.transaction(async (tx) => {
      const outbox = await tx.findOutbox(context.task.id, 'cancel')
      if (!ownsCancelAttempt(outbox, context.reservation)) throw new CancelAttemptMoved()
      const fresh = await tx.findTask(context.runtime.scope, context.task.id)
      if (fresh === null) throw new CancelAttemptMoved()
      const cancelState = cancelStateAfterOutcome(fresh, input.cancelState)
      const claimed =
        fresh.cancelState === cancelState
          ? fresh
          : await tx.claimTask(fresh.id, fresh.version, { cancelState }, context.now, context.runtime.lease)
      if (claimed === null) throw new CancelAttemptMoved()
      const changed = await tx.updateOutbox(outbox.id, input.outbox, context.now, {
        status: 'sending',
        attempts: context.reservation.attempts,
        updatedAt: context.reservation.reservedAt,
      })
      if (changed !== 1) throw new CancelAttemptMoved()
      await tx.insertEvent(
        context.runtime.scope,
        context.task.id,
        input.event.type,
        input.event.payload,
        context.now,
      )
      return claimed
    })
  } catch (error) {
    if (error instanceof CancelAttemptMoved) return null
    throw error
  }
}

async function commitCancelOutcome(context: CancelOutcomeContext, input: CancelCommit): Promise<TaskRecord> {
  for (let retry = 0; retry < 4; retry += 1) {
    const committed = await tryCommitCancelOutcome(context, input)
    if (committed !== null) return committed
  }
  return (await context.runtime.store.findTask(context.runtime.scope, context.task.id)) ?? context.task
}

async function recordCancelAccepted(
  context: CancelOutcomeContext,
  platformOutcome: 'accepted' | 'not_found',
): Promise<TaskRecord> {
  return commitCancelOutcome(context, {
    cancelState: 'accepted',
    outbox: {
      status: 'done',
      nextAttemptAt: null,
      lastErrorCode: null,
      completedAt: context.now,
    },
    event: {
      type: 'task.cancel_accepted',
      payload: { executionId: context.task.executionId, platformOutcome },
    },
  })
}

async function recordCancelDeferred(
  context: CancelOutcomeContext,
  outcome: { readonly code: string; readonly retryable: boolean },
): Promise<TaskRecord> {
  const { attempts, maxAttempts } = context.reservation
  const retryable = outcome.retryable && attempts < maxAttempts
  return commitCancelOutcome(context, {
    cancelState: retryable ? 'requested' : 'blocked',
    outbox: {
      status: retryable ? 'pending' : 'blocked',
      nextAttemptAt: null,
      lastErrorCode: outcome.code,
    },
    event: {
      type: 'task.cancel_deferred',
      payload: { code: outcome.code, retryable, attempts, maxAttempts },
    },
  })
}

async function releaseExpiredReservation(
  tx: TaskTx,
  outbox: OutboxRecord,
  now: Date,
): Promise<OutboxRecord | null> {
  const status = outbox.attempts >= outbox.maxAttempts ? 'blocked' : 'pending'
  const released = await tx.updateOutbox(
    outbox.id,
    { status, nextAttemptAt: null, lastErrorCode: 'CANCEL_RESULT_UNKNOWN' },
    now,
    { status: 'sending', attempts: outbox.attempts, updatedAt: outbox.updatedAt },
  )
  return released === 1 ? { ...outbox, status, lastErrorCode: 'CANCEL_RESULT_UNKNOWN', updatedAt: now } : null
}

async function reserveCancelAttempt(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
  leaseMs: number,
): Promise<CancelReservation> {
  return runtime.store.transaction(async (tx) => {
    let outbox = await ensureOutbox({
      tx,
      scope: runtime.scope,
      taskId: task.id,
      operation: 'cancel',
      maxAttempts: 2,
      now,
    })
    if (outbox.status === 'sending') {
      if (now.getTime() - outbox.updatedAt.getTime() < leaseMs) return { kind: 'busy' }
      const released = await releaseExpiredReservation(tx, outbox, now)
      if (released === null) return { kind: 'busy' }
      outbox = released
    }
    if (outbox.status === 'blocked' || outbox.attempts >= outbox.maxAttempts) {
      return { kind: 'blocked', outbox }
    }
    if (outbox.status !== 'pending') return { kind: 'busy' }
    const changed = await tx.updateOutbox(
      outbox.id,
      {
        status: 'sending',
        attempts: { increment: 1 },
        nextAttemptAt: null,
        lastErrorCode: null,
      },
      now,
      { status: 'pending', attempts: outbox.attempts },
    )
    return changed === 1
      ? {
          kind: 'reserved',
          attempts: outbox.attempts + 1,
          maxAttempts: outbox.maxAttempts,
          reservedAt: now,
        }
      : { kind: 'busy' }
  })
}

async function syncBlockedCancel(
  runtime: TaskRuntime,
  task: TaskRecord,
  outbox: OutboxRecord,
  now: Date,
): Promise<TaskRecord> {
  if (task.cancelState === 'blocked' && outbox.status === 'blocked') return task
  // 兼容旧记录中已耗尽次数却仍处于 pending 的取消请求。
  return runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(task.id, task.version, { cancelState: 'blocked' }, now, runtime.lease)
    if (claimed === null) return (await tx.findTask(runtime.scope, task.id)) ?? task
    await tx.updateOutbox(outbox.id, { status: 'blocked', nextAttemptAt: null }, now, {
      status: { not: 'done' },
    })
    return claimed
  })
}

async function syncAcceptedCancel(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<TaskRecord> {
  return runtime.store.transaction(async (tx) => {
    const fresh = await tx.findTask(runtime.scope, task.id)
    if (fresh === null) return task
    const cancelState = cancelStateAfterOutcome(fresh, 'accepted')
    if (fresh.cancelState === cancelState) return fresh
    const claimed = await tx.claimTask(fresh.id, fresh.version, { cancelState }, now, runtime.lease)
    return claimed ?? fresh
  })
}

async function resolveExistingCancel(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<TaskRecord | null> {
  const outbox = (await runtime.store.listOutbox(task.id)).find((entry) => entry.operation === 'cancel')
  if (outbox?.status === 'done') return syncAcceptedCancel(runtime, task, now)
  if (
    outbox &&
    (outbox.status === 'blocked' || (outbox.status === 'pending' && outbox.attempts >= outbox.maxAttempts))
  ) {
    return syncBlockedCancel(runtime, task, outbox, now)
  }
  return null
}

async function sendReservedCancel(
  runtime: TaskRuntime,
  task: TaskRecord,
  reservation: ReservedCancel,
  now: Date,
): Promise<TaskRecord> {
  const outcome = await runtime.gateway.cancel(task)
  const context = { runtime, task, reservation, now }
  if (outcome.kind === 'accepted' || outcome.kind === 'not_found') {
    return recordCancelAccepted(context, outcome.kind)
  }
  return recordCancelDeferred(context, outcome)
}

export async function cancelIfRequested(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<TaskRecord> {
  if (!task.cancelRequested || cancelStateSettled(task)) return task
  const settled = await resolveExistingCancel(runtime, task, now)
  if (settled !== null) return settled
  const reservation = await reserveCancelAttempt(runtime, task, now, runtime.gateway.cancelLeaseMs())
  if (reservation.kind === 'blocked') return syncBlockedCancel(runtime, task, reservation.outbox, now)
  if (reservation.kind === 'busy') return (await runtime.store.findTask(runtime.scope, task.id)) ?? task
  return sendReservedCancel(runtime, task, reservation, now)
}

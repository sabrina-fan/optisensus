import type { EventsOutcome } from './mp-003-client.js'
import type { PlatformEvent } from './mp-003-contract.js'
import { isTerminalTaskStatus } from './task-records.js'
import type { TaskRecord } from './task-records.js'
import {
  cancelStateSettled,
  ensureOutbox,
  isTerminalExecution,
  markOutboxDone,
  updateOutbox,
  type ExecutionValue,
  type TaskRuntime,
} from './task-service-shared.js'
import { recordLookupFailure } from './task-lookup-retry.js'
import { releaseBudgetInTx, settleTaskUsage } from './task-usage.js'
import { detectTerminalConflict, freezeTerminalConflict } from './task-terminal-guard.js'

type AppendedEvent = { readonly type: string; readonly payload: unknown }
type CollectedEvents = { progress: number; lastSeq: number; readonly appended: AppendedEvent[] }

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function applyProgressEvent(progress: number, event: PlatformEvent, appended: AppendedEvent[]): number {
  if (event.type !== 'progress') return progress
  const reported = event.payload.progress
  if (!isFiniteNumber(reported)) return progress
  const bounded = Math.min(100, Math.max(0, Math.floor(reported)))
  if (bounded > progress) {
    appended.push({ type: 'task.progress', payload: { progress: bounded, platformSeq: event.seq } })
    return bounded
  }
  appended.push({
    type: 'task.platform_event_ignored',
    payload: {
      platformSeq: event.seq,
      platformEvent: 'progress',
      reported: bounded,
      reason: 'non_monotonic_progress',
    },
  })
  return progress
}

function collectPlatformEvents(task: TaskRecord, outcome: EventsOutcome): CollectedEvents {
  let progress = task.progress
  let lastSeq = task.lastPlatformSeq
  const seen = new Set<number>()
  const appended: AppendedEvent[] = []
  if (outcome.kind === 'events') {
    for (const event of outcome.events) {
      if (seen.has(event.seq)) continue
      seen.add(event.seq)
      if (event.seq > lastSeq) lastSeq = event.seq
      progress = applyProgressEvent(progress, event, appended)
    }
  }
  return { progress, lastSeq, appended }
}

export async function cancelLocal(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
  reason: string,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      task.id,
      task.version,
      {
        cancelRequested: true,
        cancelState: 'completed',
        status: 'cancelled',
        submissionUnknown: false,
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
        nextAttemptAt: null,
        lastErrorCode: 'CANCELLED_BEFORE_DISPATCH',
        completedAt: now,
      },
      now,
    )
    await tx.insertEvent(runtime.scope, task.id, 'task.cancelled', { reason }, now)
    await releaseBudgetInTx(tx, runtime.scope, task.id, 'cancelled_before_dispatch', now)
  })
}

async function recordCancelAccepted(
  runtime: TaskRuntime,
  task: TaskRecord,
  platformOutcome: 'accepted' | 'not_found',
  now: Date,
): Promise<TaskRecord> {
  return runtime.store.transaction(async (tx) => {
    const updated = await tx.claimTask(task.id, task.version, { cancelState: 'accepted' }, now, runtime.lease)
    if (updated === null) return (await tx.findTask(runtime.scope, task.id)) ?? task
    const cancelOutbox = await ensureOutbox({
      tx,
      scope: runtime.scope,
      taskId: task.id,
      operation: 'cancel',
      maxAttempts: 2,
      now,
    })
    await tx.updateOutbox(
      cancelOutbox.id,
      {
        status: 'done',
        attempts: cancelOutbox.attempts + 1,
        nextAttemptAt: null,
        lastErrorCode: null,
        completedAt: now,
      },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.cancel_accepted',
      { executionId: task.executionId, platformOutcome },
      now,
    )
    return updated
  })
}

async function recordCancelDeferred(
  runtime: TaskRuntime,
  task: TaskRecord,
  outcome: { readonly code: string; readonly retryable: boolean },
  now: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(task.id, task.version, {}, now, runtime.lease)
    if (claimed === null) return
    const cancelOutbox = await ensureOutbox({
      tx,
      scope: runtime.scope,
      taskId: task.id,
      operation: 'cancel',
      maxAttempts: 2,
      now,
    })
    await tx.updateOutbox(
      cancelOutbox.id,
      {
        status: outcome.retryable ? 'pending' : 'blocked',
        attempts: cancelOutbox.attempts + 1,
        nextAttemptAt: null,
        lastErrorCode: outcome.code,
      },
      now,
    )
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.cancel_deferred',
      { code: outcome.code, retryable: outcome.retryable },
      now,
    )
  })
}

export async function cancelIfRequested(
  runtime: TaskRuntime,
  task: TaskRecord,
  now: Date,
): Promise<TaskRecord> {
  if (!task.cancelRequested || cancelStateSettled(task)) return task
  const outcome = await runtime.gateway.cancel(task)
  if (outcome.kind === 'accepted' || outcome.kind === 'not_found') {
    return recordCancelAccepted(runtime, task, outcome.kind, now)
  }
  await recordCancelDeferred(runtime, task, outcome, now)
  return task
}

async function markExecutionLookupFailure(
  runtime: TaskRuntime,
  task: TaskRecord,
  kind: 'not_found' | 'error',
  now: Date,
): Promise<void> {
  const notFound = kind === 'not_found'
  await recordLookupFailure({
    runtime,
    task,
    now,
    code: notFound ? 'LOOKUP_NOT_FOUND' : 'LOOKUP_UNAVAILABLE',
    reason: notFound ? 'execution_get_404' : 'timeout-or-unavailable',
    via: 'execution',
  })
}

function terminalErrorCode(execution: ExecutionValue): string | undefined {
  if (execution.status !== 'failed') return undefined
  return (execution.error as { code?: string } | undefined)?.code ?? 'EXECUTION_FAILED'
}

function terminalPayload(execution: ExecutionValue, finalProgress: number): Record<string, unknown> {
  const errorCode = terminalErrorCode(execution)
  return {
    status: execution.status,
    executionStatus: execution.status,
    progress: finalProgress,
    usageId: execution.usageId,
    ...(errorCode === undefined ? {} : { errorCode }),
  }
}

function terminalCancelState(task: TaskRecord, status: string): string | null {
  if (!task.cancelRequested) return task.cancelState
  if (status === 'cancelled') return 'completed'
  if (status === 'succeeded') return 'superseded'
  return task.cancelState
}

function terminalTaskData(
  task: TaskRecord,
  execution: ExecutionValue,
  finalProgress: number,
  lastSeq: number,
): Record<string, unknown> {
  return {
    status: execution.status,
    executionStatus: execution.status,
    progress: finalProgress,
    usageId: execution.usageId,
    outputJson: execution.status === 'succeeded' ? (execution.output ?? null) : null,
    errorJson:
      execution.status === 'failed'
        ? (execution.error ?? { code: 'EXECUTION_FAILED', retryable: false })
        : null,
    cancelState: terminalCancelState(task, execution.status),
    submissionUnknown: false,
    lastPlatformSeq: lastSeq,
  }
}

function terminalEvents(
  task: TaskRecord,
  execution: ExecutionValue,
  collected: CollectedEvents,
  finalProgress: number,
): AppendedEvent[] {
  const events = [
    ...collected.appended,
    { type: 'task.terminal', payload: terminalPayload(execution, finalProgress) },
  ]
  if (task.cancelRequested && execution.status === 'succeeded') {
    events.push({ type: 'task.cancel_superseded', payload: { executionStatus: 'succeeded' } })
  }
  return events
}

function terminalFence(runtime: TaskRuntime, fresh: TaskRecord) {
  if (runtime.lease === undefined) return undefined
  return { ...runtime.lease, extraWhere: { cancelRequested: fresh.cancelRequested } }
}

async function commitTerminalExecution(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  collected: CollectedEvents,
  now: Date,
): Promise<TaskRecord | null> {
  const finalProgress =
    execution.status === 'succeeded'
      ? 100
      : Math.max(collected.progress, Math.min(100, Math.floor(execution.progress)))
  return runtime.store.transaction(async (tx) => {
    const fresh = await tx.findTask(runtime.scope, task.id)
    if (fresh === null || fresh.version !== task.version) return null
    const events = terminalEvents(fresh, execution, collected, finalProgress)
    const data = { ...terminalTaskData(fresh, execution, finalProgress, collected.lastSeq), terminalAt: now }
    const claimed = await tx.claimTask(task.id, fresh.version, data, now, terminalFence(runtime, fresh))
    if (claimed === null) return null
    await markOutboxDone(tx, task.id, 'submit', null, now)
    await markOutboxDone(tx, task.id, 'cancel', null, now)
    for (const event of events) {
      await tx.insertEvent(runtime.scope, task.id, event.type, event.payload, now)
    }
    if (execution.status !== 'succeeded') {
      await releaseBudgetInTx(tx, runtime.scope, task.id, `execution_${execution.status}`, now)
    }
    return claimed
  })
}

async function commitRunningExecution(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  collected: CollectedEvents,
  now: Date,
): Promise<void> {
  const nextProgress = Math.max(collected.progress, Math.min(100, Math.floor(execution.progress)))
  if (nextProgress > collected.progress) {
    collected.progress = nextProgress
    collected.appended.push({ type: 'task.progress', payload: { progress: nextProgress } })
  }
  const status = execution.status === 'running' ? 'running' : 'accepted'
  const data = {
    status,
    executionStatus: execution.status,
    progress: collected.progress,
    usageId: execution.usageId,
    submissionUnknown: false,
    errorJson: null,
    lastPlatformSeq: collected.lastSeq,
  }
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(task.id, task.version, data, now, runtime.lease)
    if (claimed === null) return
    for (const event of collected.appended) {
      await tx.insertEvent(runtime.scope, task.id, event.type, event.payload, now)
    }
  })
}

async function applyTerminalGate(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  collected: CollectedEvents,
  now: Date,
): Promise<ExecutionValue> {
  if (execution.status !== 'succeeded' || runtime.verifyOutput === undefined) return execution
  const decision = await runtime.verifyOutput(task, execution, now)
  if (!decision.ok) {
    collected.appended.push({
      type: 'frame.output_rejected',
      payload: {
        code: decision.code,
        executionId: execution.executionId,
        ...(decision.message === undefined ? {} : { message: decision.message }),
        ...(decision.detail === undefined ? {} : { detail: decision.detail }),
      },
    })
    return {
      executionId: execution.executionId,
      status: 'failed',
      progress: execution.progress,
      usageId: execution.usageId,
      error: { code: decision.code, retryable: false },
    }
  }
  for (const event of decision.events ?? []) collected.appended.push(event)
  return { ...execution, output: decision.output }
}

export async function syncExecution(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<void> {
  if (task.executionId === null || isTerminalTaskStatus(task.status)) return
  const got = await runtime.gateway.get(task)
  if (got.kind === 'error') {
    await markExecutionLookupFailure(runtime, task, 'error', now)
    return
  }
  if (got.kind === 'not_found') {
    await markExecutionLookupFailure(runtime, task, 'not_found', now)
    return
  }
  const execution = got.execution as ExecutionValue
  const eventsOutcome = await runtime.gateway.events(task, task.lastPlatformSeq)
  const conflict = detectTerminalConflict(execution, eventsOutcome)
  if (conflict !== undefined) {
    await freezeTerminalConflict(runtime, task, execution, conflict, now)
    return
  }
  const collected = collectPlatformEvents(task, eventsOutcome)
  if (isTerminalExecution(execution.status)) {
    const effective = await applyTerminalGate(runtime, task, execution, collected, now)
    const committed = await commitTerminalExecution(runtime, task, effective, collected, now)
    if (committed !== null && effective.status === 'succeeded') {
      await settleTaskUsage(runtime, committed, new Date())
    }
    return
  }
  await commitRunningExecution(runtime, task, execution, collected, now)
}

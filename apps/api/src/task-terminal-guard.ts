import type { EventsOutcome } from './mp-003-client.js'
import type { TaskRecord } from './task-records.js'
import { isRecord, updateOutbox, type ExecutionValue, type TaskRuntime } from './task-service-shared.js'
import type { TaskTx } from './task-store.js'

const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled'])

export type TerminalConflict = {
  readonly statuses: readonly string[]
  readonly executionStatus: string
  readonly eventStatuses: readonly string[]
}

function eventTerminalStatuses(outcome: EventsOutcome): string[] {
  if (outcome.kind !== 'events') return []
  const statuses = new Set<string>()
  for (const event of outcome.events) {
    if (TERMINAL_STATUSES.has(event.type)) statuses.add(event.type)
  }
  return [...statuses].sort()
}

export function detectTerminalConflict(
  execution: ExecutionValue,
  outcome: EventsOutcome,
): TerminalConflict | undefined {
  const eventStatuses = eventTerminalStatuses(outcome)
  const executionTerminal = TERMINAL_STATUSES.has(execution.status)
  const mismatch = executionTerminal && eventStatuses.some((status) => status !== execution.status)
  if (eventStatuses.length <= 1 && !mismatch) return undefined
  const statuses = new Set(eventStatuses)
  if (executionTerminal) statuses.add(execution.status)
  return {
    statuses: [...statuses].sort(),
    executionStatus: execution.status,
    eventStatuses,
  }
}

export function isTerminalConflictFrozen(task: TaskRecord): boolean {
  return (
    task.status === 'awaiting_verification' &&
    isRecord(task.errorJson) &&
    task.errorJson.code === 'TERMINAL_CONFLICT'
  )
}

function conflictDetails(
  execution: ExecutionValue,
  conflict: TerminalConflict,
  now: Date,
): Record<string, unknown> {
  return {
    executionId: execution.executionId,
    executionStatus: execution.status,
    eventStatuses: [...conflict.eventStatuses],
    statuses: [...conflict.statuses],
    frozen: true,
    settlement: 'disputed',
    observedAt: now.toISOString(),
  }
}

async function blockConflictOutbox(tx: TaskTx, taskId: string, now: Date): Promise<void> {
  for (const operation of ['submit', 'cancel']) {
    await updateOutbox(
      tx,
      taskId,
      operation,
      { status: 'blocked', nextAttemptAt: null, lastErrorCode: 'TERMINAL_CONFLICT' },
      now,
    )
  }
}

export async function freezeTerminalConflict(
  runtime: TaskRuntime,
  task: TaskRecord,
  execution: ExecutionValue,
  conflict: TerminalConflict,
  now: Date,
): Promise<void> {
  const current = await runtime.store.findTask(runtime.scope, task.id)
  if (current === null || isTerminalConflictFrozen(current)) return
  if (current.status === 'succeeded' || current.status === 'failed' || current.status === 'cancelled') return
  const details = conflictDetails(execution, conflict, now)
  const errorJson = { code: 'TERMINAL_CONFLICT', retryable: false, ...details }
  await runtime.store.transaction(async (tx) => {
    const claimed = await tx.claimTask(
      current.id,
      current.version,
      { status: 'awaiting_verification', errorJson },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    await blockConflictOutbox(tx, task.id, now)
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'frame.terminal_conflict',
      { jobId: task.id, ...details },
      now,
    )
  })
}

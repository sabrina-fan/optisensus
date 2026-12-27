import type { OutboxRecord, TaskRecord } from './task-records.js'
import { isRecord } from './task-service-shared.js'
import { isTerminalConflictFrozen } from './task-terminal-guard.js'

function submitOutboxOf(outbox: readonly OutboxRecord[]): OutboxRecord | null {
  return outbox.find((entry) => entry.operation === 'submit') ?? null
}

function due(at: Date | null, now: Date): boolean {
  return at === null || at.getTime() <= now.getTime()
}

function workerBlocked(task: TaskRecord): boolean {
  return (
    task.operation === 'canvas.derive' ||
    task.status === 'awaiting_approval' ||
    task.approvalStatus === 'pending' ||
    task.approvalStatus === 'rejected'
  )
}

function lookupDue(task: TaskRecord, now: Date): boolean | undefined {
  if (!isRecord(task.errorJson)) return undefined
  if (task.status === 'awaiting_verification' && task.errorJson.retryable !== true) return undefined
  const nextLookupAt = task.errorJson.nextLookupAt
  if (typeof nextLookupAt !== 'string') return undefined
  const nextAt = Date.parse(nextLookupAt)
  return Number.isFinite(nextAt) ? nextAt <= now.getTime() : undefined
}

function queuedSubmitActionable(submit: OutboxRecord | null, now: Date): boolean {
  return submit?.status === 'pending' && due(submit.nextAttemptAt, now)
}

function existingSubmitActionable(submit: OutboxRecord | null, now: Date): boolean {
  if (submit?.status === 'blocked') return false
  if (submit?.status === 'pending' || submit?.status === 'sending') return due(submit.nextAttemptAt, now)
  return true
}

function submitActionable(task: TaskRecord, submit: OutboxRecord | null, now: Date): boolean {
  if (task.status === 'ready' || task.status === 'rate_limited') return queuedSubmitActionable(submit, now)
  return existingSubmitActionable(submit, now)
}

export function isTaskActionable(task: TaskRecord, outbox: readonly OutboxRecord[], now: Date): boolean {
  if (isTerminalConflictFrozen(task) || workerBlocked(task)) return false
  if (task.status === 'authorization_blocked') {
    return task.submissionUnknown && lookupDue(task, now) === true
  }
  if (task.status === 'awaiting_verification') return lookupDue(task, now) === true
  if (['accepted', 'running', 'succeeded'].includes(task.status)) return true
  if (task.status === 'dispatching' && task.submissionUnknown) {
    const lookupReady = lookupDue(task, now)
    if (lookupReady !== undefined) return lookupReady
  }
  return submitActionable(task, submitOutboxOf(outbox), now)
}

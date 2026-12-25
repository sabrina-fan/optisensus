import type { OutboxRecord, TaskRecord } from './task-records.js'
import { isRecord } from './task-service-shared.js'
import { isTerminalConflictFrozen } from './task-terminal-guard.js'

function submitOutboxOf(outbox: readonly OutboxRecord[]): OutboxRecord | null {
  return outbox.find((entry) => entry.operation === 'submit') ?? null
}

function due(at: Date | null, now: Date): boolean {
  return at === null || at.getTime() <= now.getTime()
}

function approvalHold(task: TaskRecord): boolean {
  return (
    task.status === 'awaiting_approval' ||
    task.approvalStatus === 'pending' ||
    task.approvalStatus === 'rejected'
  )
}

function lookupDue(task: TaskRecord, now: Date): boolean {
  if (!isRecord(task.errorJson) || task.errorJson.retryable !== true) return false
  const nextLookupAt = task.errorJson.nextLookupAt
  if (typeof nextLookupAt !== 'string') return false
  const nextAt = Date.parse(nextLookupAt)
  return Number.isFinite(nextAt) && nextAt <= now.getTime()
}

function submitActionable(task: TaskRecord, submit: OutboxRecord | null, now: Date): boolean {
  if (task.status === 'ready' || task.status === 'rate_limited') {
    return submit !== null && submit.status === 'pending' && due(submit.nextAttemptAt, now)
  }
  if (submit !== null && submit.status === 'blocked') return false
  if (submit !== null && submit.status === 'pending') return due(submit.nextAttemptAt, now)
  return true
}

export function isTaskActionable(task: TaskRecord, outbox: readonly OutboxRecord[], now: Date): boolean {
  if (isTerminalConflictFrozen(task) || approvalHold(task)) return false
  if (task.status === 'authorization_blocked') return false
  if (task.status === 'awaiting_verification') return lookupDue(task, now)
  if (task.status === 'accepted' || task.status === 'running') return true
  if (task.status === 'succeeded') return true
  if (task.status === 'dispatching') return submitActionable(task, submitOutboxOf(outbox), now)
  return submitActionable(task, submitOutboxOf(outbox), now)
}

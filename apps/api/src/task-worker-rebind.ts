import type { SubmitOutcome } from './mp-003-client.js'
import type { TaskRecord, TaskScope } from './task-records.js'
import { isTerminalExecution, isRecord, type TaskRuntime } from './task-service-shared.js'
import type { TaskTx } from './task-store.js'

export type RebindInput = {
  readonly intervalMs: number
  readonly now: Date
}

function rebindBaseTime(task: TaskRecord): Date {
  return task.executionReboundAt ?? task.createdAt
}

function shouldRebind(task: TaskRecord, input: RebindInput): boolean {
  if (task.status !== 'accepted' && task.status !== 'running') return false
  if (task.executionId === null || task.cancelRequested) return false
  if (task.executionStatus !== null && isTerminalExecution(task.executionStatus)) return false
  if (task.authorizationState !== 'active') return false
  if (task.authorizationExpiresAt.getTime() <= input.now.getTime()) return false
  return input.now.getTime() - rebindBaseTime(task).getTime() >= input.intervalMs
}

async function recordRebound(
  runtime: TaskRuntime,
  task: TaskRecord,
  executionId: string,
  now: Date,
): Promise<void> {
  await runtime.store.transaction(async (tx) => {
    const fresh = await tx.findTask(runtime.scope, task.id)
    if (fresh === null || fresh.executionId !== executionId) return
    if (fresh.status !== 'accepted' && fresh.status !== 'running') return
    if (fresh.cancelRequested) return
    const claimed = await tx.claimTask(
      fresh.id,
      fresh.version,
      { executionReboundAt: now },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    await tx.insertEvent(
      runtime.scope,
      task.id,
      'task.execution_rebound',
      {
        executionId,
        idempotencyKey: task.intentKey,
        attempt: fresh.localAttempts,
      },
      now,
    )
  })
}

function reviewReason(outcome: SubmitOutcome): string {
  if (outcome.kind === 'accepted') return 'execution_mismatch'
  if (outcome.kind === 'rejected') return `rejected:${outcome.code}`
  if (outcome.kind === 'conflict') return `conflict:${outcome.code}`
  return outcome.kind
}

function reviewEventType(outcome: SubmitOutcome): string {
  return outcome.kind === 'accepted' || outcome.kind === 'conflict' || outcome.kind === 'rejected'
    ? 'task.review_required'
    : 'task.execution_rebind_deferred'
}

async function hasReviewEvent(
  tx: TaskTx,
  scope: TaskScope,
  taskId: string,
  reason: string,
): Promise<boolean> {
  const events = await tx.listEvents(scope, taskId, 0)
  return events.some(
    (event) =>
      event.type === 'task.review_required' && isRecord(event.payload) && event.payload.reason === reason,
  )
}

async function recordFailure(
  runtime: TaskRuntime,
  task: TaskRecord,
  outcome: SubmitOutcome,
  now: Date,
): Promise<void> {
  const reason = reviewReason(outcome)
  await runtime.store.transaction(async (tx) => {
    const fresh = await tx.findTask(runtime.scope, task.id)
    if (fresh === null || fresh.executionId !== task.executionId) return
    if (fresh.status !== 'accepted' && fresh.status !== 'running') return
    if (fresh.cancelRequested) return
    if (await hasReviewEvent(tx, runtime.scope, task.id, reason)) return
    const claimed = await tx.claimTask(
      fresh.id,
      fresh.version,
      { executionReboundAt: now },
      now,
      runtime.lease,
    )
    if (claimed === null) return
    await tx.insertEvent(
      runtime.scope,
      task.id,
      reviewEventType(outcome),
      { reason, executionId: task.executionId, idempotencyKey: task.intentKey },
      now,
    )
  })
}

export async function maybeRebindExecution(
  runtime: TaskRuntime,
  taskId: string,
  input: RebindInput,
): Promise<boolean> {
  const task = await runtime.store.findTask(runtime.scope, taskId)
  if (task === null || task.operation !== 'media.frame' || !shouldRebind(task, input)) return false
  const outcome = await runtime.gateway.submit(task, task.localAttempts, input.now)
  if (outcome.kind === 'accepted' && outcome.executionId === task.executionId) {
    await recordRebound(runtime, task, task.executionId, input.now)
    return true
  }
  await recordFailure(runtime, task, outcome, input.now)
  return false
}

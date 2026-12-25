import type { SubmitOutcome } from './mp-003-client.js'
import type { TaskRecord, TaskScope } from './task-records.js'
import { isTerminalExecution, isRecord, type TaskRuntime } from './task-service-shared.js'
import type { TaskStore } from './task-store.js'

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

async function hasEvent(
  store: TaskStore,
  scope: TaskScope,
  taskId: string,
  type: string,
  reason: string,
): Promise<boolean> {
  const events = await store.listEvents(scope, taskId, 0)
  return events.some((event) => {
    if (event.type !== type) return false
    return isRecord(event.payload) && event.payload.reason === reason
  })
}

async function throttleRebind(runtime: TaskRuntime, task: TaskRecord, now: Date): Promise<TaskRecord | null> {
  return runtime.store.transaction(async (tx) => {
    const fresh = await tx.findTask(runtime.scope, task.id)
    if (fresh === null || fresh.executionId !== task.executionId) return null
    if (fresh.status !== 'accepted' && fresh.status !== 'running') return null
    return tx.claimTask(fresh.id, fresh.version, { executionReboundAt: now }, now)
  })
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
    const claimed = await tx.claimTask(fresh.id, fresh.version, { executionReboundAt: now }, now)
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

async function recordFailure(
  runtime: TaskRuntime,
  task: TaskRecord,
  outcome: SubmitOutcome,
  now: Date,
): Promise<void> {
  const reason =
    outcome.kind === 'accepted'
      ? 'execution_mismatch'
      : outcome.kind === 'rejected'
        ? `rejected:${outcome.code}`
        : outcome.kind === 'conflict'
          ? `conflict:${outcome.code}`
          : outcome.kind
  const throttled = await throttleRebind(runtime, task, now)
  if (throttled === null) return
  if (await hasEvent(runtime.store, runtime.scope, task.id, 'task.review_required', reason)) return
  await runtime.store.transaction(async (tx) => {
    await tx.insertEvent(
      runtime.scope,
      task.id,
      outcome.kind === 'accepted' || outcome.kind === 'conflict' || outcome.kind === 'rejected'
        ? 'task.review_required'
        : 'task.execution_rebind_deferred',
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
  if (task === null || !shouldRebind(task, input)) return false
  const outcome = await runtime.gateway.submit(task, task.localAttempts, input.now)
  if (outcome.kind === 'accepted' && outcome.executionId === task.executionId) {
    await recordRebound(runtime, task, task.executionId, input.now)
    return true
  }
  await recordFailure(runtime, task, outcome, input.now)
  return false
}

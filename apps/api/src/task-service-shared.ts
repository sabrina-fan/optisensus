import { isIdentifier } from './access-policy.js'
import { TaskError } from './task-policy.js'
import type { TaskMediaGateway } from './task-media.gateway.js'
import type { OutboxRecord, TaskRecord, TaskScope } from './task-records.js'
import type { TaskStore, TaskTx } from './task-store.js'

export const TASK_FAILURES: Readonly<Record<TaskError['code'], { status: number; message: string }>> = {
  INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  TASK_NOT_FOUND: { status: 404, message: '任务不存在或无权访问' },
  INTENT_CONFLICT: { status: 409, message: '同一意图键的参数不同' },
  APPROVAL_NOT_PENDING: { status: 409, message: '任务当前不在待审批状态' },
  TASK_ALREADY_TERMINAL: { status: 409, message: '任务已结束' },
  AUTHORIZATION_CONFLICT: { status: 409, message: '任务授权状态不允许该操作' },
}

export type TaskRuntime = {
  readonly store: TaskStore
  readonly gateway: TaskMediaGateway
  readonly scope: TaskScope
}

export type ExecutionValue = {
  readonly executionId: string
  readonly status: string
  readonly progress: number
  readonly usageId: string
  readonly output?: unknown
  readonly error?: unknown
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function failure(code: TaskError['code']): never {
  throw new TaskError(code, TASK_FAILURES[code].message)
}

export function exactBody(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!isRecord(value)) failure('INVALID_INPUT')
  if (
    Object.keys(value).some((key) => !keys.includes(key)) ||
    keys.some((key) => !Object.hasOwn(value, key))
  ) {
    failure('INVALID_INPUT')
  }
  return value
}

export async function updateOutbox(
  tx: TaskTx,
  taskId: string,
  operation: string,
  data: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const outbox = await tx.findOutbox(taskId, operation)
  if (outbox === null) return
  await tx.updateOutbox(outbox.id, data, now)
}

export async function markOutboxDone(
  tx: TaskTx,
  taskId: string,
  operation: string,
  lastErrorCode: string | null,
  now: Date,
): Promise<void> {
  await updateOutbox(
    tx,
    taskId,
    operation,
    { status: 'done', nextAttemptAt: null, lastErrorCode, completedAt: now },
    now,
  )
}

export async function ensureOutbox(input: {
  readonly tx: TaskTx
  readonly scope: TaskScope
  readonly taskId: string
  readonly operation: string
  readonly maxAttempts: number
  readonly now: Date
}): Promise<OutboxRecord> {
  const existing = await input.tx.findOutbox(input.taskId, input.operation)
  if (existing !== null) return existing
  return input.tx.createOutbox({
    taskId: input.taskId,
    scope: input.scope,
    operation: input.operation,
    maxAttempts: input.maxAttempts,
    now: input.now,
  })
}

export async function requireTask(store: TaskStore, scope: TaskScope, taskId: string): Promise<TaskRecord> {
  if (!isIdentifier(taskId)) failure('TASK_NOT_FOUND')
  const task = await store.findTask(scope, taskId)
  if (task === null) failure('TASK_NOT_FOUND')
  return task
}

export function isTerminalExecution(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

export function cancelStateSettled(task: TaskRecord): boolean {
  return ['accepted', 'completed', 'superseded'].includes(task.cancelState ?? '')
}

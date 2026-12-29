import { isIdentifier } from './access-policy.js'
import { TaskError } from './task-policy.js'
import type { TaskMediaGateway } from './task-media.gateway.js'
import type { OutboxRecord, TaskLeaseFence, TaskRecord, TaskScope } from './task-records.js'
import type { TaskStore, TaskTx } from './task-store.js'

export const TASK_FAILURES: Readonly<Record<TaskError['code'], { status: number; message: string }>> = {
  INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  TASK_NOT_FOUND: { status: 404, message: '任务不存在或无权访问' },
  INTENT_CONFLICT: { status: 409, message: '同一意图键的参数不同' },
  APPROVAL_NOT_PENDING: { status: 409, message: '任务当前不在待审批状态' },
  TASK_ALREADY_TERMINAL: { status: 409, message: '任务已结束' },
  TASK_ACTION_FORBIDDEN: { status: 403, message: '当前用户无权执行该操作' },
  TASK_NOT_FAILED: { status: 409, message: '仅失败任务可手动重试' },
  AUTHORIZATION_CONFLICT: { status: 409, message: '任务授权状态不允许该操作' },
  PRICING_RULE_CHANGED: { status: 409, message: '确认的定价规则已变化' },
  PRICING_RULE_MISSING: { status: 409, message: '任务定价或结算规则未配置' },
  BUDGET_ACCOUNT_MISSING: { status: 409, message: '用户预算账户未配置' },
  BUDGET_EXCEEDED: { status: 409, message: '用户预算不足，暂停提交' },
  BUDGET_LIMIT_BELOW_USED: { status: 409, message: '预算上限低于已占用或已结算额度' },
  BUDGET_ACCOUNT_INCONSISTENT: { status: 500, message: '预算账户状态不一致' },
  BUDGET_CONFLICT: { status: 409, message: '预算并发更新冲突' },
  BUDGET_REVIEW_NOT_FOUND: { status: 404, message: '预算待核项不存在或无权访问' },
  BUDGET_REVIEW_CONFLICT: { status: 409, message: '预算待核项当前状态不允许该操作' },
  RESERVATION_NOT_FOUND: { status: 404, message: '预算预留记录不存在' },
  RESERVATION_NOT_SETTLED: { status: 409, message: '仅已结算预留可冲正' },
  REVERSAL_EXCEEDS_SETTLED: { status: 409, message: '冲正金额超过可冲正结算额' },
  LEDGER_IDEMPOTENCY_CONFLICT: { status: 409, message: '账本幂等键对应不同冲正请求' },
  ATTACHMENT_LIMIT_REACHED: { status: 409, message: '图片已满 3 张，不能附上当前帧' },
  PROJECT_REVISION_STALE: { status: 409, message: '工程修订已变化，请核对当前版本' },
  SOURCE_AUTHORIZATION_INVALID: { status: 409, message: '素材版本授权已失效，请重新授权' },
  SOURCE_NOT_READY: { status: 409, message: '素材版本未就绪或无法确认映射帧，请先核对源对象与映射' },
}

export type TerminalOutputDecision =
  | {
      readonly ok: true
      readonly output: unknown
      readonly events?: readonly { readonly type: string; readonly payload: unknown }[]
    }
  | {
      readonly ok: false
      readonly code: string
      readonly message?: string
      readonly detail?: Record<string, unknown>
    }

export type TaskRuntime = {
  readonly store: TaskStore
  readonly gateway: TaskMediaGateway
  readonly scope: TaskScope
  readonly lease?: TaskLeaseFence
  readonly verifyOutput?: (
    task: TaskRecord,
    execution: ExecutionValue,
    now: Date,
  ) => Promise<TerminalOutputDecision>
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
  if (task === null || task.operation === 'canvas.derive') failure('TASK_NOT_FOUND')
  return task
}

export function isTerminalExecution(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

export function cancelStateSettled(task: TaskRecord): boolean {
  return ['accepted', 'completed', 'superseded'].includes(task.cancelState ?? '')
}

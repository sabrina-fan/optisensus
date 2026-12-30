import type { ProjectHistoryHttpScope } from './project-history-context.service.js'
import { ProjectHistoryError } from './project-history/errors.js'

export type RecentTask = {
  id: string
  kind: 'edit' | 'book'
  stage: string
  bookId: string | null
  version: number
  updatedAt: Date
  closed: boolean
}
export type TaskChange = {
  scope: ProjectHistoryHttpScope
  id: string
  action: 'close' | 'reopen' | 'delete'
  version: number
  updatedAt: string
}
export function taskConflict(message = '任务已更新，请刷新后再试。'): never {
  throw new ProjectHistoryError('HISTORY_TASK_CONFLICT', message)
}
export function missingTask(): never {
  throw new ProjectHistoryError('HISTORY_NOT_FOUND', '任务不存在或无权访问。')
}
function validAction(action: string): action is TaskChange['action'] {
  return action === 'close' || action === 'reopen' || action === 'delete'
}
export function taskChange(
  scope: ProjectHistoryHttpScope,
  id: string,
  action: string,
  body: unknown,
): TaskChange {
  const input = body as Partial<TaskChange> & { confirmed?: boolean }
  if (
    !validAction(action) ||
    input?.confirmed !== true ||
    typeof input.version !== 'number' ||
    !Number.isSafeInteger(input.version) ||
    input.version < 1 ||
    typeof input.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(input.updatedAt)) ||
    Object.keys(input).length !== 3
  )
    throw new ProjectHistoryError('HISTORY_INVALID_INPUT', '请确认任务及版本。')
  return { scope, id, action, version: input.version, updatedAt: input.updatedAt }
}

export function visibility(change: TaskChange, row: Record<string, unknown>) {
  const { version, updatedAt, action, scope } = change
  if (
    row.version !== version ||
    !(row.updatedAt instanceof Date) ||
    row.updatedAt.toISOString() !== updatedAt
  )
    taskConflict()
  if ((action === 'close') !== (row.removedAt === null)) taskConflict()
  const now = new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1))
  const hidden = action !== 'reopen'
  return {
    updatedAt: now,
    removedAt: hidden ? now : null,
    removedByUserId: hidden ? scope.userId : null,
    closed: action === 'close',
  }
}
export function taskScope({ workspaceId, ownerNamespace, workbench, userId }: ProjectHistoryHttpScope) {
  return { workspaceId, ownerNamespace, workbench, createdByUserId: userId }
}

export function recentScope(s: ProjectHistoryHttpScope) {
  return [s.workspaceId, s.ownerNamespace, s.userId, s.projectId]
}
export function taskParams(change: TaskChange, next: ReturnType<typeof visibility>) {
  return [
    change.id,
    change.version,
    change.updatedAt,
    next.closed,
    next.removedAt?.toISOString() ?? null,
    next.removedByUserId,
    next.updatedAt.toISOString(),
    change.action !== 'close',
  ]
}

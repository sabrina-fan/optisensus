import { scopeColumns } from './project-history/records.ts'
import type { ProjectHistoryScope } from './project-history/types.ts'

export function checkedScope(scope: ProjectHistoryScope): ProjectHistoryScope {
  const valid =
    scope.workbench === 'cy' &&
    scope.workspaceId.length > 0 &&
    scope.ownerNamespace.length > 0 &&
    scope.projectId.length > 0
  if (!valid) throw new Error('历史数据范围无效')
  return scope
}

export function scopeWhere(scope: ProjectHistoryScope) {
  return scopeColumns(checkedScope(scope))
}

export function dateOfInput(iso: string): Date {
  const value = new Date(iso)
  if (Number.isNaN(value.getTime())) throw new Error('历史时间无效')
  return value
}

export function dueHistory(scope: ProjectHistoryScope, at: Date) {
  return {
    ...scopeWhere(scope),
    deletedAt: { not: null },
    purgedAt: null,
    expiresAt: { lte: at },
  }
}

export function purgeCandidates(scope: ProjectHistoryScope, at: Date, limit: number, actorId?: string) {
  const due = dueHistory(scope, at)
  // 管理入口需要返回受保护的记录。自动批次跳过它们，保留容量给可释放的本人记录。
  if (actorId === undefined) {
    return { where: due, orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }], take: limit }
  }
  return {
    where: {
      ...due,
      createdByUserId: actorId,
      deletedByUserId: actorId,
      references: { none: { state: 'active' } },
    },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: limit,
  }
}

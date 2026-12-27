import type { ProjectHistoryStore } from './project-history-store-types.ts'
import { platformRequestTimeoutMs, resolveApiConfig } from './platform-readiness.ts'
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

function dueHistory(scope: ProjectHistoryScope, at: Date) {
  return {
    ...scopeWhere(scope),
    deletedAt: { not: null },
    purgedAt: null,
    expiresAt: { lte: at },
  }
}

// purgedAt 为空时，清理人和更新时间标记在途释放。进程退出后，下一批可接手过期租约。
function availablePurge(at: Date) {
  const requestMs = platformRequestTimeoutMs(resolveApiConfig(process.env).platform)
  const stale = new Date(at.getTime() - requestMs - 5000)
  return { OR: [{ purgedByUserId: null }, { updatedAt: { lte: stale } }] }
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
      ...availablePurge(at),
      createdByUserId: actorId,
      deletedByUserId: actorId,
      references: { none: { state: 'active' } },
    },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: limit,
  }
}

export function purgeClaim(input: Parameters<ProjectHistoryStore['purgeExpired']>[0]) {
  const { record, purgedByUserId, automatic } = input
  const target = {
    ...dueHistory(input.scope, dateOfInput(input.purgedAt)),
    id: record.id,
    renderId: record.renderId,
    outputVersionId: record.outputVersionId,
    ...(automatic ? { createdByUserId: purgedByUserId, deletedByUserId: purgedByUserId } : {}),
    references: { none: { state: 'active' } },
  }
  const previous = dateOfInput(record.updatedAt)
  // 即使同毫秒重试，也不能让旧回执匹配新一轮领取。
  const claimedAt = new Date(Math.max(Date.now(), previous.getTime() + 1))
  const data = { purgedByUserId, updatedAt: claimedAt }
  const where = { ...target, ...availablePurge(claimedAt), updatedAt: previous }
  return { where, data, owned: { ...target, ...data } }
}

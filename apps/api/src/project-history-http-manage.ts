import type { AccessResult } from './access-policy.js'
import type { ProjectHistoryHttpScope, ProjectHistoryRoute } from './project-history-context.service.js'
import type { ProjectHistoryStore } from './project-history-store.js'
import { ProjectHistoryError } from './project-history/errors.js'
import {
  parseHistoryEmptyBody,
  parseHistoryPurgeBody,
  parseHistoryReferenceBody,
  parseHistoryTextId,
} from './project-history/input.js'
import { HISTORY_RETENTION_DAYS } from './project-history/rules.js'
import type { ProjectHistoryPurgeOutcome, ProjectHistoryRecord } from './project-history/types.js'
import { historyReferenceView } from './project-history/views.js'
import {
  activeReferenceCount,
  auditHistory,
  historyNotFound,
  historyOrThrow,
  historyScopeOf,
  invalidHistoryInput,
  type HistoryHttpDeps,
} from './project-history-http-support.js'

export function createHistoryReference(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  historyIdRaw: string,
  body: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'attach_project_history_reference', true, async (scope) => {
    const started = Date.now()
    const parsed = parseHistoryReferenceBody(body)
    if (!parsed) throw invalidHistoryInput()
    const id = parseHistoryTextId(historyIdRaw)
    if (!id) throw historyNotFound()
    const store = await deps.context.store()
    const historyScope = historyScopeOf(scope)
    const record = await historyOrThrow(store, historyScope, id)
    if (record.purgedAt !== null) {
      throw new ProjectHistoryError('HISTORY_PURGED', '该成片已到期清理')
    }
    if (record.deletedAt !== null) {
      throw new ProjectHistoryError(
        'HISTORY_DELETED_REFERENCE_FORBIDDEN',
        '该成片已从历史列表删除，请恢复后再使用，或选择其他参考片',
      )
    }
    const holderId = parsed.holderId ?? `history:${record.id}`
    const created = await store.createReference({
      scope: historyScope,
      historyId: record.id,
      holderId,
      createdByUserId: scope.userId,
      createdAt: new Date().toISOString(),
    })
    const references = await store.listReferences(historyScope, record.id)
    const referenceCount = activeReferenceCount(references)
    await auditHistory(deps, scope, {
      action: 'attach_project_history_reference',
      started,
      resourceId: record.id,
      body,
      summary: {
        historyId: record.id,
        versionNo: record.versionNo,
        referenceId: created.record.id,
        holderId,
        created: created.created,
        activeReferenceCount: referenceCount,
      },
    })
    return {
      status: created.created ? 201 : 200,
      body: {
        status: 'ok',
        created: created.created,
        reference: historyReferenceView(created.record),
        activeReferenceCount: referenceCount,
      },
    }
  })
}

export function releaseHistoryReference(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  historyIdRaw: string,
  referenceIdRaw: string,
  body: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'release_project_history_reference', true, async (scope) => {
    const started = Date.now()
    if (!parseHistoryEmptyBody(body)) throw invalidHistoryInput()
    const historyId = parseHistoryTextId(historyIdRaw)
    const referenceId = parseHistoryTextId(referenceIdRaw)
    if (!historyId || !referenceId) {
      throw new ProjectHistoryError('HISTORY_REFERENCE_NOT_FOUND', '引用记录不存在或无权访问')
    }
    const store = await deps.context.store()
    const historyScope = historyScopeOf(scope)
    await historyOrThrow(store, historyScope, historyId)
    const existing = await store.findReference(historyScope, historyId, referenceId)
    if (!existing) {
      throw new ProjectHistoryError('HISTORY_REFERENCE_NOT_FOUND', '引用记录不存在或无权访问')
    }
    const released = await store.releaseReference({
      scope: historyScope,
      historyId,
      referenceId,
      releasedByUserId: scope.userId,
      releasedAt: new Date().toISOString(),
    })
    if (!released) {
      throw new ProjectHistoryError('HISTORY_REFERENCE_NOT_FOUND', '引用记录不存在或无权访问')
    }
    const references = await store.listReferences(historyScope, historyId)
    const referenceCount = activeReferenceCount(references)
    await auditHistory(deps, scope, {
      action: 'release_project_history_reference',
      started,
      resourceId: historyId,
      body,
      summary: { historyId, referenceId, holderId: released.holderId, activeReferenceCount: referenceCount },
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        created: false,
        reference: historyReferenceView(released),
        activeReferenceCount: referenceCount,
      },
    }
  })
}

async function purgeOne(
  deps: HistoryHttpDeps,
  scope: ProjectHistoryHttpScope,
  store: ProjectHistoryStore,
  record: ProjectHistoryRecord,
  now: string,
): Promise<ProjectHistoryPurgeOutcome> {
  const historyScope = historyScopeOf(scope)
  const references = await store.listReferences(historyScope, record.id)
  const referenceCount = activeReferenceCount(references)
  const holdId = `animation:${record.renderId}`
  const base = { historyId: record.id, versionNo: record.versionNo, title: record.title, holdId }
  if (referenceCount > 0) {
    return { ...base, outcome: 'protected', activeReferenceCount: referenceCount, reason: null }
  }
  try {
    await deps.platform.releaseOutputHold(deps.platform.callerOf(scope), record.outputVersionId, holdId)
  } catch (error) {
    return {
      ...base,
      outcome: 'failed',
      activeReferenceCount: referenceCount,
      reason: error instanceof Error ? error.message : '释放对象持有失败',
    }
  }
  const purged = await store.markPurged({
    scope: historyScope,
    historyId: record.id,
    purgedByUserId: scope.userId,
    purgedAt: now,
  })
  if (!purged) {
    return { ...base, outcome: 'failed', activeReferenceCount: referenceCount, reason: '历史记录不存在' }
  }
  return { ...base, outcome: 'purged', activeReferenceCount: referenceCount, reason: null }
}

export function purgeHistory(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  body: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'purge_project_history', true, async (scope) => {
    const started = Date.now()
    const parsed = parseHistoryPurgeBody(body)
    const now = new Date().toISOString()
    const store = await deps.context.store()
    const historyScope = historyScopeOf(scope)
    const due = await store.listDueForPurge(historyScope, now, parsed.limit)
    const outcomes: ProjectHistoryPurgeOutcome[] = []
    for (const record of due) outcomes.push(await purgeOne(deps, scope, store, record, now))
    const purged = outcomes.filter((entry) => entry.outcome === 'purged')
    const protectedEntries = outcomes.filter((entry) => entry.outcome === 'protected')
    const failed = outcomes.filter((entry) => entry.outcome === 'failed')
    await auditHistory(deps, scope, {
      action: 'purge_project_history',
      started,
      resourceId: 'maintenance',
      body,
      summary: {
        now,
        examined: due.length,
        purgedCount: purged.length,
        protectedCount: protectedEntries.length,
        failedCount: failed.length,
        purgedIds: purged.map((entry) => entry.historyId),
        protectedIds: protectedEntries.map((entry) => entry.historyId),
      },
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        now,
        retentionDays: HISTORY_RETENTION_DAYS,
        examined: due.length,
        purged,
        protected: protectedEntries,
        failed,
        outcomes,
      },
    }
  })
}

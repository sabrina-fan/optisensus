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
      expectedUpdatedAt: record.updatedAt,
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
  batch: { now: string; automatic: boolean },
): Promise<ProjectHistoryPurgeOutcome> {
  const historyScope = historyScopeOf(scope)
  const references = await store.listReferences(historyScope, record.id)
  const referenceCount = activeReferenceCount(references)
  const holdId = `animation:${record.renderId}`
  const base = { historyId: record.id, versionNo: record.versionNo, title: record.title, holdId }
  if (referenceCount > 0) {
    return { ...base, outcome: 'protected', activeReferenceCount: referenceCount, reason: null }
  }
  const result = await store.purgeExpired({
    scope: historyScope,
    record,
    automatic: batch.automatic,
    purgedByUserId: scope.userId,
    purgedAt: batch.now,
    release: () =>
      deps.platform.releaseOutputHold(deps.platform.callerOf(scope), record.outputVersionId, holdId),
  })
  if (result !== 'purged') {
    const reason = result === 'failed' ? '释放对象持有失败' : '历史记录已变更'
    return { ...base, outcome: 'failed', activeReferenceCount: referenceCount, reason }
  }
  return { ...base, outcome: 'purged', activeReferenceCount: referenceCount, reason: null }
}

export function purgeHistory(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  body: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'purge_project_history', true, (scope) =>
    runPurge(deps, scope, parseHistoryPurgeBody(body).limit, body),
  )
}

const LIST_PURGE_LIMIT = 3
const LIST_PURGE_WAIT_MS = 500

export async function maintainHistoryOnList(deps: HistoryHttpDeps, scope: ProjectHistoryHttpScope) {
  if (!scope.canWrite) return
  // 快速释放仍反映在本次列表中。慢回执由已领取的批次继续处理，不延长列表等待。
  const batch = runPurge(deps, scope, LIST_PURGE_LIMIT, undefined, scope.userId)
  let timer: NodeJS.Timeout | undefined
  const budget = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, LIST_PURGE_WAIT_MS)
  })
  try {
    await Promise.race([batch, budget])
  } finally {
    clearTimeout(timer)
  }
}

async function runPurge(
  deps: HistoryHttpDeps,
  scope: ProjectHistoryHttpScope,
  limit: number,
  body: unknown,
  actorId?: string,
) {
  const started = Date.now()
  const now = new Date().toISOString()
  const store = await deps.context.store()
  const historyScope = historyScopeOf(scope)
  const due = await store.listDueForPurge(historyScope, now, limit, actorId)

  const batch = { now, automatic: actorId !== undefined }
  const outcomes: ProjectHistoryPurgeOutcome[] = []
  for (const record of due) {
    if (batch.automatic && Date.now() - started >= LIST_PURGE_WAIT_MS) break
    outcomes.push(await purgeOne(deps, scope, store, record, batch))
  }
  const purged = outcomes.filter((entry) => entry.outcome === 'purged')
  const protectedEntries = outcomes.filter((entry) => entry.outcome === 'protected')
  const failed = outcomes.filter((entry) => entry.outcome === 'failed')
  if (!batch.automatic || outcomes.length)
    await auditHistory(deps, scope, {
      action: 'purge_project_history',
      started,
      resourceId: batch.automatic ? 'history-list' : 'maintenance',
      body,
      summary: {
        now,
        examined: outcomes.length,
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
      examined: outcomes.length,
      purged,
      protected: protectedEntries,
      failed,
      outcomes,
    },
  }
}

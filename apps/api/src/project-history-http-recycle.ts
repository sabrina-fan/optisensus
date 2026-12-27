import type { AccessResult } from './access-policy.js'
import type { ProjectHistoryHttpScope, ProjectHistoryRoute } from './project-history-context.service.js'
import type { ProjectHistoryStore } from './project-history-store.js'
import { ProjectHistoryError } from './project-history/errors.js'
import {
  parseHistoryEmptyBody,
  parseHistoryRecycleBody,
  parseHistoryTextId,
} from './project-history/input.js'
import { historyDigestMatches, historyIsRestorable, historyRetentionExpiry } from './project-history/rules.js'
import type { ProjectHistoryRecord, ProjectHistoryScope } from './project-history/types.js'
import {
  auditHistory,
  fetchHistoryOutput,
  historyDetailOf,
  historyNotFound,
  historyOrThrow,
  historyScopeOf,
  invalidHistoryInput,
  sha256Hex,
  type HistoryHttpDeps,
} from './project-history-http-support.js'

type DigestPair = {
  original: { sha256: string; byteSize: number }
  actual: { sha256: string; byteSize: number }
}

async function recycleOnce(
  store: ProjectHistoryStore,
  scope: ProjectHistoryScope,
  record: ProjectHistoryRecord,
  userId: string,
): Promise<ProjectHistoryRecord> {
  if (record.deletedAt !== null) return record
  const deletedAt = new Date().toISOString()
  const saved = await store.recycleHistory({
    scope,
    historyId: record.id,
    deletedByUserId: userId,
    deletedAt,
    expiresAt: historyRetentionExpiry(deletedAt),
  })
  if (!saved) throw historyNotFound()
  return saved
}

export function recycleHistory(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  historyIdRaw: string,
  body: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'recycle_project_history', true, async (scope) => {
    const started = Date.now()
    const parsed = parseHistoryRecycleBody(body)
    if (!parsed) throw invalidHistoryInput()
    const id = parseHistoryTextId(historyIdRaw)
    if (!id) throw historyNotFound()
    const store = await deps.context.store()
    const historyScope = historyScopeOf(scope)
    const record = await historyOrThrow(store, historyScope, id)
    if (record.purgedAt !== null) {
      throw new ProjectHistoryError('HISTORY_PURGED', '该成片已到期清理')
    }
    if (!parsed.confirmed) {
      throw new ProjectHistoryError('HISTORY_CONFIRMATION_REQUIRED', '删除必须明确确认后才能移入回收区')
    }
    const current = await recycleOnce(store, historyScope, record, scope.userId)
    await auditHistory(deps, scope, {
      action: 'recycle_project_history',
      started,
      resourceId: current.id,
      body,
      summary: {
        historyId: current.id,
        versionNo: current.versionNo,
        deletedAt: current.deletedAt,
        expiresAt: current.expiresAt,
        revokedAccessLinks: true,
      },
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        history: await historyDetailOf(store, historyScope, current, new Date()),
        recycle: {
          historyId: current.id,
          deletedAt: current.deletedAt,
          expiresAt: current.expiresAt,
        },
      },
    }
  })
}

async function verifyRestoreDigest(
  deps: HistoryHttpDeps,
  scope: ProjectHistoryHttpScope,
  record: ProjectHistoryRecord,
): Promise<DigestPair> {
  const bytes = await fetchHistoryOutput(deps.platform, scope, record)
  const actual = { sha256: sha256Hex(bytes), byteSize: bytes.length }
  const original = { sha256: record.outputSha256, byteSize: record.outputBytes }
  if (!historyDigestMatches(original, actual)) {
    throw new ProjectHistoryError('HISTORY_DIGEST_MISMATCH', '恢复前摘要比对失败，原片与历史记录不一致')
  }
  return { original, actual }
}

async function unchangedRestore(
  store: ProjectHistoryStore,
  scope: ProjectHistoryScope,
  record: ProjectHistoryRecord,
): Promise<AccessResult> {
  return {
    status: 200,
    body: {
      status: 'ok',
      restored: false,
      digestVerification: null,
      history: await historyDetailOf(store, scope, record, new Date()),
    },
  }
}

async function restoredResult(
  store: ProjectHistoryStore,
  scope: ProjectHistoryScope,
  saved: ProjectHistoryRecord,
  pair: DigestPair,
): Promise<AccessResult> {
  return {
    status: 200,
    body: {
      status: 'ok',
      restored: true,
      digestVerification: {
        originalSha256: pair.original.sha256,
        verifiedSha256: pair.actual.sha256,
        originalBytes: pair.original.byteSize,
        verifiedBytes: pair.actual.byteSize,
        matched: true,
      },
      history: await historyDetailOf(store, scope, saved, new Date()),
    },
  }
}

function restoreNeedsWrite(record: ProjectHistoryRecord): boolean {
  if (record.purgedAt !== null) throw new ProjectHistoryError('HISTORY_PURGED', '该成片已到期清理')
  if (record.deletedAt === null) return false
  const restorable = historyIsRestorable(
    { deletedAt: record.deletedAt, expiresAt: record.expiresAt, purgedAt: record.purgedAt },
    new Date(),
  )
  if (!restorable) throw new ProjectHistoryError('HISTORY_EXPIRED', '该成片已超过恢复期限')
  return true
}

async function unchangedAfterRestoreRace(
  store: ProjectHistoryStore,
  scope: ProjectHistoryScope,
  saved: ProjectHistoryRecord | null,
): Promise<AccessResult> {
  if (!saved) throw historyNotFound()
  if (saved.purgedAt !== null) throw new ProjectHistoryError('HISTORY_PURGED', '该成片已到期清理')
  if (saved.deletedAt === null) return unchangedRestore(store, scope, saved)
  const restorable = historyIsRestorable(
    { deletedAt: saved.deletedAt, expiresAt: saved.expiresAt, purgedAt: saved.purgedAt },
    new Date(),
  )
  if (!restorable) throw new ProjectHistoryError('HISTORY_EXPIRED', '该成片已超过恢复期限')
  throw new ProjectHistoryError('HISTORY_RESTORE_CONFLICT', '历史版本状态已变化，请刷新后重试')
}

function restoredRecordOrThrow(saved: ProjectHistoryRecord | null): ProjectHistoryRecord {
  if (!saved) throw historyNotFound()
  if (saved.purgedAt !== null) throw new ProjectHistoryError('HISTORY_PURGED', '该成片已到期清理')
  if (saved.deletedAt !== null) throw new ProjectHistoryError('HISTORY_EXPIRED', '该成片已超过恢复期限')
  return saved
}

export function restoreHistory(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  historyIdRaw: string,
  body: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'restore_project_history', true, async (scope) => {
    const started = Date.now()
    if (!parseHistoryEmptyBody(body)) throw invalidHistoryInput()
    const id = parseHistoryTextId(historyIdRaw)
    if (!id) throw historyNotFound()
    const store = await deps.context.store()
    const historyScope = historyScopeOf(scope)
    const record = await historyOrThrow(store, historyScope, id)
    if (!restoreNeedsWrite(record)) return unchangedRestore(store, historyScope, record)
    const pair = await verifyRestoreDigest(deps, scope, record)
    const restoration = await store.restoreHistory({
      scope: historyScope,
      historyId: record.id,
      expectedUpdatedAt: record.updatedAt,
      restoredByUserId: scope.userId,
      restoredAt: new Date().toISOString(),
    })
    if (!restoration.changed) {
      return unchangedAfterRestoreRace(store, historyScope, restoration.record)
    }
    const saved = restoredRecordOrThrow(restoration.record)
    await auditHistory(deps, scope, {
      action: 'restore_project_history',
      started,
      resourceId: saved.id,
      body,
      summary: {
        historyId: saved.id,
        versionNo: saved.versionNo,
        originalSha256: pair.original.sha256,
        verifiedSha256: pair.actual.sha256,
        matched: true,
      },
    })
    return restoredResult(store, historyScope, saved, pair)
  })
}

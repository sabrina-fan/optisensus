import { maintainHistoryOnList } from './project-history-http-manage.js'
import type { AccessResult } from './access-policy.js'
import type { ProjectHistoryHttpScope, ProjectHistoryRoute } from './project-history-context.service.js'
import type { ProjectHistoryStore } from './project-history-store.js'
import { ProjectHistoryError } from './project-history/errors.js'
import { parseHistoryAccessBody, parseHistoryListQuery, parseHistoryTextId } from './project-history/input.js'
import { HISTORY_RETENTION_DAYS, historyAccessState, historyMatchesQuery } from './project-history/rules.js'
import type { ProjectHistoryRecord } from './project-history/types.js'
import { historyAccessGrantView, historyEntryView } from './project-history/views.js'
import {
  auditHistory,
  fetchVerifiedHistoryOutput,
  historyAccessGrantTtlSeconds,
  historyDetailBody,
  historyDisposition,
  historyNotFound,
  historyOrThrow,
  historyScopeOf,
  sha256Hex,
  invalidHistoryInput,
  type HistoryHttpDeps,
} from './project-history-http-support.js'

type VerifiedGrant = {
  history: ProjectHistoryRecord
  grantId: string
  purpose: 'preview' | 'download'
  expiresAt: string
}

export function listHistory(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  rawQuery: Record<string, unknown>,
): Promise<AccessResult> {
  return deps.context.run(route, 'read_project_history', false, async (scope) => {
    const parsed = parseHistoryListQuery(rawQuery)
    if (!parsed) throw invalidHistoryInput()
    const store = await deps.context.store()
    const historyScope = historyScopeOf(scope)
    await maintainHistoryOnList(deps, scope)
    const records = await store.listHistories(historyScope, { deleted: parsed.deleted })
    const counts = await store.countActiveReferencesByHistory(historyScope)
    const now = new Date()
    const filtered = records
      .filter((record) => historyMatchesQuery(record, parsed.query, parsed.version))
      .map((record) => ({ ...record, activeReferenceCount: counts.get(record.id) ?? 0 }))
    const entries = filtered
      .slice(parsed.offset, parsed.offset + parsed.limit)
      .map((entry) => historyEntryView(entry, now))
    if (entries.length && !parsed.deleted) {
      const metadata = await store.textMetadata(
        historyScope,
        scope.userId,
        entries.map((entry) => String(entry.historyId)),
      )
      const index = new Map(metadata.map((item) => [item.id, item]))
      for (const entry of entries) {
        const meta = index.get(String(entry.historyId))
        if (meta) entry.fullText = { type: 'subtitle-srt', length: meta.length, sha256: meta.sha256 }
      }
    }
    const nextOffset =
      parsed.offset + entries.length < filtered.length ? parsed.offset + entries.length : null
    return {
      status: 200,
      body: {
        status: 'ok',
        history: {
          retentionDays: HISTORY_RETENTION_DAYS,
          deleted: parsed.deleted,
          query: parsed.query,
          version: parsed.version ?? null,
          total: filtered.length,
          offset: parsed.offset,
          nextOffset,
          entries,
        },
      },
    }
  })
}

export function detailHistory(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  historyId: string,
): Promise<AccessResult> {
  return deps.context.run(route, 'read_project_history_detail', false, async (scope) => {
    const id = parseHistoryTextId(historyId)
    if (!id) throw historyNotFound()
    const store = await deps.context.store()
    const record = await historyOrThrow(store, historyScopeOf(scope), id)
    return { status: 200, body: await historyDetailBody(store, scope, record) }
  })
}

function accessPathOf(scope: ProjectHistoryHttpScope, grantId: string): string {
  return `/workbench/workspaces/${encodeURIComponent(scope.workspaceId)}/workbenches/cy/projects/${encodeURIComponent(scope.projectId)}/history/access/${grantId}`
}

export function createHistoryAccess(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  historyId: string,
  body: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'create_project_history_access', false, async (scope) => {
    const started = Date.now()
    const parsed = parseHistoryAccessBody(body)
    if (!parsed) throw invalidHistoryInput()
    const id = parseHistoryTextId(historyId)
    if (!id) throw historyNotFound()
    const store = await deps.context.store()
    const historyScope = historyScopeOf(scope)
    const record = await historyOrThrow(store, historyScope, id)
    if (record.purgedAt !== null) {
      throw new ProjectHistoryError('HISTORY_ACCESS_PURGED', '该成片已到期清理，无法访问')
    }
    if (record.deletedAt !== null) {
      throw new ProjectHistoryError('HISTORY_ACCESS_RECYCLED', '该成片已移入回收区，请恢复后再访问')
    }
    const ttl = historyAccessGrantTtlSeconds()
    const created = new Date()
    const grant = await store.createAccessGrant({
      expectedUpdatedAt: record.updatedAt,
      scope: historyScope,
      historyId: record.id,
      purpose: parsed.purpose,
      expiresAt: new Date(created.getTime() + ttl * 1000).toISOString(),
      createdByUserId: scope.userId,
      createdAt: created.toISOString(),
    })
    const base = accessPathOf(scope, grant.id)
    const view = historyAccessGrantView({
      grant,
      historyId: record.id,
      versionNo: record.versionNo,
      fileName: record.fileName,
      outputSha256: record.outputSha256,
      outputBytes: record.outputBytes,
      url: `/api${base}`,
      apiPath: `/v1${base}`,
      expiresInSeconds: ttl,
    })
    await auditHistory(deps, scope, {
      action: 'create_project_history_access',
      started,
      resourceId: record.id,
      body,
      summary: {
        historyId: record.id,
        versionNo: record.versionNo,
        grantId: grant.id,
        purpose: grant.purpose,
        expiresAt: grant.expiresAt,
      },
    })
    return { status: 201, body: { status: 'ok', access: view } }
  })
}

async function requireGrant(
  store: ProjectHistoryStore,
  scope: ProjectHistoryHttpScope,
  grantId: string,
): Promise<VerifiedGrant> {
  const grant = await store.findAccessGrant(historyScopeOf(scope), grantId)
  if (!grant) throw new ProjectHistoryError('HISTORY_GRANT_NOT_FOUND', '访问链接不存在或无权访问')
  const history = await store.findHistory(historyScopeOf(scope), grant.historyId)
  if (!history) throw new ProjectHistoryError('HISTORY_GRANT_NOT_FOUND', '访问链接不存在或无权访问')
  const state = historyAccessState(
    { expiresAt: grant.expiresAt, revokedAt: grant.revokedAt },
    { deletedAt: history.deletedAt, expiresAt: history.expiresAt, purgedAt: history.purgedAt },
    new Date(),
  )
  throwIfGrantUnavailable(state)
  return { history, grantId: grant.id, purpose: grant.purpose, expiresAt: grant.expiresAt }
}

function throwIfGrantUnavailable(state: string): void {
  if (state === 'purged') {
    throw new ProjectHistoryError('HISTORY_ACCESS_PURGED', '该成片已到期清理，无法访问')
  }
  if (state === 'recycled') {
    throw new ProjectHistoryError('HISTORY_ACCESS_RECYCLED', '该成片已移入回收区，请恢复后再访问')
  }
  if (state === 'revoked') {
    throw new ProjectHistoryError('HISTORY_ACCESS_REVOKED', '访问链接已撤销，请重新获取')
  }
  if (state === 'expired') {
    throw new ProjectHistoryError('HISTORY_ACCESS_EXPIRED', '访问链接已过期，请重新获取')
  }
}

export function readHistoryAccess(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  grantIdRaw: string,
): Promise<AccessResult> {
  return deps.context.run(route, 'read_project_history_output', false, async (scope) => {
    const started = Date.now()
    const grantId = parseHistoryTextId(grantIdRaw)
    if (!grantId) throw new ProjectHistoryError('HISTORY_GRANT_NOT_FOUND', '访问链接不存在或无权访问')
    const store = await deps.context.store()
    const grant = await requireGrant(store, scope, grantId)
    const { bytes, actual } = await fetchVerifiedHistoryOutput(deps, scope, grant.history)
    await auditHistory(deps, scope, {
      action: 'read_project_history_output',
      started,
      resourceId: grant.history.id,
      summary: {
        historyId: grant.history.id,
        versionNo: grant.history.versionNo,
        grantId: grant.grantId,
        purpose: grant.purpose,
        outputSha256: actual.sha256,
        outputBytes: actual.byteSize,
      },
    })
    return {
      status: 200,
      contentType: 'video/mp4',
      body: bytes,
      headers: {
        'Content-Disposition': historyDisposition(grant.purpose, grant.history.fileName),
        'Content-Length': String(bytes.length),
        'X-Content-SHA256': actual.sha256,
        'X-History-Access-Expires-At': grant.expiresAt,
        'Cache-Control': 'no-store',
      },
    }
  })
}

function textPart(value: string, part: unknown) {
  // 每段最多 32000 个码点，即使 JSON 全部转义也低于 Web 代理的 256 KiB。
  const points = Array.from(value)
  const size = 32000
  const parts = part === undefined ? 1 : Math.ceil(points.length / size)
  if (part !== undefined && (typeof part !== 'string' || !/^[0-3]$/u.test(part) || Number(part) >= parts))
    throw invalidHistoryInput()
  const index = Number(part ?? 0)
  const text = part === undefined ? value : points.slice(index * size, (index + 1) * size).join('')
  return { text, part: index, parts }
}
function validVersion(version: string) {
  return /^[1-9]\d{0,9}$/u.test(version) && Number(version) <= 2147483647
}
export function readHistoryText(
  deps: HistoryHttpDeps,
  route: ProjectHistoryRoute,
  id: string,
  version: string,
  part: unknown,
): Promise<AccessResult> {
  return deps.context.run(route, 'read_history_text', false, async (scope) => {
    const started = Date.now()
    if (!parseHistoryTextId(id) || !validVersion(version)) throw historyNotFound()
    const store = await deps.context.store()
    const [snapshot] = await store.readText(historyScopeOf(scope), scope.userId, id, Number(version))
    if (!snapshot) throw historyNotFound()
    if (snapshot.length > 120000)
      throw new ProjectHistoryError('HISTORY_TEXT_TOO_LONG', '正文超过 120000 字上限，无法展开。')
    if (!snapshot.text) throw new ProjectHistoryError('HISTORY_TEXT_MISSING', '此版本未保存正文，不可恢复。')
    if (
      Array.from(snapshot.text).length !== snapshot.length ||
      sha256Hex(Buffer.from(snapshot.text)) !== snapshot.sha256
    )
      throw new ProjectHistoryError('HISTORY_DIGEST_MISMATCH', '正文完整性校验失败。')
    const versionNo = Number(version)
    const segment = textPart(snapshot.text, part)
    await auditHistory(deps, scope, {
      action: 'read_history_text',
      resourceId: id,
      started,
      summary: { versionNo },
    })
    return {
      status: 200,
      body: {
        status: 'ok',
        historyId: id,
        versionNo,
        type: 'subtitle-srt',
        length: snapshot.length,
        sha256: snapshot.sha256,
        ...segment,
      },
    }
  })
}

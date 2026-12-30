import { asRecord, type JsonRecord } from './identity-client.ts'
import { imageCreationProjectBase, requestImageJson } from './image-creation-http.ts'
import { triggerBrowserDownload } from './delivery-download.ts'

export type HistoryKind = 'image' | 'video'
export type HistoryView = 'normal' | 'hidden' | 'trash'
export type HistoryAction = 'hide' | 'unhide' | 'trash' | 'restore'
export type HistoryScope = {
  accountId: string
  workspaceId: string
  projectId: string
  kind: HistoryKind
}
export type HistoryOutput = {
  assetId: string
  versionId: string
  fileName: string
  contentType: string
  byteSize: number
}
export type HistoryItem = {
  id: string
  version: number
  mine: boolean
  createdAt: string
  model: string
  state: 'succeeded' | 'failed' | 'cancelled' | 'pending'
  protectedReason: 'pending' | 'referenced' | null
  trashedAt: string | null
  reviewAfter: string | null
  outputs: HistoryOutput[]
}

export class HistoryFailure extends Error {
  constructor(status: number) {
    super('无法核对生成历史')
    this.status = status
  }
  readonly status: number
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new HistoryFailure(0)
}

function text(value: unknown): string {
  requireValid(typeof value === 'string' && value.trim())
  return value
}
function segment(value: unknown) {
  const part = text(value)
  requireValid(part !== '.' && part !== '..')
  return encodeURIComponent(part)
}
function date(value: unknown) {
  const iso = text(value)
  requireValid(Number.isFinite(Date.parse(iso)))
  return iso
}
function output(raw: unknown, kind: HistoryKind): HistoryOutput {
  const row = asRecord(raw)
  requireValid(
    row && typeof row.byteSize === 'number' && Number.isSafeInteger(row.byteSize) && row.byteSize >= 0,
  )
  const contentType = text(row.contentType)
  requireValid(contentType.startsWith(kind + '/'))
  return {
    assetId: text(row.assetId),
    versionId: text(row.versionId),
    fileName: text(row.fileName),
    contentType,
    byteSize: row.byteSize,
  }
}

function stateOf(value: unknown) {
  requireValid(value === 'succeeded' || value === 'failed' || value === 'cancelled' || value === 'pending')
  return value
}

function item(raw: unknown, kind: HistoryKind): HistoryItem {
  const row = asRecord(raw)
  requireValid(row && typeof row.mine === 'boolean' && Array.isArray(row.outputs))
  const { version, state, protectedReason } = row
  requireValid(typeof version === 'number' && Number.isSafeInteger(version) && version > 0)
  requireValid(protectedReason === null || protectedReason === 'referenced' || protectedReason === 'pending')
  return {
    id: text(row.id),
    version,
    mine: row.mine,
    state: stateOf(state),
    protectedReason,
    createdAt: date(row.createdAt),
    model: text(row.model),
    trashedAt: row.trashedAt === null ? null : date(row.trashedAt),
    reviewAfter: row.reviewAfter === null ? null : date(row.reviewAfter),
    outputs: row.outputs.map((entry) => output(entry, kind)),
  }
}

function path(scope: HistoryScope) {
  return imageCreationProjectBase(scope.workspaceId, scope.projectId) + '/generation-history'
}

async function request(url: string, signal: AbortSignal, body?: unknown): Promise<JsonRecord> {
  const init =
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  const result = await requestImageJson(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  signal.throwIfAborted()
  if (!result.ok) throw new HistoryFailure(result.status ?? 0)
  requireValid(result.status === 200 || (url.endsWith('/read-grants') && result.status === 201))
  requireValid(result.payload.status === 'ok')
  return result.payload
}

async function verifyAccount(scope: HistoryScope, signal: AbortSignal) {
  const session = await request('/api/workbench', signal)
  if (asRecord(session.user)?.id !== scope.accountId) throw new HistoryFailure(403)
}

async function visibility(scope: HistoryScope, ids: string[], signal: AbortSignal) {
  const excluded = new Set<string>()
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100)
    const result = await request(path(scope) + '/visibility', signal, { kind: scope.kind, ids: batch })
    requireValid(Array.isArray(result.excludedIds))
    for (const id of result.excludedIds) {
      requireValid(typeof id === 'string' && batch.includes(id))
      excluded.add(id)
    }
  }
  return excluded
}

function belongs(row: HistoryItem, view: HistoryView) {
  if (view === 'trash') return row.trashedAt !== null && row.reviewAfter !== null
  return !row.trashedAt && (view === 'normal' || row.mine)
}

function parsePage(payload: JsonRecord, kind: HistoryKind, view: HistoryView, cursor: string | null) {
  const { items, canManage, nextCursor } = payload
  requireValid(typeof canManage === 'boolean' && Array.isArray(items) && items.length <= 50)
  requireValid(nextCursor === null || typeof nextCursor === 'string')
  if (nextCursor !== null) requireValid(text(nextCursor) !== cursor)
  if (view === 'trash' && !canManage) throw new HistoryFailure(403)
  const rows = items.map((raw) => item(raw, kind))
  requireValid(new Set(rows.map((row) => row.id)).size === rows.length)
  return { rows, canManage, nextCursor }
}

export type HistoryPage = Awaited<ReturnType<typeof loadHistory>>

export async function loadHistory(
  scope: HistoryScope,
  view: HistoryView,
  cursor: string | null,
  localIds: string[],
  signal: AbortSignal,
) {
  await verifyAccount(scope, signal)
  const query = new URLSearchParams({ kind: scope.kind, view })
  if (cursor !== null) query.set('cursor', cursor)
  const payload = await request(path(scope) + '?' + query, signal)
  const { rows, canManage, nextCursor } = parsePage(payload, scope.kind, view, cursor)
  // 列表可能滞后，普通页和本机缓存以同一轮可见性结果为准。
  const ids = new Set(localIds)
  if (view === 'normal') for (const row of rows) ids.add(row.id)
  const excluded = await visibility(scope, [...ids], signal)
  const displayed = rows.filter((row) => belongs(row, view) && (view !== 'normal' || !excluded.has(row.id)))
  // 本机原单只能归当前账号。服务端明确标为他人或回收时，不得恢复旧缓存。
  const foreign = new Set(rows.filter((row) => !row.mine).map((row) => row.id))
  for (const row of rows) if (row.trashedAt) excluded.add(row.id)
  await verifyAccount(scope, signal)
  return {
    canManage,
    nextCursor,
    excluded,
    foreign,
    items: displayed,
  }
}

export async function changeHistory(
  scope: HistoryScope,
  action: HistoryAction,
  rows: HistoryItem[],
  signal: AbortSignal,
) {
  requireValid(rows.length > 0 && rows.length <= 50)
  const items = rows.map(({ id, version }) => ({ id, version }))
  await verifyAccount(scope, signal)
  await request(path(scope), signal, { kind: scope.kind, action, items })
}

function transferUrl(data: JsonRecord, file: HistoryOutput) {
  const grant = asRecord(data.grant)
  requireValid(grant?.purpose === 'transfer' && grant.method === 'GET' && grant.versionId === file.versionId)
  requireValid(grant.assetId === undefined || grant.assetId === file.assetId)
  const expires = Date.parse(text(grant.expiresAt))
  requireValid(expires > Date.now())
  const url = new URL(text(grant.url), location.origin)
  requireValid(!url.username && !url.password)
  requireValid(
    url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)),
  )
  return { url, expires }
}

async function verifyVisible(scope: HistoryScope, row: HistoryItem, signal: AbortSignal) {
  await verifyAccount(scope, signal)
  const excluded = await visibility(scope, [row.id], signal)
  if (excluded.has(row.id)) throw new HistoryFailure(409)
}

export async function downloadHistory(
  scope: HistoryScope,
  row: HistoryItem,
  file: HistoryOutput,
  signal: AbortSignal,
) {
  await verifyVisible(scope, row, signal)
  const base = imageCreationProjectBase(scope.workspaceId, scope.projectId)
  const url =
    base + '/assets/' + segment(file.assetId) + '/versions/' + segment(file.versionId) + '/read-grants'
  const result = await request(url, signal, { purpose: 'transfer' })
  const { url: source, expires } = transferUrl(result, file)
  const response = await fetch(source, {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  })
  if (!response.ok) throw new HistoryFailure(response.status)
  const blob = await response.blob()
  requireValid(blob.size === file.byteSize && blob.type.split(';')[0] === file.contentType)
  await verifyVisible(scope, row, signal)
  signal.throwIfAborted()
  requireValid(expires > Date.now())
  const objectUrl = URL.createObjectURL(blob)
  triggerBrowserDownload(objectUrl, file.fileName)
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
}

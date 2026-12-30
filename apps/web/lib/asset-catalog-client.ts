import { request, catalogPath } from './asset-catalog-transport.ts'
import { asRecord, type JsonRecord } from './identity-client.ts'
import type { WorkbenchKind } from './workbench-model.ts'
import type {
  CatalogEntry,
  CatalogList,
  PublishInput,
  CatalogScope,
  SaveInput,
} from './asset-catalog-types.ts'

const labels = { text: '文字', image: '图片', audio: '音频', video: '视频', model: '模型' }
export function describeEntry(entry: CatalogEntry) {
  return [labels[entry.kind], entry.category, ...entry.tags].filter(Boolean).join(' · ')
}
function isEntry(value: unknown): value is CatalogEntry {
  const item = asRecord(value)
  return (
    !!item &&
    typeof item.id === 'string' &&
    !!item.id &&
    typeof item.title === 'string' &&
    typeof item.kind === 'string' &&
    Object.hasOwn(labels, item.kind) &&
    typeof item.source === 'string' &&
    ['ic', 'cy', 'jm'].includes(item.source) &&
    validRights(item) &&
    validContent(item)
  )
}
function parseList(body: JsonRecord): CatalogList | undefined {
  const { entries } = body
  const stats = asRecord(body.preflight)
  if (!Array.isArray(entries) || !entries.every(isEntry) || !stats) return
  const { entries: count, versions, holds, unresolved } = stats
  if (
    typeof count !== 'number' ||
    typeof versions !== 'number' ||
    typeof holds !== 'number' ||
    typeof unresolved !== 'number' ||
    ![count, versions, holds, unresolved].every((n) => Number.isSafeInteger(n) && n >= 0)
  )
    return
  return { entries, preflight: { entries: count, versions, holds, unresolved } }
}
export function list(
  workspaceId: string,
  workbench: WorkbenchKind,
  signal: AbortSignal,
  scope: 'private' | 'public' = 'private',
) {
  if (scope === 'private') return request(catalogPath(workspaceId, workbench), signal, parseList)
  return request<CatalogList>(catalogPath(workspaceId, workbench) + '?scope=public', signal, (body) =>
    Array.isArray(body.entries) && body.entries.every(isEntry) ? { entries: body.entries } : undefined,
  )
}
export function detail(workspaceId: string, workbench: WorkbenchKind, id: string, signal: AbortSignal) {
  return request(catalogPath(workspaceId, workbench) + '/' + encodeURIComponent(id), signal, (body) =>
    isEntry(body.entry) && body.entry.id === id ? body.entry : undefined,
  )
}

function validContent(item: JsonRecord) {
  return (
    (item.category === null || typeof item.category === 'string') &&
    Array.isArray(item.tags) &&
    item.tags.every((tag) => typeof tag === 'string') &&
    (item.kind === 'text' ? textContent(item) : typeof item.version === 'string' && item.content === null)
  )
}

export function save(scope: CatalogScope, input: SaveInput, signal: AbortSignal) {
  return request(
    catalogPath(scope.workspaceId, scope.workbench) + '/entries',
    signal,
    (body) => (isEntry(body.entry) ? body.entry : undefined),
    input,
  )
}
function actionPath(scope: CatalogScope, id: string) {
  return catalogPath(scope.workspaceId, scope.workbench) + '/' + encodeURIComponent(id)
}
export function remove(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) {
  return request(actionPath(scope, id) + '/remove', signal, (body) => (body.id === id ? id : undefined), {
    requestId,
  })
}
export function select(
  scope: CatalogScope,
  id: string,
  projectId: string,
  requestId: string,
  signal: AbortSignal,
) {
  return request(
    actionPath(scope, id) + '/select',
    signal,
    (body) =>
      typeof body.assetId === 'string' && typeof body.version === 'string'
        ? { assetId: body.assetId, version: body.version }
        : undefined,
    { projectId, requestId, purpose: 'reference' },
  )
}
export function filterEntries(entries: CatalogEntry[], query: string) {
  const text = query.trim().toLowerCase()
  return entries.filter((item) =>
    [item.title, item.content, item.category, ...item.tags].some((part) =>
      part?.toLowerCase().includes(text),
    ),
  )
}
export function sourceLabel(item: CatalogEntry) {
  if (item.unavailable) return '发布已撤回'
  if (item.public || item.favorite) return '平台公共库 · ' + (item.sourceLabel ?? '已发布')
  return { ic: '无限画布', cy: 'CY·Studio', jm: '即梦' }[item.source] + ' · 仅自己可见'
}
export function createIntent() {
  let key = ''
  let id = ''
  return {
    for(input: unknown) {
      const next = JSON.stringify(input)
      if (!id || key !== next) {
        id = crypto.randomUUID()
        key = next
      }
      return id
    },
    reset() {
      id = ''
    },
  }
}

function textContent(item: JsonRecord) {
  if (item.unavailable === true) return item.content === null
  return typeof item.content === 'string' && (item.version === null || typeof item.version === 'string')
}
function parseEntry(body: JsonRecord) {
  return isEntry(body.entry) ? body.entry : undefined
}
export function publish(scope: CatalogScope, id: string, input: PublishInput, signal: AbortSignal) {
  return request(actionPath(scope, id) + '/publish', signal, parseEntry, input)
}
export function withdraw(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) {
  return request(actionPath(scope, id) + '/withdraw', signal, (body) => (body.id === id ? id : undefined), {
    requestId,
  })
}
export function collect(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) {
  return request(actionPath(scope, id) + '/collect', signal, parseEntry, { requestId })
}
function parseDownload(body: JsonRecord) {
  const grant = asRecord(body.grant)
  if (typeof grant?.url !== 'string' || typeof grant.expiresAt !== 'string') return
  const url = new URL(grant.url)
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  )
    return
  if (url.username || url.password || !(Date.parse(grant.expiresAt) > Date.now())) return
  return { url: url.href, expiresAt: grant.expiresAt }
}
export function read(scope: CatalogScope, id: string, requestId: string, signal: AbortSignal) {
  return request(actionPath(scope, id) + '/read-grants', signal, parseDownload, { requestId })
}

function validRights(item: JsonRecord) {
  const rights = asRecord(item.rights)
  if (item.contentType != null && typeof item.contentType !== 'string') return false
  if (item.rights === undefined) return !item.public && !item.managed
  return (
    !!rights &&
    ['reference', 'download', 'generation', 'republish'].every((key) => typeof rights[key] === 'boolean')
  )
}

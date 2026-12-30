import { asRecord, readJsonRecord, safeErrorMessage, type JsonRecord } from './identity-client.ts'
import type { WorkbenchKind } from './workbench-model.ts'
import type {
  CatalogEntry,
  CatalogList,
  CatalogResult,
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
    ['ic', 'cy', 'jm'].includes(String(item.source)) &&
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
async function request<T>(
  path: string,
  signal: AbortSignal,
  parse: (body: JsonRecord) => T | undefined,
  input?: unknown,
): Promise<CatalogResult<T>> {
  try {
    const response = await fetch(path, {
      method: input ? 'POST' : 'GET',
      ...(input ? { body: JSON.stringify(input), headers: { 'Content-Type': 'application/json' } } : {}),
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    })
    const body = await readJsonRecord(response)
    if (!response.ok)
      return {
        ok: false,
        message: safeErrorMessage(body, '素材读取失败，请重试'),
        ...(typeof body?.code === 'string' ? { code: body.code } : {}),
      }
    const data = body?.status === 'ok' ? parse(body) : undefined
    if (data !== undefined) return { ok: true, data }
    return { ok: false, message: '素材信息不完整，请重试' }
  } catch {
    return { ok: false, message: '暂时无法连接素材库，请重试' }
  }
}
function catalogPath(workspaceId: string, workbench: WorkbenchKind) {
  return (
    '/api/workbench/workspaces/' +
    encodeURIComponent(workspaceId) +
    '/workbenches/' +
    encodeURIComponent(workbench) +
    '/asset-catalog'
  )
}
export function list(workspaceId: string, workbench: WorkbenchKind, signal: AbortSignal) {
  return request(catalogPath(workspaceId, workbench), signal, parseList)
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
    (item.kind === 'text'
      ? typeof item.content === 'string' && item.version === null
      : typeof item.version === 'string' && item.content === null)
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

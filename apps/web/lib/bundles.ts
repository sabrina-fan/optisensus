import { narrationPresetAccess } from './narration-access.ts'
import { asRecord, readJsonRecord, type JsonRecord } from './identity-client.ts'
import type { WorkbenchKind } from './workbench-model.ts'

export type BundleSummary = {
  id: string
  key: string
  title: string
  source: WorkbenchKind | 'tutorial'
  kind: string
  visibility: 'shared' | 'personal' | 'copy'
  version: number
  revision: number
  mediaCount: number
}
export type BundleResource = BundleSummary & { payload: JsonRecord; media: BundleMedia[] }
type BundleMedia = { key: string; contentType: string; sha256: string; bytes: number }
const keyPattern = /^[\w-][\w.-]{0,127}$/u
const idPattern = /^(?:bnd|bcp)_[a-f0-9-]{36}$/u

function invalid(): never {
  throw new Error('资料信息不完整，请重新获取。')
}
function safeKey(k: unknown) {
  return typeof k === 'string' && keyPattern.test(k) ? k : invalid()
}
function itemId(k: unknown) {
  return typeof k === 'string' && idPattern.test(k) ? k : invalid()
}
function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : invalid()
}
function sourceOf(source: unknown) {
  if (source !== 'ic' && source !== 'cy' && source !== 'jm' && source !== 'tutorial') invalid()
  return source
}
function summary(value: unknown): BundleSummary {
  const { id, key, title, source, kind, visibility, version, revision, mediaCount } = asRecord(value) ?? {}
  if (typeof title !== 'string' || !title) invalid()
  if (visibility !== 'shared' && visibility !== 'personal' && visibility !== 'copy') invalid()
  return {
    id: itemId(id),
    key: safeKey(key),
    title,
    source: sourceOf(source),
    kind: safeKey(kind),
    visibility,
    version: count(version),
    revision: count(revision),
    mediaCount: count(mediaCount),
  }
}
function parseMedia(value: unknown): BundleMedia {
  const { key, contentType, sha256, bytes } = asRecord(value) ?? {}
  if (typeof contentType !== 'string' || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(sha256))
    invalid()
  return { key: safeKey(key), contentType, sha256, bytes: count(bytes) }
}
function detail(value: unknown, id?: string): BundleResource {
  const { media, payload } = asRecord(value) ?? {}
  const row = summary(value)
  if ((id && row.id !== id) || !Array.isArray(media) || media.length !== row.mediaCount) invalid()
  return { ...row, payload: asRecord(payload) ?? invalid(), media: media.map(parseMedia) }
}
function errorText(status: number) {
  if (status === 401 || status === 403) return '资料访问权限已变化，请重新登录。'
  if (status === 404) return '资料已下架或不可访问，请刷新列表。'
  if (status === 409) return '资料已更新，请重新打开后再操作。'
  return '暂时无法读取资料，请刷新列表核对。'
}
export class BundleClientError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'BundleClientError'
  }
}
async function request(path: string, body?: object) {
  const res = await fetch(path, {
    cache: 'no-store',
    redirect: 'error',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(30000),
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  if (!res.ok) throw new BundleClientError(res.status, errorText(res.status))
  return (await readJsonRecord(res)) ?? invalid()
}
export function bundleClient(workspaceId: string, workbench: WorkbenchKind) {
  const base =
    '/api/workbench/workspaces/' + encodeURIComponent(workspaceId) + '/workbenches/' + workbench + '/bundles'
  async function send(url: string, body?: object) {
    const access = workbench === 'jm' ? narrationPresetAccess(workspaceId) : undefined
    access?.ensureActive()
    const result = await request(url, body).catch(async (error: unknown) => {
      if (access && error instanceof BundleClientError) {
        if (error.status === 401) access.stop('expired')
        if (error.status === 403) await access.verify()
      }
      throw error
    })
    if (access && (body || url === base)) await access.check()
    access?.ensureActive()
    return result
  }
  const path = (id: string) => base + '/' + itemId(id)
  return {
    async list() {
      const { items, canWrite } = await send(base)
      if (!Array.isArray(items) || typeof canWrite !== 'boolean') invalid()
      return { items: items.map(summary), canWrite }
    },
    async detail(id: string) {
      return detail((await send(path(id))).item, id)
    },
    async copy(id: string, requestId: string) {
      const row = detail((await send(path(id) + '/copy', { requestId })).item)
      return row.visibility === 'copy' ? row : invalid()
    },
    async save(copy: BundleResource, title: string, payload: JsonRecord) {
      if (copy.visibility !== 'copy') invalid()
      const body = { expectedRevision: copy.revision, title, payload }
      return detail((await send(path(copy.id) + '/save', body)).item, copy.id)
    },
    mediaURL(id: string, key: string) {
      return path(id) + '/media/' + safeKey(key)
    },
  }
}

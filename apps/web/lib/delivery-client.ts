import { triggerBrowserDownload, triggerJsonDownload } from './delivery-download.ts'
import {
  errorMessageOf,
  parseArchiveList,
  parseArchiveView,
  parseGrantView,
  parseRetryResult,
} from './delivery-parsers.ts'
import {
  archivePath,
  grantExpired,
  type DeliveryArchiveSummaryView,
  type DeliveryArchiveView,
  type DeliveryGrantView,
  type DeliveryItemPayload,
  type DeliveryItemView,
} from './delivery-model.ts'

export type DeliveryResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string }

type RequestInput = {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal | undefined
}

type RequestOutcome = { response: Response; payload: unknown } | { networkError: true }

async function requestJson(path: string, input: RequestInput = {}): Promise<RequestOutcome> {
  try {
    const hasBody = input.body !== undefined
    const response = await fetch(path, {
      method: input.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(input.body) } : {}),
      cache: 'no-store',
      mode: 'same-origin',
      signal: input.signal ?? null,
      credentials: 'same-origin',
    })
    const payload: unknown = await response.json().catch(() => undefined)
    return { response, payload }
  } catch {
    return { networkError: true }
  }
}

async function requestDelivery<T>(
  path: string,
  input: RequestInput,
  fallback: string,
  parse: (payload: unknown) => DeliveryResult<T>,
): Promise<DeliveryResult<T>> {
  const outcome = await requestJson(path, input)
  if ('networkError' in outcome) return { ok: false, message: '业务服务暂不可用，请稍后重试' }
  if (redirectForAuth(outcome.response, outcome.payload)) return { ok: false, message: '会话已失效' }
  if (!outcome.response.ok) return failureOf(outcome.payload, fallback)
  return parse(outcome.payload)
}

function failureOf(payload: unknown, fallback: string): { ok: false; message: string; code?: string } {
  const record = recordOf(payload)
  const code = typeof record?.code === 'string' ? record.code : undefined
  return { ok: false, message: errorMessageOf(payload, fallback), ...(code === undefined ? {} : { code }) }
}

function recordOf(payload: unknown): Record<string, unknown> | undefined {
  return typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : undefined
}

function redirectForAuth(response: Response, payload: unknown): boolean {
  if (response.status === 401) {
    window.location.assign('/login')
    return true
  }
  if (response.status === 403 && recordOf(payload)?.code === 'PASSWORD_CHANGE_REQUIRED') {
    window.location.assign('/change-password')
    return true
  }
  return false
}

function parseArchiveCreated(
  payload: unknown,
): DeliveryResult<{ archive: DeliveryArchiveView; reused: boolean }> {
  const archive = parseArchiveView(payload)
  if (!archive) return { ok: false, message: '交付归档响应异常' }
  return { ok: true, data: { archive, reused: recordOf(payload)?.reused === true } }
}

function grantParser(errorMessage: string) {
  return (payload: unknown): DeliveryResult<DeliveryGrantView> => {
    const grant = parseGrantView(payload)
    return grant ? { ok: true, data: grant } : { ok: false, message: errorMessage }
  }
}

export async function listDeliveryArchives(
  basePath: string,
  date?: string,
): Promise<DeliveryResult<DeliveryArchiveSummaryView[]>> {
  const query = date ? `?date=${encodeURIComponent(date)}` : ''
  return requestDelivery(`${basePath}${query}`, {}, '读取交付归档失败', (payload) => {
    const archives = parseArchiveList(payload)
    return archives ? { ok: true, data: archives } : { ok: false, message: '交付归档响应异常' }
  })
}

export async function getDeliveryArchive(
  basePath: string,
  archiveId: string,
): Promise<DeliveryResult<{ archive: DeliveryArchiveView; reused: boolean }>> {
  return requestDelivery(archivePath(basePath, archiveId), {}, '读取交付归档失败', parseArchiveCreated)
}

export async function createDeliveryArchive(
  basePath: string,
  input: { archiveDate: string; archiveKey?: string; items: DeliveryItemPayload[] },
): Promise<DeliveryResult<{ archive: DeliveryArchiveView; reused: boolean }>> {
  return requestDelivery(basePath, { method: 'POST', body: input }, '创建交付归档失败', parseArchiveCreated)
}

export async function retryDeliveryArchive(
  basePath: string,
  archiveId: string,
): Promise<DeliveryResult<{ archive: DeliveryArchiveView; retriedItemKeys: string[] }>> {
  return requestDelivery(
    `${archivePath(basePath, archiveId)}/retry`,
    { method: 'POST', body: {} },
    '补传交付归档失败',
    (payload) => {
      const result = parseRetryResult(payload)
      return result ? { ok: true, data: result } : { ok: false, message: '补传响应异常' }
    },
  )
}

export async function issueDeliveryGrant(
  basePath: string,
  archiveId: string,
  itemId: string,
  signal?: AbortSignal,
): Promise<DeliveryResult<DeliveryGrantView>> {
  return requestDelivery(
    `${archivePath(basePath, archiveId)}/items/${encodeURIComponent(itemId)}/download-grants`,
    { method: 'POST', body: {}, signal },
    '获取下载授权失败',
    grantParser('下载授权响应异常'),
  )
}

export async function renewDeliveryGrant(
  basePath: string,
  archiveId: string,
  itemId: string,
  grantId: string,
  signal?: AbortSignal,
): Promise<DeliveryResult<DeliveryGrantView>> {
  return requestDelivery(
    `${archivePath(basePath, archiveId)}/items/${encodeURIComponent(itemId)}/download-grants/${encodeURIComponent(grantId)}/renew`,
    { method: 'POST', body: {}, signal },
    '续签下载授权失败',
    grantParser('续签响应异常'),
  )
}

type DownloadItem = Pick<DeliveryItemView, 'id' | 'fileName' | 'versionId'>
type DownloadResult =
  | { ok: true; grant: DeliveryGrantView; outcome: 'active' | 'renewed' | 'issued' }
  | { ok: false; message: string; code?: string }

function isValidGrant(
  grant: DeliveryGrantView,
  archiveId: string,
  item: DownloadItem,
  previousGrantId: string | null,
): boolean {
  if (grant.archiveId !== archiveId) return false
  if (grant.itemId !== item.id) return false
  if (grant.versionId !== item.versionId) return false
  if (grant.purpose !== 'transfer') return false
  if (grant.renewedFromGrantId !== previousGrantId) return false
  return !grantExpired(grant)
}

async function acquireGrant(
  basePath: string,
  archiveId: string,
  item: DownloadItem,
  cached: DeliveryGrantView | undefined,
  signal: AbortSignal,
): Promise<DownloadResult> {
  if (cached && !grantExpired(cached)) return { ok: true, grant: cached, outcome: 'active' }
  const outcome = cached ? 'renewed' : 'issued'
  const result = cached
    ? await renewDeliveryGrant(basePath, archiveId, item.id, cached.grantId, signal)
    : await issueDeliveryGrant(basePath, archiveId, item.id, signal)
  if (!result.ok) return result
  const previousGrantId = cached?.grantId ?? null
  if (!isValidGrant(result.data, archiveId, item, previousGrantId)) {
    return { ok: false, message: '下载授权无效或已过期' }
  }
  return { ok: true, grant: result.data, outcome }
}

export function createDeliveryDownloads(basePath: string, signal: AbortSignal) {
  const grants = new Map<string, DeliveryGrantView>()
  let busy = false
  const cancelled = { ok: false, message: '下载已取消' } as const
  const clearGrants = () => grants.clear()
  signal.addEventListener('abort', clearGrants, { once: true })

  async function run<T>(operation: () => Promise<T>) {
    if (signal.aborted) return cancelled
    if (busy) return { ok: false, message: '正在下载，请稍后重试' } as const
    busy = true
    try {
      return await operation()
    } finally {
      busy = false
    }
  }

  function downloadItem(archiveId: string, item: DownloadItem): Promise<DownloadResult> {
    return run(async () => {
      const key = JSON.stringify([archiveId, item.id, item.versionId])
      const result = await acquireGrant(basePath, archiveId, item, grants.get(key), signal)
      if (signal.aborted) return cancelled
      if (!result.ok) return result
      grants.set(key, result.grant)
      triggerBrowserDownload(result.grant.url, item.fileName)
      return result
    })
  }

  function downloadManifest(archive: Pick<DeliveryArchiveView, 'id' | 'archiveDate' | 'manifestSha256'>) {
    return run(async () => {
      const result = await fetchDeliveryManifest(basePath, archive.id, signal)
      if (signal.aborted) return cancelled
      if (!result.ok) return result
      if (archive.manifestSha256 !== result.data.manifestSha256) {
        return { ok: false, message: '清单摘要校验不一致，已取消下载。' } as const
      }
      triggerJsonDownload(`${archive.archiveDate}-manifest.json`, result.data.manifest)
      return result
    })
  }

  return { downloadItem, downloadManifest, clearGrants }
}

export async function fetchDeliveryManifest(
  basePath: string,
  archiveId: string,
  signal?: AbortSignal,
): Promise<DeliveryResult<{ manifest: unknown; manifestSha256: string }>> {
  return requestDelivery(
    `${archivePath(basePath, archiveId)}/manifest`,
    { signal },
    '读取交付清单失败',
    (payload) => {
      const body = recordOf(payload)
      if (body?.status !== 'ok' || body.manifest === undefined || typeof body.manifestSha256 !== 'string') {
        return { ok: false, message: '交付清单响应异常' }
      }
      return { ok: true, data: { manifest: body.manifest, manifestSha256: body.manifestSha256 } }
    },
  )
}

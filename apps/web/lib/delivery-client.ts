import {
  errorMessageOf,
  parseArchiveList,
  parseArchiveView,
  parseGrantView,
  parseRetryResult,
} from './delivery-parsers.ts'
import {
  archivePath,
  type DeliveryArchiveSummaryView,
  type DeliveryArchiveView,
  type DeliveryGrantView,
  type DeliveryItemPayload,
} from './delivery-model.ts'

export type DeliveryResult<T> = { ok: true; data: T } | { ok: false; message: string; code?: string }

type RequestInput = {
  method?: 'GET' | 'POST'
  body?: unknown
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
): Promise<DeliveryResult<DeliveryGrantView>> {
  return requestDelivery(
    `${archivePath(basePath, archiveId)}/items/${encodeURIComponent(itemId)}/download-grants`,
    { method: 'POST', body: {} },
    '获取下载授权失败',
    (payload) => {
      const grant = parseGrantView(payload)
      return grant ? { ok: true, data: grant } : { ok: false, message: '下载授权响应异常' }
    },
  )
}

export async function renewDeliveryGrant(
  basePath: string,
  archiveId: string,
  itemId: string,
  grantId: string,
): Promise<DeliveryResult<DeliveryGrantView>> {
  return requestDelivery(
    `${archivePath(basePath, archiveId)}/items/${encodeURIComponent(itemId)}/download-grants/${encodeURIComponent(grantId)}/renew`,
    { method: 'POST', body: {} },
    '续签下载授权失败',
    (payload) => {
      const grant = parseGrantView(payload)
      return grant ? { ok: true, data: grant } : { ok: false, message: '续签响应异常' }
    },
  )
}

export async function fetchDeliveryManifest(
  basePath: string,
  archiveId: string,
): Promise<DeliveryResult<{ manifest: unknown; manifestSha256: string }>> {
  return requestDelivery(
    `${archivePath(basePath, archiveId)}/manifest`,
    {},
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

import { createHash } from 'node:crypto'
import { resolveBusinessApiBase } from './api-base.ts'
import { jsonError } from './identity-proxy.ts'

const PREFIX = '/api/workbench/'
const MAX_SEGMENT_LENGTH = 256
const MAX_DOWNLOAD_BYTES = 256 * 1024 * 1024 + 64 * 1024
const MAX_ERROR_BYTES = 256 * 1024
const DOWNLOAD_TIMEOUT_MS = 120_000
const SAFE_RESPONSE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const

type HistoryAccessTarget = {
  workspaceId: string
  projectId: string
  grantId: string
}

type AccessMeta = {
  contentDisposition: string
  length: number
  sha256: string
  expiresAt: string
}

const FIXED_SEGMENTS: Readonly<Record<number, string>> = {
  0: 'workspaces',
  2: 'workbenches',
  3: 'cy',
  4: 'projects',
  6: 'history',
  7: 'access',
}

const DISPOSITION_PATTERN =
  /^(inline|attachment); filename="([A-Za-z0-9._ -]{1,128})"; filename\*=UTF-8''([A-Za-z0-9%._~-]{1,1024})$/u
const ISO_EXPIRY_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u

function decodeSegment(raw: string): string | undefined {
  try {
    const value = decodeURIComponent(raw)
    if (value.length === 0 || value.length > MAX_SEGMENT_LENGTH) return undefined
    if (value === '.' || value === '..' || /[/\\\0]/u.test(value)) return undefined
    return value
  } catch {
    return undefined
  }
}

function targetOf(pathname: string): HistoryAccessTarget | undefined {
  if (!pathname.startsWith(PREFIX)) return undefined
  const raw = pathname.slice(PREFIX.length).split('/')
  if (raw.length !== 9) return undefined
  const parts = raw.map(decodeSegment)
  if (parts.some((part) => part === undefined)) return undefined
  const fixedOk = Object.entries(FIXED_SEGMENTS).every(
    ([index, expected]) => parts[Number(index)] === expected,
  )
  if (!fixedOk) return undefined
  return {
    workspaceId: parts[1]!,
    projectId: parts[5]!,
    grantId: parts[8]!,
  }
}

export function isProjectHistoryAccessPath(pathname: string): boolean {
  return targetOf(pathname) !== undefined
}

function upstreamPathOf(target: HistoryAccessTarget): string {
  const enc = encodeURIComponent
  return `/v1/workbench/workspaces/${enc(target.workspaceId)}/workbenches/cy/projects/${enc(target.projectId)}/history/access/${enc(target.grantId)}`
}

function validDisposition(raw: string | null): string | undefined {
  if (!raw) return undefined
  const match = DISPOSITION_PATTERN.exec(raw)
  if (!match) return undefined
  if (match[2]!.includes('..')) return undefined
  try {
    const decoded = decodeURIComponent(match[3]!)
    if (decoded.length === 0 || decoded.length > 256) return undefined
    if (decoded === '.' || decoded === '..' || /[/\\\0\r\n]/u.test(decoded)) return undefined
  } catch {
    return undefined
  }
  return raw
}

function lengthOf(raw: string | null): number | undefined {
  if (!raw || !/^\d{1,12}$/u.test(raw)) return undefined
  const length = Number(raw)
  if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_DOWNLOAD_BYTES) return undefined
  return length
}

function shaOf(raw: string | null): string | undefined {
  return raw && /^[a-f0-9]{64}$/u.test(raw) ? raw : undefined
}

function expiryOf(raw: string | null): string | undefined {
  if (!raw || !ISO_EXPIRY_PATTERN.test(raw)) return undefined
  return Number.isFinite(Date.parse(raw)) ? raw : undefined
}

function accessMetaOf(headers: Headers): AccessMeta | undefined {
  const contentType = (headers.get('content-type') ?? '').split(';', 1)[0]?.trim().toLowerCase()
  if (contentType !== 'video/mp4') return undefined
  const contentDisposition = validDisposition(headers.get('content-disposition'))
  const length = lengthOf(headers.get('content-length'))
  const sha256 = shaOf(headers.get('x-content-sha256'))
  const expiresAt = expiryOf(headers.get('x-history-access-expires-at'))
  if (!contentDisposition || length === undefined || !sha256 || !expiresAt) return undefined
  return { contentDisposition, length, sha256, expiresAt }
}

async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array | undefined> {
  if (body === null) return undefined
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => undefined)
        return undefined
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return undefined
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

function invalidUpstream(): Response {
  return jsonError(502, 'WORKBENCH_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
}

function unavailable(): Response {
  return jsonError(503, 'WORKBENCH_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
}

async function errorResponseOf(upstream: Response): Promise<Response> {
  const text = await upstream.text().catch(() => undefined)
  if (text === undefined || text.length > MAX_ERROR_BYTES) return invalidUpstream()
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return invalidUpstream()
    }
  } catch {
    return invalidUpstream()
  }
  return new Response(text, {
    status: upstream.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SAFE_RESPONSE_HEADERS,
    },
  })
}

async function binaryResponseOf(upstream: Response, meta: AccessMeta): Promise<Response> {
  const bytes = await readLimited(upstream.body, MAX_DOWNLOAD_BYTES)
  if (bytes === undefined || bytes.byteLength !== meta.length) return invalidUpstream()
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== meta.sha256) return invalidUpstream()
  const payload = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(payload).set(bytes)
  return new Response(payload, {
    status: 200,
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Disposition': meta.contentDisposition,
      'Content-Length': String(meta.length),
      'X-Content-SHA256': meta.sha256,
      'X-History-Access-Expires-At': meta.expiresAt,
      ...SAFE_RESPONSE_HEADERS,
    },
  })
}

function upstreamHeadersOf(request: Request): Headers {
  const headers = new Headers({ Accept: request.headers.get('accept') ?? '*/*' })
  const cookie = request.headers.get('cookie')
  if (cookie) headers.set('Cookie', cookie)
  const userAgent = request.headers.get('user-agent')
  if (userAgent && userAgent.length <= 512) headers.set('User-Agent', userAgent)
  return headers
}

export async function proxyProjectHistoryAccess(request: Request): Promise<Response> {
  if (request.method.toUpperCase() !== 'GET') {
    return jsonError(405, 'WORKBENCH_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'GET' })
  }
  const url = new URL(request.url)
  const target = targetOf(url.pathname)
  if (!target) return jsonError(400, 'WORKBENCH_INVALID_PATH', '请求路径不合法')
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return unavailable()
  let upstream: Response
  try {
    upstream = await fetch(`${baseUrl}${upstreamPathOf(target)}`, {
      method: 'GET',
      headers: upstreamHeadersOf(request),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    })
  } catch {
    return unavailable()
  }
  if (upstream.status >= 500) {
    await upstream.body?.cancel().catch(() => undefined)
    return unavailable()
  }
  if (upstream.status !== 200) return errorResponseOf(upstream)
  const meta = accessMetaOf(upstream.headers)
  if (!meta) {
    await upstream.body?.cancel().catch(() => undefined)
    return invalidUpstream()
  }
  return binaryResponseOf(upstream, meta)
}

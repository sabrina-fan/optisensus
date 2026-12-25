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

type DownloadTarget = {
  workspaceId: string
  projectId: string
  exportId: string
  itemId: string
}

type DownloadMeta = {
  kind: 'video' | 'subtitle' | 'project'
  contentType: string
  fileName: string
  length: number
  sha256: string
}

const CONTENT_TYPES: Readonly<Record<DownloadMeta['kind'], string>> = {
  video: 'video/mp4',
  subtitle: 'application/x-subrip',
  project: 'application/zip',
}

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

const FIXED_SEGMENTS: Readonly<Record<number, string>> = {
  0: 'workspaces',
  2: 'workbenches',
  3: 'cy',
  4: 'projects',
  6: 'editor',
  7: 'exports',
  9: 'items',
  11: 'download',
}

function targetOf(pathname: string): DownloadTarget | undefined {
  if (!pathname.startsWith(PREFIX)) return undefined
  const raw = pathname.slice(PREFIX.length).split('/')
  if (raw.length !== 12) return undefined
  const parts = raw.map(decodeSegment)
  if (parts.some((part) => part === undefined)) return undefined
  const fixedOk = Object.entries(FIXED_SEGMENTS).every(
    ([index, expected]) => parts[Number(index)] === expected,
  )
  if (!fixedOk) return undefined
  return {
    workspaceId: parts[1]!,
    projectId: parts[5]!,
    exportId: parts[8]!,
    itemId: parts[10]!,
  }
}

export function isEditorDeliveryDownloadPath(pathname: string): boolean {
  return targetOf(pathname) !== undefined
}

function upstreamPathOf(target: DownloadTarget): string {
  const enc = encodeURIComponent
  return `/v1/workbench/workspaces/${enc(target.workspaceId)}/workbenches/cy/projects/${enc(target.projectId)}/editor/exports/${enc(target.exportId)}/items/${enc(target.itemId)}/download`
}

function kindOf(value: string | null): DownloadMeta['kind'] | undefined {
  return value === 'video' || value === 'subtitle' || value === 'project' ? value : undefined
}

function fileNameOf(headers: Headers): string | undefined {
  const disposition = headers.get('content-disposition') ?? ''
  const nameMatch = /^attachment; filename="([A-Za-z0-9._-]{1,128})"$/u.exec(disposition)
  return nameMatch?.[1]
}

function lengthOf(headers: Headers): number | undefined {
  const lengthText = headers.get('content-length') ?? ''
  if (!/^\d{1,12}$/u.test(lengthText)) return undefined
  const length = Number(lengthText)
  if (!Number.isSafeInteger(length) || length <= 0 || length > MAX_DOWNLOAD_BYTES) return undefined
  return length
}

function shaOf(headers: Headers): string | undefined {
  const sha256 = headers.get('x-content-sha256') ?? ''
  return /^[a-f0-9]{64}$/u.test(sha256) ? sha256 : undefined
}

function downloadMetaOf(headers: Headers): DownloadMeta | undefined {
  const kind = kindOf(headers.get('x-export-item-kind'))
  if (kind === undefined) return undefined
  const contentType = (headers.get('content-type') ?? '').split(';', 1)[0]?.trim().toLowerCase()
  if (contentType !== CONTENT_TYPES[kind]) return undefined
  const fileName = fileNameOf(headers)
  const length = lengthOf(headers)
  const sha256 = shaOf(headers)
  if (fileName === undefined || length === undefined || sha256 === undefined) return undefined
  return { kind, contentType: CONTENT_TYPES[kind], fileName, length, sha256 }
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

async function binaryResponseOf(upstream: Response, meta: DownloadMeta): Promise<Response> {
  const bytes = await readLimited(upstream.body, MAX_DOWNLOAD_BYTES)
  if (bytes === undefined || bytes.byteLength !== meta.length) return invalidUpstream()
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== meta.sha256) return invalidUpstream()
  const payload = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(payload).set(bytes)
  return new Response(payload, {
    status: 200,
    headers: {
      'Content-Type': meta.contentType,
      'Content-Disposition': `attachment; filename="${meta.fileName}"`,
      'Content-Length': String(meta.length),
      'X-Content-SHA256': meta.sha256,
      'X-Export-Item-Kind': meta.kind,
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

export async function proxyEditorDeliveryDownload(request: Request): Promise<Response> {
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
  const meta = downloadMetaOf(upstream.headers)
  if (!meta) {
    await upstream.body?.cancel().catch(() => undefined)
    return invalidUpstream()
  }
  return binaryResponseOf(upstream, meta)
}

import { resolveBusinessApiBase } from './api-base.ts'

const PREFIX = '/api/depth-video'
const MAX_SEGMENT_LENGTH = 128
const MAX_VIDEO_BYTES = 64 * 1024 * 1024 + 64 * 1024
const MAX_JSON_BYTES = 64 * 1024
const UPSTREAM_TIMEOUT_MS = 60_000
const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const DISPOSITION_PATTERN = /^attachment; filename="depth-[A-Za-z0-9._-]{1,128}\.avi"$/u

const SAFE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const

function jsonError(
  status: number,
  code: string,
  message: string,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify({ code, message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SAFE_HEADERS,
      ...headers,
    },
  })
}

function isSafeSegment(value: string): boolean {
  if (value.length === 0 || value.length > MAX_SEGMENT_LENGTH) return false
  if (value === '.' || value === '..') return false
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    const char = value[index]
    if (code < 0x20 || code === 0x7f || char === '/' || char === '\\') return false
  }
  return true
}

function decodeSegment(raw: string): string | undefined {
  try {
    const value = decodeURIComponent(raw)
    return isSafeSegment(value) ? value : undefined
  } catch {
    return undefined
  }
}

function parseSegments(pathname: string): string[] | undefined {
  if (!pathname.startsWith(`${PREFIX}/`)) return undefined
  const rawSegments = pathname.slice(PREFIX.length + 1).split('/')
  if (rawSegments.length !== 4) return undefined
  const decoded: string[] = []
  for (const raw of rawSegments) {
    const value = decodeSegment(raw)
    if (value === undefined) return undefined
    decoded.push(value)
  }
  return decoded
}

function upstreamPathOf(segments: readonly string[]): string {
  const [workspaceId, workbench, projectId, jobId] = segments
  return (
    `/v1/workbench/workspaces/${encodeURIComponent(workspaceId ?? '')}` +
    `/workbenches/${encodeURIComponent(workbench ?? '')}` +
    `/projects/${encodeURIComponent(projectId ?? '')}` +
    `/depth-jobs/${encodeURIComponent(jobId ?? '')}/video`
  )
}

function allowedRequestHeaders(request: Request): Headers {
  const headers = new Headers({ Accept: 'video/x-msvideo' })
  const cookie = request.headers.get('cookie')
  if (cookie) headers.set('Cookie', cookie)
  const userAgent = request.headers.get('user-agent')
  if (userAgent && userAgent.length <= 512) headers.set('User-Agent', userAgent)
  return headers
}

type ReadResult = { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false }

async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number): Promise<ReadResult> {
  if (body === null) return { ok: true, bytes: new Uint8Array() }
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
        return { ok: false }
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return { ok: false }
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return copy
}

function positiveIntegerHeader(value: string | null): string | undefined {
  return value !== null && /^[1-9]\d{0,9}$/u.test(value) ? value : undefined
}

function hexHeader(value: string | null): string | undefined {
  return value !== null && SHA256_PATTERN.test(value) ? value : undefined
}

type VideoHeaders = {
  readonly disposition: string
  readonly frames: string
  readonly intervalMs: string
  readonly sha256: string
}

function videoHeadersOf(upstream: Response): VideoHeaders | undefined {
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.startsWith('video/x-msvideo')) return undefined
  const disposition = upstream.headers.get('content-disposition')?.trim() ?? ''
  if (!DISPOSITION_PATTERN.test(disposition)) return undefined
  const frames = positiveIntegerHeader(upstream.headers.get('x-depth-frames'))
  const intervalMs = positiveIntegerHeader(upstream.headers.get('x-depth-interval-ms'))
  const sha256 = hexHeader(upstream.headers.get('x-depth-sha256'))
  if (!frames || !intervalMs || !sha256) return undefined
  return { disposition, frames, intervalMs, sha256 }
}

async function videoResponse(upstream: Response): Promise<Response> {
  const meta = videoHeadersOf(upstream)
  if (!meta) {
    await upstream.body?.cancel().catch(() => undefined)
    return jsonError(502, 'DEPTH_VIDEO_RESPONSE_INVALID', '深度视频响应异常，请稍后重试')
  }
  const result = await readLimited(upstream.body, MAX_VIDEO_BYTES)
  if (!result.ok) return jsonError(502, 'DEPTH_VIDEO_RESPONSE_INVALID', '深度视频响应异常，请稍后重试')
  return new Response(toArrayBuffer(result.bytes), {
    status: upstream.status,
    headers: {
      'Content-Type': 'video/x-msvideo',
      'Content-Disposition': meta.disposition,
      'Content-Length': String(result.bytes.byteLength),
      'X-Depth-Frames': meta.frames,
      'X-Depth-Interval-Ms': meta.intervalMs,
      'X-Depth-Sha256': meta.sha256,
      ...SAFE_HEADERS,
    },
  })
}

async function errorResponse(upstream: Response): Promise<Response> {
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('application/json')) {
    await upstream.body?.cancel().catch(() => undefined)
    return jsonError(502, 'DEPTH_VIDEO_RESPONSE_INVALID', '深度视频响应异常，请稍后重试')
  }
  const result = await readLimited(upstream.body, MAX_JSON_BYTES)
  if (!result.ok) return jsonError(502, 'DEPTH_VIDEO_RESPONSE_INVALID', '深度视频响应异常，请稍后重试')
  const text = new TextDecoder().decode(result.bytes)
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('invalid')
  } catch {
    return jsonError(502, 'DEPTH_VIDEO_RESPONSE_INVALID', '深度视频响应异常，请稍后重试')
  }
  return new Response(text, {
    status: upstream.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SAFE_HEADERS,
    },
  })
}

type ForwardInput = {
  readonly baseUrl: string
  readonly upstreamPath: string
  readonly request: Request
}

async function forwardVideo(input: ForwardInput): Promise<Response | undefined> {
  try {
    return await fetch(`${input.baseUrl}${input.upstreamPath}`, {
      method: 'GET',
      headers: allowedRequestHeaders(input.request),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
  } catch {
    return undefined
  }
}

export async function proxyDepthVideoToBusinessApi(request: Request): Promise<Response> {
  if (request.method.toUpperCase() !== 'GET') {
    return jsonError(405, 'DEPTH_VIDEO_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'GET' })
  }
  const url = new URL(request.url)
  const segments = parseSegments(url.pathname)
  if (segments === undefined) {
    return jsonError(400, 'DEPTH_VIDEO_INVALID_PATH', '深度视频请求路径不合法')
  }
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return jsonError(503, 'DEPTH_VIDEO_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  const upstream = await forwardVideo({
    baseUrl,
    upstreamPath: upstreamPathOf(segments),
    request,
  })
  if (upstream === undefined) {
    return jsonError(503, 'DEPTH_VIDEO_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  if (upstream.status >= 500) {
    await upstream.body?.cancel().catch(() => undefined)
    return jsonError(503, 'DEPTH_VIDEO_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  if (upstream.ok) return videoResponse(upstream)
  return errorResponse(upstream)
}

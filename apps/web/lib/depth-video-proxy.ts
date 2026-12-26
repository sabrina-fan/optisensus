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

function positiveIntegerHeader(value: string | null): string | undefined {
  return value !== null && /^[1-9]\d{0,9}$/u.test(value) ? value : undefined
}

function hexHeader(value: string | null): string | undefined {
  return value !== null && SHA256_PATTERN.test(value) ? value : undefined
}

type VideoHeaders = {
  readonly disposition: string
  readonly byteLength: number
  readonly frames: string
  readonly intervalMs: string
  readonly sha256: string
  readonly timeBase?: { readonly numerator: string; readonly denominator: string }
}

function videoByteLength(headers: Headers): number | undefined {
  const contentLength = positiveIntegerHeader(headers.get('content-length'))
  if (!contentLength) return undefined
  const byteLength = Number(contentLength)
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0 || byteLength > MAX_VIDEO_BYTES) return undefined
  return byteLength
}

function videoTimeBaseOf(headers: Headers): VideoHeaders['timeBase'] | null | undefined {
  const numeratorRaw = headers.get('x-depth-timebase-numerator')
  const denominatorRaw = headers.get('x-depth-timebase-denominator')
  if (numeratorRaw === null && denominatorRaw === null) return undefined
  const numerator = positiveIntegerHeader(numeratorRaw)
  const denominator = positiveIntegerHeader(denominatorRaw)
  if (!numerator || !denominator) return null
  return { numerator, denominator }
}

type VideoDepthHeaders = {
  readonly frames: string
  readonly intervalMs: string
  readonly sha256: string
}

function videoDepthHeaders(headers: Headers): VideoDepthHeaders | undefined {
  const frames = positiveIntegerHeader(headers.get('x-depth-frames'))
  const intervalMs = positiveIntegerHeader(headers.get('x-depth-interval-ms'))
  const sha256 = hexHeader(headers.get('x-depth-sha256'))
  if (!frames || !intervalMs || !sha256) return undefined
  return { frames, intervalMs, sha256 }
}

function videoCoreHeaders(headers: Headers): Omit<VideoHeaders, 'timeBase'> | undefined {
  const contentType = headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.startsWith('video/x-msvideo')) return undefined
  const disposition = headers.get('content-disposition')?.trim() ?? ''
  if (!DISPOSITION_PATTERN.test(disposition)) return undefined
  const byteLength = videoByteLength(headers)
  const depth = videoDepthHeaders(headers)
  if (byteLength === undefined || depth === undefined) return undefined
  return { disposition, byteLength, ...depth }
}

function videoHeadersOf(upstream: Response): VideoHeaders | undefined {
  const core = videoCoreHeaders(upstream.headers)
  if (core === undefined) return undefined
  const timeBase = videoTimeBaseOf(upstream.headers)
  if (timeBase === null) return undefined
  return timeBase === undefined ? core : { ...core, timeBase }
}

function videoOutputHeaders(meta: VideoHeaders): Record<string, string> {
  return {
    'Content-Type': 'video/x-msvideo',
    'Content-Disposition': meta.disposition,
    'Content-Length': String(meta.byteLength),
    'X-Depth-Frames': meta.frames,
    'X-Depth-Interval-Ms': meta.intervalMs,
    'X-Depth-Sha256': meta.sha256,
    ...(meta.timeBase === undefined
      ? {}
      : {
          'X-Depth-Timebase-Numerator': meta.timeBase.numerator,
          'X-Depth-Timebase-Denominator': meta.timeBase.denominator,
        }),
    ...SAFE_HEADERS,
  }
}

function proxyVideoBody(
  source: ReadableStream<Uint8Array>,
  meta: VideoHeaders,
  abort: AbortController,
): ReadableStream<Uint8Array> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let received = 0
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        reader ??= source.getReader()
        const { done, value } = await reader.read()
        if (done) {
          if (received !== meta.byteLength) {
            abort.abort()
            controller.error(new Error('深度视频响应长度不匹配'))
            return
          }
          controller.close()
          return
        }
        received += value.byteLength
        if (received > meta.byteLength || received > MAX_VIDEO_BYTES) {
          abort.abort()
          await reader.cancel().catch(() => undefined)
          controller.error(new Error('深度视频响应超出长度限制'))
          return
        }
        controller.enqueue(value)
      } catch (error) {
        abort.abort()
        await reader?.cancel().catch(() => undefined)
        controller.error(error)
      }
    },
    async cancel() {
      abort.abort()
      await reader?.cancel().catch(() => undefined)
      await source.cancel().catch(() => undefined)
    },
  })
}

function videoResponse(upstream: Response, abort: AbortController): Response {
  const meta = videoHeadersOf(upstream)
  const source = upstream.body
  if (!meta || source === null) {
    abort.abort()
    void upstream.body?.cancel().catch(() => undefined)
    return jsonError(502, 'DEPTH_VIDEO_RESPONSE_INVALID', '深度视频响应异常，请稍后重试')
  }
  return new Response(proxyVideoBody(source, meta, abort), {
    status: upstream.status,
    headers: videoOutputHeaders(meta),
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

async function forwardVideo(input: ForwardInput, abort: AbortController): Promise<Response | undefined> {
  try {
    return await fetch(`${input.baseUrl}${input.upstreamPath}`, {
      method: 'GET',
      headers: allowedRequestHeaders(input.request),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.any([AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), abort.signal]),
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
  const abort = new AbortController()
  const upstream = await forwardVideo(
    {
      baseUrl,
      upstreamPath: upstreamPathOf(segments),
      request,
    },
    abort,
  )
  if (upstream === undefined) {
    return jsonError(503, 'DEPTH_VIDEO_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  if (upstream.status >= 500) {
    abort.abort()
    await upstream.body?.cancel().catch(() => undefined)
    return jsonError(503, 'DEPTH_VIDEO_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  if (upstream.ok) return videoResponse(upstream, abort)
  return errorResponse(upstream)
}

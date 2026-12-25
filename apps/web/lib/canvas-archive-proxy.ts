import { resolveBusinessApiBase } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'

const PREFIX = '/api/ic/canvas'
const MAX_SEGMENT_LENGTH = 512
const MAX_REQUEST_BYTES = 92 * 1024 * 1024
const MAX_JSON_RESPONSE_BYTES = 4 * 1024 * 1024
const MAX_ARCHIVE_RESPONSE_BYTES = 64 * 1024 * 1024 + 64 * 1024
const DEFAULT_STANDARD_TIMEOUT_MS = 15_000
const DEFAULT_ASSISTANT_RUN_TIMEOUT_MS = 60_000
const DEFAULT_ARCHIVE_TIMEOUT_MS = 120_000
const DEFAULT_FRAME_TIMEOUT_MS = 60_000
const ALLOWED_METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const

const SAFE_RESPONSE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const

function safeCode(suffix: string): string {
  return `CANVAS_ARCHIVE_${suffix}`
}

function payloadTooLarge(): Response {
  return jsonError(413, safeCode('PAYLOAD_TOO_LARGE'), '请求内容过大')
}

function hasUnsafeCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    const char = value[index]
    if (code < 0x20 || code === 0x7f || char === '/' || char === '\\') return true
  }
  return false
}

function isSafeSegment(value: string): boolean {
  if (value.length === 0 || value.length > MAX_SEGMENT_LENGTH) return false
  if (value === '.' || value === '..') return false
  return !hasUnsafeCharacter(value)
}

function decodeSegment(raw: string): string | undefined {
  try {
    const value = decodeURIComponent(raw)
    return isSafeSegment(value) ? value : undefined
  } catch {
    return undefined
  }
}

function validFourthSegment(third: string, fourth: string): boolean {
  if (third === 'archive') return fourth === 'import'
  if (third === 'import' || third === 'export') return false
  return fourth === 'archive' || fourth === 'document' || fourth === 'copy'
}

function validFrameSegments(decoded: readonly string[]): boolean {
  const canvasId = decoded[2] ?? ''
  return (
    decoded.length === 5 &&
    decoded[3] === 'media' &&
    decoded[4] === 'frame' &&
    canvasId !== 'archive' &&
    canvasId !== 'import' &&
    canvasId !== 'export'
  )
}

const reservedCanvasIds = new Set(['archive', 'import', 'export'])
const assistantListActions = new Set(['grants', 'run', 'changes', 'audit'])
const assistantChangeVerbs = new Set(['confirm', 'undo', 'reject'])

function validAssistantList(decoded: readonly string[]): boolean {
  return assistantListActions.has(decoded[4] ?? '')
}

function validAssistantChange(decoded: readonly string[]): boolean {
  return decoded[4] === 'changes' && decoded[5] !== undefined
}

function validAssistantCommand(decoded: readonly string[]): boolean {
  if (decoded[5] === undefined) return false
  if (decoded[4] === 'grants') return decoded[6] === 'revoke'
  return decoded[4] === 'changes' && assistantChangeVerbs.has(decoded[6] ?? '')
}

const assistantMatchers = new Map<number, (decoded: readonly string[]) => boolean>([
  [5, validAssistantList],
  [6, validAssistantChange],
  [7, validAssistantCommand],
])

function validAssistantSegments(decoded: readonly string[]): boolean {
  if (reservedCanvasIds.has(decoded[2] ?? '')) return false
  const matcher = assistantMatchers.get(decoded.length)
  return matcher ? matcher(decoded) : false
}

function validStandardSegments(decoded: readonly string[]): boolean {
  if (decoded.length > 5) return false
  if (decoded.length === 5) return validFrameSegments(decoded)
  if (decoded.length === 3) return decoded[2] !== 'archive'
  if (decoded.length === 4) return validFourthSegment(decoded[2] ?? '', decoded[3] ?? '')
  return true
}

function validateSegments(decoded: readonly string[]): boolean {
  if (decoded.length < 2 || decoded.length > 7) return false
  if (decoded[1] !== 'canvases') return false
  if (decoded[3] === 'assistant') return validAssistantSegments(decoded)
  return validStandardSegments(decoded)
}

function decodeSegments(rawSegments: readonly string[]): string[] | undefined {
  const decoded: string[] = []
  for (const raw of rawSegments) {
    const value = decodeSegment(raw)
    if (value === undefined) return undefined
    decoded.push(value)
  }
  return decoded
}

function parseCanvasSegments(pathname: string): string[] | undefined {
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return undefined
  const tail = pathname.slice(PREFIX.length)
  if (!tail.startsWith('/')) return undefined
  const rawSegments = tail.slice(1).split('/')
  if (rawSegments.length < 2 || rawSegments.length > 7) return undefined
  const decoded = decodeSegments(rawSegments)
  if (decoded === undefined || !validateSegments(decoded)) return undefined
  return decoded
}

function upstreamPathOf(segments: readonly string[]): string {
  const [workspaceId, root, ...rest] = segments
  if (workspaceId === undefined || root === undefined) return ''
  const suffix = rest.map((value) => encodeURIComponent(value)).join('/')
  return `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/ic/canvases${
    suffix ? `/${suffix}` : ''
  }`
}

function allowedRequestHeaders(request: Request): Headers {
  const headers = new Headers({ Accept: request.headers.get('accept') ?? 'application/json' })
  const contentType = request.headers.get('content-type')
  if (contentType) headers.set('Content-Type', contentType)
  const cookie = request.headers.get('cookie')
  if (cookie) headers.set('Cookie', cookie)
  const origin = request.headers.get('origin')
  if (origin) headers.set('Origin', origin)
  const userAgent = request.headers.get('user-agent')
  if (userAgent && userAgent.length <= 512) headers.set('User-Agent', userAgent)
  return headers
}

function timeoutFor(segments: readonly string[]): number {
  const last = segments[segments.length - 1]
  const previous = segments[segments.length - 2]
  if (segments.length === 5 && segments[3] === 'media' && segments[4] === 'frame') {
    return DEFAULT_FRAME_TIMEOUT_MS
  }
  if (segments[3] === 'assistant' && segments[4] === 'run') {
    return DEFAULT_ASSISTANT_RUN_TIMEOUT_MS
  }
  if (last === 'archive' || (last === 'import' && previous === 'archive')) {
    return DEFAULT_ARCHIVE_TIMEOUT_MS
  }
  return DEFAULT_STANDARD_TIMEOUT_MS
}

async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; tooLarge: boolean; unreadable: boolean }> {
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
        return { ok: false, tooLarge: true, unreadable: false }
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return { ok: false, tooLarge: false, unreadable: true }
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes }
}

async function readRequestBody(
  request: Request,
  method: string,
): Promise<{ ok: true; body: ArrayBuffer | undefined } | { ok: false; response: Response }> {
  if (method === 'GET') return { ok: true, body: undefined }
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
    return { ok: false, response: payloadTooLarge() }
  }
  try {
    const result = await readLimited(request.body, MAX_REQUEST_BYTES)
    if (!result.ok) {
      if (result.tooLarge) return { ok: false, response: payloadTooLarge() }
      return {
        ok: false,
        response: jsonError(400, safeCode('BODY_UNREADABLE'), '请求内容无法读取'),
      }
    }
    const copy = new ArrayBuffer(result.bytes.byteLength)
    new Uint8Array(copy).set(result.bytes)
    return { ok: true, body: copy }
  } catch {
    return {
      ok: false,
      response: jsonError(400, safeCode('BODY_UNREADABLE'), '请求内容无法读取'),
    }
  }
}

function invalidUpstreamResponse(): Response {
  return jsonError(502, safeCode('UPSTREAM_RESPONSE_INVALID'), '业务响应异常，请稍后重试')
}

function upstreamUnavailable(): Response {
  return jsonError(503, safeCode('UPSTREAM_UNAVAILABLE'), '业务服务暂不可用，请稍后重试')
}

function safeContentDisposition(value: string | null): string | undefined {
  if (value === null) return 'attachment; filename="canvas-archive.zip"'
  const trimmed = value.trim()
  return /^attachment; filename="[A-Za-z0-9._-]{1,128}"$/u.test(trimmed) ? trimmed : undefined
}

function safeVersionHeader(value: string | null): string | undefined | null {
  if (value === null) return undefined
  return /^\d{1,12}$/u.test(value) ? value : null
}

async function archiveResponse(upstream: Response): Promise<Response> {
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.startsWith('application/zip')) {
    await upstream.body?.cancel().catch(() => undefined)
    return invalidUpstreamResponse()
  }
  const disposition = safeContentDisposition(upstream.headers.get('content-disposition'))
  const version = safeVersionHeader(upstream.headers.get('x-canvas-version'))
  if (disposition === undefined || version === null) {
    await upstream.body?.cancel().catch(() => undefined)
    return invalidUpstreamResponse()
  }
  const result = await readLimited(upstream.body, MAX_ARCHIVE_RESPONSE_BYTES)
  if (!result.ok) return invalidUpstreamResponse()
  const copy = new ArrayBuffer(result.bytes.byteLength)
  new Uint8Array(copy).set(result.bytes)
  const headers = new Headers({
    'Content-Type': 'application/zip',
    'Content-Disposition': disposition,
    ...SAFE_RESPONSE_HEADERS,
  })
  if (version !== undefined) headers.set('X-Canvas-Version', version)
  return new Response(copy, { status: upstream.status, headers })
}

async function jsonResponse(upstream: Response): Promise<Response> {
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('application/json')) {
    await upstream.body?.cancel().catch(() => undefined)
    return invalidUpstreamResponse()
  }
  const result = await readLimited(upstream.body, MAX_JSON_RESPONSE_BYTES)
  if (!result.ok) return invalidUpstreamResponse()
  const text = new TextDecoder().decode(result.bytes)
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return invalidUpstreamResponse()
    }
  } catch {
    return invalidUpstreamResponse()
  }
  return new Response(text, {
    status: upstream.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...SAFE_RESPONSE_HEADERS,
    },
  })
}

function isArchiveExport(method: string, segments: readonly string[]): boolean {
  return (
    method === 'GET' &&
    segments.length === 4 &&
    segments[2] !== 'import' &&
    segments[2] !== 'export' &&
    segments[2] !== 'archive' &&
    segments[3] === 'archive'
  )
}

function guardCanvasRequest(
  request: Request,
  url: URL,
  method: string,
): { ok: true; segments: string[] } | { ok: false; response: Response } {
  if (!(ALLOWED_METHODS as readonly string[]).includes(method)) {
    return {
      ok: false,
      response: jsonError(405, safeCode('METHOD_NOT_ALLOWED'), '请求方法不受支持', {
        Allow: ALLOWED_METHODS.join(', '),
      }),
    }
  }
  if (method !== 'GET' && !sameOriginRequest(request)) {
    return {
      ok: false,
      response: jsonError(403, safeCode('ORIGIN_FORBIDDEN'), '请求来源不受信任'),
    }
  }
  const segments = parseCanvasSegments(url.pathname)
  if (segments === undefined) {
    return {
      ok: false,
      response: jsonError(400, safeCode('INVALID_PATH'), '请求路径不合法'),
    }
  }
  return { ok: true, segments }
}

type ForwardInput = {
  baseUrl: string
  url: URL
  request: Request
  method: string
  segments: readonly string[]
  body: ArrayBuffer | undefined
}

async function forwardCanvasRequest(input: ForwardInput): Promise<Response | undefined> {
  const init: RequestInit = {
    method: input.method,
    headers: allowedRequestHeaders(input.request),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutFor(input.segments)),
  }
  if (input.body !== undefined) init.body = input.body
  try {
    return await fetch(`${input.baseUrl}${upstreamPathOf(input.segments)}${input.url.search}`, init)
  } catch {
    return undefined
  }
}

async function upstreamResponse(
  upstream: Response,
  method: string,
  segments: readonly string[],
): Promise<Response> {
  if (upstream.status >= 500) {
    await upstream.body?.cancel().catch(() => undefined)
    return upstreamUnavailable()
  }
  if (isArchiveExport(method, segments) && upstream.ok) return archiveResponse(upstream)
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (upstream.ok && contentType.startsWith('application/zip')) return archiveResponse(upstream)
  return jsonResponse(upstream)
}

export async function proxyCanvasArchiveToBusinessApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  const guard = guardCanvasRequest(request, url, method)
  if (!guard.ok) return guard.response
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return upstreamUnavailable()
  const bodyResult = await readRequestBody(request, method)
  if (!bodyResult.ok) return bodyResult.response
  const upstream = await forwardCanvasRequest({
    baseUrl,
    url,
    request,
    method,
    segments: guard.segments,
    body: bodyResult.body,
  })
  if (upstream === undefined) return upstreamUnavailable()
  return upstreamResponse(upstream, method, guard.segments)
}

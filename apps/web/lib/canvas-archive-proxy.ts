import { mediaFileResponse } from './hypit-media-proxy.ts'
import { validPageRequest } from './hypit-media.ts'
import { resolveBusinessApiBase } from './api-base.ts'
import { isCanvasDeriveInput } from './canvas-archive-client.ts'
import { proxyCanvasPreview } from './canvas-archive-preview.ts'
import { canvasPngContentType, canvasPngSignature, isCanvasPng } from './canvas-png-proxy.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'
import { readBoundedResponseText, readBoundedStream, requestSignalWithTimeout } from './proxy-body.ts'
import { resolveWebUploadLimits } from './upload-limits.ts'

const PREFIX = '/api/ic/canvas'
const MAX_SEGMENT_LENGTH = 512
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

const reservedCanvasIds = new Set(['archive', 'import', 'export'])
const assistantListActions = new Set(['grants', 'run', 'changes', 'audit', 'history'])
const assistantChangeVerbs = new Set(['confirm', 'undo', 'reject'])

function validAssistantList(decoded: readonly string[]): boolean {
  return assistantListActions.has(decoded[4] ?? '')
}

function validAssistantChange(decoded: readonly string[]): boolean {
  if (decoded[4] === 'media')
    return ['confirm', 'reject', 'history', 'result', 'file'].includes(decoded[5] ?? '')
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

function validMediaSegments(decoded: readonly string[]): boolean {
  if (decoded[3] !== 'media' || reservedCanvasIds.has(decoded[2] ?? '')) return false
  if (decoded[4] === 'frame') return true
  if (decoded[4] !== 'preview' && decoded[4] !== 'derive' && !isCanvasPng(decoded)) return false
  return [decoded[0], decoded[2]].every((id) => /^[A-Za-z0-9._:-]+$/u.test(id ?? ''))
}

function validStandardSegments(decoded: readonly string[]): boolean {
  if (decoded.length > 5) return false
  if (decoded.length === 5) return validMediaSegments(decoded)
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
  if (segments[3] === 'media') {
    return DEFAULT_FRAME_TIMEOUT_MS
  }
  if (segments[3] === 'assistant' && (segments[4] === 'run' || segments[4] === 'media')) {
    return DEFAULT_ASSISTANT_RUN_TIMEOUT_MS
  }
  if (last === 'archive' || (last === 'import' && previous === 'archive')) {
    return DEFAULT_ARCHIVE_TIMEOUT_MS
  }
  return DEFAULT_STANDARD_TIMEOUT_MS
}

async function readRequestBody(
  request: Request,
  method: string,
  limit: number,
): Promise<{ ok: true; body: ArrayBuffer | undefined } | { ok: false; response: Response }> {
  if (method === 'GET') return { ok: true, body: undefined }
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > limit) {
    await request.body?.cancel().catch(() => undefined)
    return { ok: false, response: payloadTooLarge() }
  }
  try {
    const result = await readBoundedStream(request.body, limit)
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
  const result = await readBoundedStream(upstream.body, resolveWebUploadLimits().canvasArchiveResponseBytes)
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
  const text = await readBoundedResponseText(upstream, resolveWebUploadLimits().canvasJsonResponseBytes)
  if (text === undefined) return invalidUpstreamResponse()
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

function isDerive(segments: readonly string[]) {
  return segments[3] === 'media' && segments[4] === 'derive'
}

function validDerivation(request: Request, url: URL, body: ArrayBuffer | undefined) {
  if (url.search || !body || !/^application\/json(?:;|$)/iu.test(request.headers.get('content-type') ?? ''))
    return false
  try {
    return isCanvasDeriveInput(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)))
  } catch {
    return false
  }
}

function resultPage(segments: readonly string[]) {
  return (
    segments[3] === 'assistant' && segments[4] === 'media' && ['file', 'result'].includes(segments[5] ?? '')
  )
}

function isPreview(segments: readonly string[]) {
  return segments[3] === 'media' && segments[4] === 'preview'
}

function allowedMethodsFor(segments: readonly string[] | undefined): readonly string[] {
  if (segments && (isDerive(segments) || isCanvasPng(segments))) return ['POST']
  return segments && isPreview(segments) ? ['GET'] : ALLOWED_METHODS
}

function guardCanvasRequest(
  request: Request,
  url: URL,
  method: string,
): { ok: true; segments: string[] } | { ok: false; response: Response } {
  const segments = parseCanvasSegments(url.pathname)
  const methods = allowedMethodsFor(segments)
  if (!methods.includes(method)) {
    return {
      ok: false,
      response: jsonError(405, safeCode('METHOD_NOT_ALLOWED'), '请求方法不受支持', {
        Allow: methods.join(', '),
      }),
    }
  }
  if (method !== 'GET' && !sameOriginRequest(request)) {
    return {
      ok: false,
      response: jsonError(403, safeCode('ORIGIN_FORBIDDEN'), '请求来源不受信任'),
    }
  }
  if (segments === undefined) {
    return {
      ok: false,
      response: jsonError(400, safeCode('INVALID_PATH'), '请求路径不合法'),
    }
  }
  if (
    segments[3] === 'assistant' &&
    (segments[4] === 'media' || segments[4] === 'history') &&
    method !== 'POST'
  )
    return { ok: false, response: jsonError(405, safeCode('METHOD_NOT_ALLOWED'), '需要 POST 请求') }
  return { ok: true, segments }
}

type ForwardInput = {
  baseUrl: string
  url: URL
  request: Request
  method: string
  segments: readonly string[]
  body: ArrayBuffer | undefined
  headers: Headers
}

async function forwardCanvasRequest(input: ForwardInput): Promise<Response | undefined> {
  const init: RequestInit = {
    method: input.method,
    headers: input.headers,
    redirect: 'error',
    cache: 'no-store',
    signal: requestSignalWithTimeout(input.request, timeoutFor(input.segments)),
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
  if (resultPage(segments)) return resultResponse(upstream, segments[5])
  if (isCanvasPng(segments)) return jsonResponse(upstream)
  if (isArchiveExport(method, segments) && upstream.ok) return archiveResponse(upstream)
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (upstream.ok && contentType.startsWith('application/zip')) return archiveResponse(upstream)
  return jsonResponse(upstream)
}

async function readCanvasBody(request: Request, url: URL, segments: readonly string[]) {
  const headers = allowedRequestHeaders(request)
  let limit = resolveWebUploadLimits().canvasRequestBytes
  const invalidImage = () => jsonError(400, safeCode('INVALID_PNG'), '画布图片参数或格式无效')
  if (isCanvasPng(segments)) {
    const type = canvasPngContentType(request, url.searchParams)
    if (!type) return invalidImage()
    headers.set('Content-Type', type)
    limit = Math.min(limit, 64 * 1024 * 1024)
  }
  const result = await readRequestBody(request, request.method, limit)
  if (!result.ok) return result.response
  const { body } = result
  if (isCanvasPng(segments) && !canvasPngSignature(body, headers.get('content-type') ?? ''))
    return invalidImage()
  if (resultPage(segments) && !validPageRequest(request, body))
    return jsonError(400, 'INVALID_INPUT', '媒体查询参数无效')
  if (isDerive(segments) && !validDerivation(request, url, body))
    return jsonError(400, safeCode('INVALID_DERIVATION'), '媒体派生参数无效')
  return { body, headers }
}

export async function proxyCanvasArchiveToBusinessApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  const guard = guardCanvasRequest(request, url, method)
  if (!guard.ok) return guard.response
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return upstreamUnavailable()
  if (isPreview(guard.segments)) {
    return proxyCanvasPreview(request, baseUrl + upstreamPathOf(guard.segments))
  }
  const bodyResult = await readCanvasBody(request, url, guard.segments)
  if (bodyResult instanceof Response) return bodyResult
  const upstream = await forwardCanvasRequest({
    baseUrl,
    url,
    request,
    method,
    segments: guard.segments,
    ...bodyResult,
  })
  if (upstream === undefined) return upstreamUnavailable()
  return upstreamResponse(upstream, method, guard.segments)
}
function resultResponse(upstream: Response, action: string | undefined) {
  return action === 'file' && upstream.ok ? mediaFileResponse(upstream) : jsonResponse(upstream)
}

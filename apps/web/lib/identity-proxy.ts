import { historyBody, historyTimeout } from './history-import-policy.ts'
import { requestsModelCny } from './model-money.ts'
import { resolveBusinessApiBase, SESSION_COOKIE_NAME } from './api-base.ts'
import {
  cancelBody,
  openBoundedRequestBody,
  readBoundedStream,
  requestSignalWithTimeout,
  streamingInit,
} from './proxy-body.ts'
import { withinResponseLimit, type ResponseLimit } from './narration-response-limit.ts'
import {
  narrationTaskLimit,
  returnsNarrationPrompts,
  resolveWebUploadLimits,
  returnsNarrationTask,
} from './upload-limits.ts'

export type ProxyKind = 'auth' | 'workbench'

const UPSTREAM_TIMEOUT_MS = 5000
// Popost 同步等待渲染（沙箱预算 115 秒）与产物登记。
const POPOST_RENDER_TIMEOUT_MS = 120_000
const EDITOR_DELIVERY_TIMEOUT_MS = 120_000
const EDIT_APPROVAL_TIMEOUT_MS = 120_000
const NARRATION_CALIBRATION_TIMEOUT_MS = 25_000
const BOOK_STUDIO_TIMEOUT_MS = 360_000
const HYPIT_ANALYSIS_TIMEOUT_MS = 360_000
const HYPIT_MEDIA_TIMEOUT_MS = 120_000
const STREAM_PREFIX_BYTES = 256 * 1024
const MAX_USER_AGENT_LENGTH = 512
const MAX_FILENAME_HEADER_LENGTH = 1024
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function isBookStudioPath(pathname: string): boolean {
  return /\/workbenches\/cy\/books(?:\/|$)/u.test(pathname)
}

function isHypitAnalysisPath(pathname: string): boolean {
  return /\/workbenches\/[^/]+\/projects\/[^/]+\/hypit\/analyze$/u.test(pathname)
}

function isHypitMediaPath(pathname: string, method: string): boolean {
  if (
    method === 'POST' &&
    /^\/api\/workbench\/workspaces\/[^/]+\/workbenches\/ic\/projects\/[^/]+\/hypit\/builds\/prepare$/u.test(
      pathname,
    )
  )
    return true
  return /\/workbenches\/[^/]+\/projects\/[^/]+\/hypit\/(?:import|canvas)$/u.test(pathname)
}

const SAFE_RESPONSE_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers?: Readonly<Record<string, string>>,
): Response {
  return new Response(JSON.stringify({ code, message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SAFE_RESPONSE_HEADERS,
      ...headers,
    },
  })
}

function proxyCode(kind: ProxyKind, suffix: string): string {
  return `${kind === 'auth' ? 'AUTH' : 'WORKBENCH'}_${suffix}`
}

const ALLOWED_SET_COOKIE_NAMES = new Set([
  SESSION_COOKIE_NAME,
  `__Secure-${SESSION_COOKIE_NAME}`,
  'better-auth.session_data',
  '__Secure-better-auth.session_data',
  'better-auth.dont_remember',
  '__Secure-better-auth.dont_remember',
  'better-auth.account_data',
  '__Secure-better-auth.account_data',
])

function isAllowedSetCookie(value: string): boolean {
  const first = value.split(';', 1)[0]?.trim() ?? ''
  const separator = first.indexOf('=')
  if (separator <= 0) return false
  return ALLOWED_SET_COOKIE_NAMES.has(first.slice(0, separator))
}

function isSafeSegment(value: string): boolean {
  if (value.length === 0 || value === '.' || value === '..') return false
  return !value.includes('/') && !value.includes('\\') && !value.includes('\0')
}

function decodeSegment(segment: string): string | undefined {
  try {
    const value = decodeURIComponent(segment)
    return isSafeSegment(value) ? value : undefined
  } catch {
    return undefined
  }
}

function upstreamPath(pathname: string, kind: ProxyKind): string | undefined {
  const prefix = kind === 'auth' ? '/api/auth' : '/api/workbench'
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return undefined
  const decoded: string[] = []
  for (const segment of pathname.slice(prefix.length).split('/').filter(Boolean)) {
    const value = decodeSegment(segment)
    if (!value) return undefined
    decoded.push(value)
  }
  const targetPrefix = kind === 'auth' ? '/api/auth' : '/v1/workbench'
  const suffix = decoded.length === 0 ? '' : `/${decoded.map((value) => encodeURIComponent(value)).join('/')}`
  return `${targetPrefix}${suffix}`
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
  if (userAgent && userAgent.length <= MAX_USER_AGENT_LENGTH) headers.set('User-Agent', userAgent)
  if (requestsModelCny(request)) headers.set('X-Optisensus-Money', 'CNY')
  const fileName = request.headers.get('x-filename')
  if (fileName && fileName.length <= MAX_FILENAME_HEADER_LENGTH) headers.set('X-Filename', fileName)
  return headers
}

function configuredWebOrigin(): string | undefined {
  const raw = process.env.OPTISENSUS_PUBLIC_WEB_URL?.trim()
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined
  } catch {
    return undefined
  }
}

function forwardedProtocol(request: Request, fallback: string): string {
  const raw = request.headers.get('x-forwarded-proto')?.split(',', 1)[0]?.trim().toLowerCase()
  return raw === 'http' || raw === 'https' ? `${raw}:` : fallback
}

function originFromHost(protocol: string, host: string | undefined): string | undefined {
  if (!host || /[\s@/\\?#]/u.test(host)) return undefined
  try {
    const candidate = new URL(`${protocol}//${host}`)
    return candidate.host ? candidate.origin : undefined
  } catch {
    return undefined
  }
}

function expectedRequestOrigin(request: Request): string | undefined {
  const configured = configuredWebOrigin()
  if (configured) return configured
  const url = new URL(request.url)
  const protocol = forwardedProtocol(request, url.protocol)
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',', 1)[0]?.trim()
  const host = forwardedHost || request.headers.get('host')?.trim()
  return host === undefined ? url.origin : originFromHost(protocol, host)
}

export function sameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false
  const rawOrigin = request.headers.get('origin')?.trim()
  if (!rawOrigin) return true
  let origin: string
  try {
    origin = new URL(rawOrigin).origin
  } catch {
    return false
  }
  const expected = expectedRequestOrigin(request)
  return expected !== undefined && origin === expected
}

async function safeUpstreamBody(upstream: Response, limit: ResponseLimit): Promise<string | undefined> {
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('application/json')) {
    await cancelBody(upstream)
    return undefined
  }
  const result = await readBoundedStream(upstream.body, typeof limit === 'number' ? limit : limit.maximum)
  if (!result.ok) return undefined
  const text = new TextDecoder().decode(result.bytes)
  try {
    const parsed: unknown = JSON.parse(text)
    if (!withinResponseLimit(limit, result.bytes.length, parsed)) return undefined
  } catch {
    return undefined
  }
  return text
}

function responseHeaders(kind: ProxyKind, upstream: Response): Headers {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SAFE_RESPONSE_HEADERS,
  })
  if (kind !== 'auth') return headers
  for (const cookie of upstream.headers.getSetCookie()) {
    if (isAllowedSetCookie(cookie)) headers.append('Set-Cookie', cookie)
  }
  return headers
}

function isNarrationPromptsPath(pathname: string): boolean {
  return /^\/api\/workbench\/workspaces\/[^/]+\/workbenches\/jm\/projects\/[^/]+\/jm\/tasks\/[^/]+\/(?:prompts|tour(?:\/(?:history|optimize))?)$/u.test(
    pathname,
  )
}

function isNarrationDraftPath(pathname: string): boolean {
  return /^\/api\/workbench\/workspaces\/[^/]+\/workbenches\/jm\/projects\/[^/]+\/jm\/tasks\/[^/]+\/draft$/u.test(
    pathname,
  )
}

function responseBodyLimit(
  kind: ProxyKind,
  pathname: string,
  method: string,
  success: boolean,
): ResponseLimit {
  const limits = resolveWebUploadLimits()
  if (kind === 'auth') return limits.authResponseBytes
  if (
    /^\/api\/workbench\/workspaces\/[\w-]+\/workbenches\/(?:ic|cy|jm)\/bundles(?:\/(?:bnd|bcp)_[a-f0-9-]+(?:\/(?:copy|save))?)?$/u.test(
      pathname,
    )
  )
    return 8 * 1024 * 1024
  if (isBookStudioPath(pathname)) return limits.bookStudioResponseBytes
  if (success && returnsNarrationPrompts(pathname, method)) return narrationTaskLimit(limits, true)
  if (isNarrationPromptsPath(pathname)) return limits.narrationPromptsResponseBytes
  if (isNarrationDraftPath(pathname)) return limits.draftResponseBytes
  if (success && returnsNarrationTask(pathname, method)) return narrationTaskLimit(limits)
  return limits.workbenchResponseBytes
}

async function proxyUpstreamResponse(
  kind: ProxyKind,
  upstream: Response,
  pathname: string,
  method: string,
): Promise<Response> {
  if (upstream.status >= 500) {
    await cancelBody(upstream)
    return jsonError(503, proxyCode(kind, 'UPSTREAM_UNAVAILABLE'), '业务服务暂不可用，请稍后重试')
  }
  const responseLimit = responseBodyLimit(kind, pathname, method, upstream.ok)
  const text = await safeUpstreamBody(upstream, responseLimit)
  if (text === undefined) {
    return jsonError(502, proxyCode(kind, 'UPSTREAM_RESPONSE_INVALID'), '业务响应异常，请稍后重试')
  }
  return new Response(text, {
    status: upstream.status,
    headers: responseHeaders(kind, upstream),
  })
}

type BodyResult =
  | { ok: true; body: ArrayBuffer | ReadableStream<Uint8Array> | undefined; streaming: boolean }
  | { ok: false; response: Response }

function tooLarge(kind: ProxyKind): Response {
  return jsonError(413, proxyCode(kind, 'PAYLOAD_TOO_LARGE'), '请求内容过大')
}

function requestBodyLimit(kind: ProxyKind, bookStudio: boolean, draft: boolean): number {
  const limits = resolveWebUploadLimits()
  if (bookStudio) return limits.bookStudioRequestBytes
  if (draft) return limits.draftRequestBytes
  return kind === 'auth' ? limits.authRequestBytes : limits.workbenchRequestBytes
}

function bodyReadFailure(kind: ProxyKind, tooLargeBody: boolean): Response {
  return tooLargeBody
    ? tooLarge(kind)
    : jsonError(400, proxyCode(kind, 'BODY_UNREADABLE'), '请求内容无法读取')
}

async function readProxyBody(
  request: Request,
  kind: ProxyKind,
  method: string,
  pathname: string,
): Promise<BodyResult> {
  if (method === 'GET' || method === 'HEAD') return { ok: true, body: undefined, streaming: false }
  const book = kind === 'workbench' && isBookStudioPath(pathname)
  const draft = method === 'POST' && kind === 'workbench' && isNarrationDraftPath(pathname)
  const { limit, stream } = historyBody(pathname, method, requestBodyLimit(kind, book, draft), book)
  if (stream) {
    const opened = await openBoundedRequestBody(request, limit, STREAM_PREFIX_BYTES, () => undefined)
    if (!opened.ok) return { ok: false, response: bodyReadFailure(kind, opened.tooLarge) }
    return { ok: true, body: opened.body, streaming: opened.streaming }
  }
  return bufferedBody(request, kind, limit, draft)
}

async function bufferedBody(
  request: Request,
  kind: ProxyKind,
  limit: number,
  draft: boolean,
): Promise<BodyResult> {
  const result = await readBoundedStream(request.body, limit)
  if (!result.ok) {
    const response =
      draft && result.tooLarge
        ? jsonError(413, 'JM_DRAFT_TOO_LARGE', '草稿内容过大')
        : bodyReadFailure(kind, result.tooLarge)
    return { ok: false, response }
  }
  if (result.bytes.byteLength === 0) return { ok: true, body: undefined, streaming: false }
  const copy = new ArrayBuffer(result.bytes.byteLength)
  new Uint8Array(copy).set(result.bytes)
  return { ok: true, body: copy, streaming: false }
}

type ForwardContext = {
  kind: ProxyKind
  baseUrl: string
  url: URL
  path: string
  method: string
  request: Request
  body: ArrayBuffer | ReadableStream<Uint8Array> | undefined
  streaming: boolean
}

function isPopostRenderRequest(pathname: string, method: string): boolean {
  return (
    method === 'POST' &&
    /^\/api\/workbench\/workspaces\/[^/]+\/workbenches\/ic\/projects\/[^/]+\/popost\/projects\/[^/]+\/(?:previews|renders(?:\/[^/]+\/retry)?)$/u.test(
      pathname,
    )
  )
}

export function upstreamTimeoutMs(kind: ProxyKind, pathname: string, method = 'GET'): number {
  if (kind !== 'workbench') return UPSTREAM_TIMEOUT_MS
  if (isPopostRenderRequest(pathname, method)) return POPOST_RENDER_TIMEOUT_MS
  if (/\/editor\/(?:handoffs|exports)(?:\/|$)/u.test(pathname)) return EDITOR_DELIVERY_TIMEOUT_MS
  if (/\/edits(?:\/|$)/u.test(pathname)) return EDIT_APPROVAL_TIMEOUT_MS
  if (
    /\/jm\/tasks\/[^/]+\/(?:calibrate|tail-frame|first-segment\/complete|copy-appearance|wardrobe\/extract|references\/[^/]+\/attach|references\/[^/]+\/uploads\/[^/]+\/complete)$/u.test(
      pathname,
    )
  ) {
    return NARRATION_CALIBRATION_TIMEOUT_MS
  }
  if (isBookStudioPath(pathname)) return BOOK_STUDIO_TIMEOUT_MS
  if (isHypitAnalysisPath(pathname)) return HYPIT_ANALYSIS_TIMEOUT_MS
  if (isHypitMediaPath(pathname, method)) return HYPIT_MEDIA_TIMEOUT_MS
  return historyTimeout(pathname, method, UPSTREAM_TIMEOUT_MS)
}

async function forwardToUpstream(context: ForwardContext): Promise<Response | undefined> {
  try {
    return await fetch(
      `${context.baseUrl}${context.path}${context.url.search}`,
      streamingInit(
        {
          method: context.method,
          headers: allowedRequestHeaders(context.request),
          ...(context.body === undefined ? {} : { body: context.body }),
          redirect: 'error',
          cache: 'no-store',
          signal: requestSignalWithTimeout(
            context.request,
            upstreamTimeoutMs(context.kind, context.url.pathname, context.method),
          ),
        },
        context.streaming,
      ),
    )
  } catch {
    return undefined
  }
}

function methodNotAllowed(kind: ProxyKind, method: string): Response | undefined {
  const allowedMethods = kind === 'auth' ? ['GET', 'POST'] : ['GET', 'POST', 'PUT', 'PATCH']
  if (allowedMethods.includes(method)) return undefined
  return jsonError(405, proxyCode(kind, 'METHOD_NOT_ALLOWED'), '请求方法不受支持', {
    Allow: allowedMethods.join(', '),
  })
}

export async function proxyToBusinessApi(request: Request, kind: ProxyKind): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  const rejected = methodNotAllowed(kind, method)
  if (rejected) return rejected
  if (UNSAFE_METHODS.has(method) && !sameOriginRequest(request)) {
    return jsonError(403, proxyCode(kind, 'ORIGIN_FORBIDDEN'), '请求来源不受信任')
  }
  const path = upstreamPath(url.pathname, kind)
  if (!path) return jsonError(400, proxyCode(kind, 'INVALID_PATH'), '请求路径不合法')
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) {
    return jsonError(503, proxyCode(kind, 'UPSTREAM_UNAVAILABLE'), '业务服务暂不可用，请稍后重试')
  }
  const bodyResult = await readProxyBody(request, kind, method, url.pathname)
  if (!bodyResult.ok) return bodyResult.response
  const upstream = await forwardToUpstream({
    kind,
    baseUrl,
    url,
    path,
    method,
    request,
    body: bodyResult.body,
    streaming: bodyResult.streaming,
  })
  if (!upstream) {
    return jsonError(503, proxyCode(kind, 'UPSTREAM_UNAVAILABLE'), '业务服务暂不可用，请稍后重试')
  }
  return proxyUpstreamResponse(kind, upstream, url.pathname, method)
}

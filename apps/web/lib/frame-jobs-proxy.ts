import { resolveBusinessApiBase } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'
import { targetForUrl, type ProxyTarget } from './frame-jobs-route.ts'

const MAX_JSON_BYTES = 1024 * 1024
const MAX_PART_BYTES = 64 * 1024 * 1024
const SAFE_RESPONSE_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const
const STREAM_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-store, no-transform',
  'X-Accel-Buffering': 'no',
  ...SAFE_RESPONSE_HEADERS,
} as const
const BINARY_CACHE_HEADERS = {
  'Cache-Control': 'no-store',
  ...SAFE_RESPONSE_HEADERS,
} as const

function addHeader(
  headers: Headers,
  request: Request,
  sourceName: string,
  targetName: string,
  maxLength: number,
): void {
  const value = request.headers.get(sourceName)
  if (value === null || value.length === 0 || value.length > maxLength) return
  headers.set(targetName, value)
}

function upstreamHeaders(
  request: Request,
  hasBody: boolean,
  stream: boolean,
  contentTypeOverride?: string,
): Headers {
  const accept =
    request.headers.get('accept') ??
    (stream ? 'text/event-stream' : contentTypeOverride === undefined ? 'application/json' : '*/*')
  const headers = new Headers({ Accept: accept })
  if (hasBody) {
    headers.set(
      'Content-Type',
      contentTypeOverride ?? request.headers.get('content-type') ?? 'application/json',
    )
  }
  addHeader(headers, request, 'cookie', 'Cookie', 16_384)
  addHeader(headers, request, 'origin', 'Origin', 2_048)
  addHeader(headers, request, 'user-agent', 'User-Agent', 512)
  addHeader(headers, request, 'last-event-id', 'Last-Event-ID', 64)
  addHeader(headers, request, 'range', 'Range', 128)
  return headers
}

type BodyRead = { ok: true; body: ArrayBuffer | undefined } | { ok: false; response: Response }

async function readBody(request: Request, method: string, target: ProxyTarget): Promise<BodyRead> {
  if (method !== 'POST') return { ok: true, body: undefined }
  const limit = target.kind === 'part' ? MAX_PART_BYTES : MAX_JSON_BYTES
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > limit) {
    return { ok: false, response: jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大') }
  }
  try {
    const body = await request.arrayBuffer()
    if (body.byteLength > limit) {
      return { ok: false, response: jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大') }
    }
    return { ok: true, body: body.byteLength === 0 ? undefined : body }
  } catch {
    return { ok: false, response: jsonError(400, 'FRAME_JOB_BODY_UNREADABLE', '请求内容无法读取') }
  }
}

function jsonHeaders(): Headers {
  return new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SAFE_RESPONSE_HEADERS,
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validJsonObject(text: string): boolean {
  try {
    return isRecord(JSON.parse(text))
  } catch {
    return false
  }
}

function stripUploadGrant(text: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    if (!isRecord(parsed)) return undefined
    const upload = parsed.upload
    if (!isRecord(upload)) return text
    const clone = { ...upload }
    delete clone.uploadGrant
    return JSON.stringify({ ...parsed, upload: clone })
  } catch {
    return undefined
  }
}

async function proxyJson(upstream: Response, stripGrant = false): Promise<Response> {
  if (upstream.status >= 500) {
    return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  let text: string
  try {
    text = await upstream.text()
  } catch {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  if (!validJsonObject(text)) {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  const safeText = stripGrant ? stripUploadGrant(text) : text
  if (safeText === undefined) {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  return new Response(safeText, { status: upstream.status, headers: jsonHeaders() })
}

function proxyStream(upstream: Response): Response {
  if (upstream.status >= 500 || !upstream.body) {
    return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  return new Response(upstream.body, { status: 200, headers: new Headers(STREAM_HEADERS) })
}

const SAFE_BINARY_TYPE =
  /^(?:video\/[A-Za-z0-9.+-]+|image\/(?:jpeg|png|webp)|application\/octet-stream)(?:\s*;.*)?$/iu
const SAFE_CONTENT_RANGE = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/u
const SAFE_CONTENT_LENGTH = /^\d{1,12}$/u
const SAFE_DISPOSITION = /^inline(?:; filename="[A-Za-z0-9._-]{1,120}")?$/u

type HeaderRule = {
  readonly source: string
  readonly target: string
  readonly pattern: RegExp
  readonly fixed?: string
}

const BINARY_HEADER_RULES: readonly HeaderRule[] = [
  { source: 'accept-ranges', target: 'Accept-Ranges', pattern: /^bytes$/iu, fixed: 'bytes' },
  { source: 'content-range', target: 'Content-Range', pattern: SAFE_CONTENT_RANGE },
  { source: 'content-length', target: 'Content-Length', pattern: SAFE_CONTENT_LENGTH },
  { source: 'content-disposition', target: 'Content-Disposition', pattern: SAFE_DISPOSITION },
]

function copyBinaryHeader(headers: Headers, upstream: Response, rule: HeaderRule): void {
  const value = upstream.headers.get(rule.source)?.trim()
  if (value === undefined || !rule.pattern.test(value)) return
  headers.set(rule.target, rule.fixed ?? value)
}

function binaryHeaders(upstream: Response): Headers | undefined {
  const contentType = upstream.headers.get('content-type') ?? ''
  if (!SAFE_BINARY_TYPE.test(contentType)) return undefined
  const headers = new Headers({
    'Content-Type': contentType.split(';', 1)[0]!.trim().toLowerCase(),
    ...BINARY_CACHE_HEADERS,
  })
  for (const rule of BINARY_HEADER_RULES) copyBinaryHeader(headers, upstream, rule)
  return headers
}

function binaryStatusOk(status: number): boolean {
  return status === 200 || status === 206 || status === 416
}

async function proxyBinary(upstream: Response): Promise<Response> {
  const contentType = upstream.headers.get('content-type')?.toLowerCase() ?? ''
  if (contentType.includes('application/json')) return proxyJson(upstream)
  if (upstream.status >= 500) {
    return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  if (!binaryStatusOk(upstream.status)) {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  const headers = binaryHeaders(upstream)
  if (headers === undefined || (upstream.status !== 416 && !upstream.body)) {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  return new Response(upstream.status === 416 ? null : upstream.body, {
    status: upstream.status,
    headers,
  })
}

type UploadGrant = { readonly url: string; readonly contentType: string }
type GrantAttempt =
  | { readonly kind: 'grant'; readonly grant: UploadGrant }
  | { readonly kind: 'response'; readonly response: Response }

function validGrantUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function grantPair(payload: unknown): { rawUrl: string; contentType: string } | undefined {
  if (!isRecord(payload)) return undefined
  const upload = payload.upload
  if (!isRecord(upload)) return undefined
  const grant = upload.uploadGrant
  const rawUrl = isRecord(grant) ? grant.url : undefined
  const contentType = upload.contentType
  if (typeof rawUrl !== 'string' || typeof contentType !== 'string') return undefined
  return { rawUrl, contentType }
}

function grantUrlOf(payload: unknown): UploadGrant | undefined {
  const pair = grantPair(payload)
  if (pair === undefined || !validGrantUrl(pair.rawUrl)) return undefined
  return { url: pair.rawUrl, contentType: pair.contentType }
}

type UploadPartInput = {
  readonly request: Request
  readonly baseUrl: string
  readonly path: string
  readonly body: ArrayBuffer
  readonly uploadId: string
  readonly partNumber: number
}

function upstreamError(): Response {
  return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
}

function unavailableResponse(): Response {
  return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
}

async function grantAttemptFor(input: UploadPartInput): Promise<GrantAttempt> {
  const grantPath = input.path.replace(/\/parts\/\d+$/u, '/grant')
  const response = await fetch(`${input.baseUrl}${grantPath}`, {
    method: 'POST',
    headers: upstreamHeaders(input.request, false, false),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    if (response.status >= 500) return { kind: 'response', response: unavailableResponse() }
    return { kind: 'response', response: await proxyJson(response) }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { kind: 'response', response: upstreamError() }
  }
  const grant = grantUrlOf(payload)
  if (grant === undefined) return { kind: 'response', response: upstreamError() }
  return { kind: 'grant', grant }
}

function uploadUrlOf(grantUrl: string, partNumber: number): string {
  const separator = grantUrl.includes('?') ? '&' : '?'
  return `${grantUrl}${separator}partNumber=${partNumber}`
}

async function uploadErrorResponse(uploaded: Response): Promise<Response> {
  const text = await uploaded.text().catch(() => '')
  if (!validJsonObject(text)) return upstreamError()
  return new Response(text, { status: uploaded.status, headers: jsonHeaders() })
}

async function pushUploadPart(input: UploadPartInput, grant: UploadGrant): Promise<Response> {
  const uploaded = await fetch(uploadUrlOf(grant.url, input.partNumber), {
    method: 'PUT',
    headers: { 'Content-Type': grant.contentType },
    body: input.body as unknown as BodyInit,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  })
  if (uploaded.status >= 500) return unavailableResponse()
  if (!uploaded.ok) return uploadErrorResponse(uploaded)
  return new Response(
    JSON.stringify({ status: 'ok', partNumber: input.partNumber, uploadId: input.uploadId }),
    {
      status: 200,
      headers: jsonHeaders(),
    },
  )
}

async function uploadPartWithBase(input: UploadPartInput): Promise<Response> {
  try {
    const attempt = await grantAttemptFor(input)
    if (attempt.kind === 'response') return attempt.response
    return await pushUploadPart(input, attempt.grant)
  } catch {
    if (input.request.signal.aborted) return jsonError(499, 'FRAME_JOB_ABORTED', '请求已取消')
    return unavailableResponse()
  }
}

async function relayTargetResponse(target: ProxyTarget, upstream: Response): Promise<Response> {
  if (target.kind === 'stream') return proxyStream(upstream)
  if (target.kind === 'binary') return proxyBinary(upstream)
  return proxyJson(upstream, target.stripUploadGrant === true)
}

async function forward(
  request: Request,
  baseUrl: string,
  target: ProxyTarget,
  search: string,
  body: ArrayBuffer | undefined,
): Promise<Response> {
  if (target.kind === 'part') {
    if (target.uploadId === undefined || target.partNumber === undefined) {
      return jsonError(400, 'FRAME_JOB_INVALID_PATH', '请求路径不合法')
    }
    return uploadPartWithBase({
      request,
      baseUrl,
      path: target.path,
      body: body ?? new ArrayBuffer(0),
      uploadId: target.uploadId,
      partNumber: target.partNumber,
    })
  }
  try {
    const upstream = await fetch(`${baseUrl}${target.path}${search}`, {
      method: request.method.toUpperCase(),
      headers: upstreamHeaders(request, body !== undefined, target.kind === 'stream'),
      ...(body === undefined ? {} : { body }),
      redirect: 'error',
      cache: 'no-store',
      signal: target.kind === 'stream' ? request.signal : AbortSignal.timeout(30_000),
    })
    return await relayTargetResponse(target, upstream)
  } catch {
    if (request.signal.aborted) return jsonError(499, 'FRAME_JOB_ABORTED', '请求已取消')
    return unavailableResponse()
  }
}

function methodGate(request: Request, method: string, target: ProxyTarget): Response | undefined {
  if (method === 'POST' && !sameOriginRequest(request)) {
    return jsonError(403, 'FRAME_JOB_ORIGIN_FORBIDDEN', '请求来源不受信任')
  }
  if (method === 'POST' && !target.allowPost) {
    return jsonError(405, 'FRAME_JOB_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'GET' })
  }
  if (method === 'GET' && target.kind === 'part') {
    return jsonError(405, 'FRAME_JOB_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'POST' })
  }
  return undefined
}

export async function proxyFrameJobsToBusinessApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  if (method !== 'GET' && method !== 'POST') {
    return jsonError(405, 'FRAME_JOB_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'GET, POST' })
  }
  const target = targetForUrl(url)
  if (!target) return jsonError(400, 'FRAME_JOB_INVALID_PATH', '请求路径不合法')
  const blocked = methodGate(request, method, target)
  if (blocked) return blocked
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return unavailableResponse()
  const body = await readBody(request, method, target)
  if (!body.ok) return body.response
  return forward(request, baseUrl, target, url.search, body.body)
}

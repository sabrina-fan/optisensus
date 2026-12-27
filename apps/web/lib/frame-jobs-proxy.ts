import { directGrant, uploadFailure } from './upload-grant.ts'
import { resolveBusinessApiBase } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'
import { binaryHeaders, binaryStatusOk } from './frame-jobs-binary.ts'
import { targetForUrl, type ProxyTarget } from './frame-jobs-route.ts'
import {
  cancelBody,
  declaredLengthExceeds,
  openBoundedRequestBody,
  readBoundedResponseText,
  readBoundedStream,
  requestSignalWithTimeout,
  streamingInit,
} from './proxy-body.ts'
import { resolveWebUploadLimits } from './upload-limits.ts'

const STREAM_PREFIX_BYTES = 256 * 1024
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

async function readBody(request: Request, method: string): Promise<BodyRead> {
  if (method !== 'POST') return { ok: true, body: undefined }
  const limit = resolveWebUploadLimits().frameJobsJsonBytes
  if (declaredLengthExceeds(request, limit)) {
    await request.body?.cancel().catch(() => undefined)
    return { ok: false, response: jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大') }
  }
  const result = await readBoundedStream(request.body, limit)
  if (!result.ok) {
    return {
      ok: false,
      response: result.tooLarge
        ? jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大')
        : jsonError(400, 'FRAME_JOB_BODY_UNREADABLE', '请求内容无法读取'),
    }
  }
  if (result.bytes.byteLength === 0) return { ok: true, body: undefined }
  const copy = new ArrayBuffer(result.bytes.byteLength)
  new Uint8Array(copy).set(result.bytes)
  return { ok: true, body: copy }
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
    const grant = clone.uploadGrant
    if (!isRecord(grant) || typeof grant.url !== 'string') return undefined
    if (!directGrant({ ...grant, url: grant.url })) delete clone.uploadGrant
    return JSON.stringify({ ...parsed, upload: clone })
  } catch {
    return undefined
  }
}

async function proxyJson(upstream: Response, stripGrant = false): Promise<Response> {
  if (upstream.status >= 500) {
    await cancelBody(upstream)
    return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  const text = await readBoundedResponseText(upstream, resolveWebUploadLimits().frameJobsJsonBytes)
  if (text === undefined) {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  if (!validJsonObject(text)) {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  if (stripGrant && !upstream.ok)
    return Response.json(uploadFailure(upstream.status, JSON.parse(text)), {
      status: upstream.status,
      headers: jsonHeaders(),
    })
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
    return (
      !parsed.searchParams.has('transport') && (parsed.protocol === 'http:' || parsed.protocol === 'https:')
    )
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
  readonly body: ArrayBuffer | ReadableStream<Uint8Array> | undefined
  readonly streaming: boolean
  readonly tooLarge: () => boolean
  readonly uploadId: string
  readonly partNumber: number
}

async function cancelOpenedBody(body: UploadPartInput['body']): Promise<void> {
  if (body instanceof ReadableStream) await body.cancel().catch(() => undefined)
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
    signal: requestSignalWithTimeout(input.request, 15_000),
  })
  if (!response.ok) {
    if (response.status >= 500) return { kind: 'response', response: unavailableResponse() }
    return { kind: 'response', response: await proxyJson(response, true) }
  }
  const text = await readBoundedResponseText(response, resolveWebUploadLimits().frameJobsJsonBytes)
  if (text === undefined) return { kind: 'response', response: upstreamError() }
  let payload: unknown
  try {
    payload = JSON.parse(text)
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
  const text = await readBoundedResponseText(uploaded, resolveWebUploadLimits().partResponseBytes)
  if (text === undefined || !validJsonObject(text)) return upstreamError()
  return Response.json(uploadFailure(uploaded.status, JSON.parse(text)), {
    status: uploaded.status,
    headers: jsonHeaders(),
  })
}

async function pushUploadPart(input: UploadPartInput, grant: UploadGrant): Promise<Response> {
  const uploaded = await fetch(
    uploadUrlOf(grant.url, input.partNumber),
    streamingInit(
      {
        method: 'PUT',
        headers: { 'Content-Type': grant.contentType },
        body: (input.body ?? new Uint8Array()) as unknown as BodyInit,
        redirect: 'error',
        cache: 'no-store',
        signal: requestSignalWithTimeout(input.request, 30_000),
      },
      input.streaming,
    ),
  )
  if (uploaded.status >= 500) {
    await cancelBody(uploaded)
    return unavailableResponse()
  }
  if (!uploaded.ok) return uploadErrorResponse(uploaded)
  await cancelBody(uploaded)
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
    if (attempt.kind === 'response') {
      await cancelOpenedBody(input.body)
      return attempt.response
    }
    return await pushUploadPart(input, attempt.grant)
  } catch {
    await cancelOpenedBody(input.body)
    if (input.tooLarge()) {
      return jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大')
    }
    if (input.request.signal.aborted) return jsonError(499, 'FRAME_JOB_ABORTED', '请求已取消')
    return unavailableResponse()
  }
}

async function relayTargetResponse(target: ProxyTarget, upstream: Response): Promise<Response> {
  if (target.kind === 'stream') return proxyStream(upstream)
  if (target.kind === 'binary') return proxyBinary(upstream)
  return proxyJson(upstream, target.stripUploadGrant === true)
}

async function forwardPart(
  request: Request,
  baseUrl: string,
  target: ProxyTarget,
  uploadId: string,
  partNumber: number,
): Promise<Response> {
  const limit = resolveWebUploadLimits().frameJobsPartBytes
  let tooLarge = false
  const opened = await openBoundedRequestBody(request, limit, STREAM_PREFIX_BYTES, () => {
    tooLarge = true
  })
  if (!opened.ok) {
    return opened.tooLarge
      ? jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大')
      : jsonError(400, 'FRAME_JOB_BODY_UNREADABLE', '请求内容无法读取')
  }
  return uploadPartWithBase({
    request,
    baseUrl,
    path: target.path,
    body: opened.body,
    streaming: opened.streaming,
    tooLarge: () => tooLarge,
    uploadId,
    partNumber,
  })
}

async function forward(
  request: Request,
  baseUrl: string,
  target: ProxyTarget,
  search: string,
  body: ArrayBuffer | undefined,
): Promise<Response> {
  try {
    const upstream = await fetch(
      `${baseUrl}${target.path}${search}`,
      streamingInit(
        {
          method: request.method.toUpperCase(),
          headers: upstreamHeaders(request, body !== undefined, target.kind === 'stream'),
          ...(body === undefined ? {} : { body }),
          redirect: 'error',
          cache: 'no-store',
          signal: target.kind === 'stream' ? request.signal : requestSignalWithTimeout(request, 30_000),
        },
        false,
      ),
    )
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
  if (method === 'GET' && (target.kind === 'part' || target.path.endsWith('/grant'))) {
    return jsonError(405, 'FRAME_JOB_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'POST' })
  }
  return undefined
}

async function forwardPartRequest(request: Request, baseUrl: string, target: ProxyTarget): Promise<Response> {
  if (target.uploadId === undefined || target.partNumber === undefined) {
    return jsonError(400, 'FRAME_JOB_INVALID_PATH', '请求路径不合法')
  }
  const limit = resolveWebUploadLimits().frameJobsPartBytes
  if (declaredLengthExceeds(request, limit)) {
    await request.body?.cancel().catch(() => undefined)
    return jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大')
  }
  return forwardPart(request, baseUrl, target, target.uploadId, target.partNumber)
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
  if (target.kind === 'part') return forwardPartRequest(request, baseUrl, target)
  const body = await readBody(request, method)
  if (!body.ok) return body.response
  return forward(request, baseUrl, target, url.search, body.body)
}

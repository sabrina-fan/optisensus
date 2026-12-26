import { resolveBusinessApiBase } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'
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

const PREFIX = '/api/cy/library/'
const SAFE_HEADERS = [
  'x-library-path',
  'x-library-category',
  'x-library-purpose',
  'x-library-book-id',
  'x-library-expected-sha256',
  'x-library-hidden',
] as const
const STREAM_PREFIX_BYTES = 256 * 1024
const SAFE_RESPONSE_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
} as const

function decodeSegment(raw: string): string | undefined {
  try {
    const value = decodeURIComponent(raw)
    if (value.length === 0 || value === '.' || value === '..' || value.length > 512) return undefined
    return /[/\\\0]/u.test(value) ? undefined : value
  } catch {
    return undefined
  }
}

function decodedSegments(url: URL): string[] | undefined {
  if (!url.pathname.startsWith(PREFIX)) return undefined
  const rawSegments = url.pathname
    .slice(PREFIX.length)
    .split('/')
    .filter((part) => part.length > 0)
  if (rawSegments.length < 7) return undefined
  const decoded = rawSegments.map(decodeSegment)
  return decoded.some((part) => part === undefined) ? undefined : (decoded as string[])
}

function targetPathOf(url: URL): string | undefined {
  const parts = decodedSegments(url)
  if (!parts) return undefined
  const [workspaceId, workbenches, workbench, projects, projectId, library, ...rest] = parts
  if (
    workbenches !== 'workbenches' ||
    workbench !== 'cy' ||
    projects !== 'projects' ||
    library !== 'library'
  ) {
    return undefined
  }
  if (!workspaceId || !projectId || rest.length === 0) return undefined
  const suffix = rest.map(encodeURIComponent).join('/')
  return `/v1/workbench/workspaces/${encodeURIComponent(workspaceId)}/workbenches/cy/projects/${encodeURIComponent(projectId)}/library/${suffix}`
}

function allowedMethods(method: string): boolean {
  return method === 'GET' || method === 'POST' || method === 'DELETE'
}

function addPresentHeader(
  headers: Headers,
  request: Request,
  sourceName: string,
  targetName: string,
  maxLength: number,
): void {
  const value = request.headers.get(sourceName)
  if (value === null || value.length > maxLength) return
  headers.set(targetName, value)
}

function upstreamHeaders(request: Request, hasBody: boolean): Headers {
  const accept = request.headers.get('accept') ?? 'application/json'
  const headers = new Headers({ Accept: accept })
  if (hasBody) {
    headers.set('Content-Type', request.headers.get('content-type') ?? 'application/octet-stream')
  }
  addPresentHeader(headers, request, 'cookie', 'Cookie', 16_384)
  addPresentHeader(headers, request, 'origin', 'Origin', 2_048)
  addPresentHeader(headers, request, 'user-agent', 'User-Agent', 512)
  for (const name of SAFE_HEADERS) addPresentHeader(headers, request, name, name, 4096)
  return headers
}

type BodyResult =
  | { ok: true; body: ArrayBuffer | ReadableStream<Uint8Array> | undefined; streaming: boolean }
  | { ok: false; response: Response }

async function readBody(request: Request, method: string, path: string): Promise<BodyResult> {
  if (method !== 'POST') return { ok: true, body: undefined, streaming: false }
  const limits = resolveWebUploadLimits()
  const upload = path.endsWith('/items')
  if (upload) {
    const opened = await openBoundedRequestBody(
      request,
      limits.libraryUploadBytes,
      STREAM_PREFIX_BYTES,
      () => undefined,
    )
    if (!opened.ok) {
      return {
        ok: false,
        response: opened.tooLarge
          ? jsonError(413, 'LIBRARY_PAYLOAD_TOO_LARGE', '请求内容过大')
          : jsonError(400, 'LIBRARY_BODY_UNREADABLE', '请求内容无法读取'),
      }
    }
    return { ok: true, body: opened.body, streaming: opened.streaming }
  }
  if (declaredLengthExceeds(request, limits.libraryJsonBytes)) {
    await request.body?.cancel().catch(() => undefined)
    return { ok: false, response: jsonError(413, 'LIBRARY_PAYLOAD_TOO_LARGE', '请求内容过大') }
  }
  const result = await readBoundedStream(request.body, limits.libraryJsonBytes)
  if (!result.ok) {
    return {
      ok: false,
      response: result.tooLarge
        ? jsonError(413, 'LIBRARY_PAYLOAD_TOO_LARGE', '请求内容过大')
        : jsonError(400, 'LIBRARY_BODY_UNREADABLE', '请求内容无法读取'),
    }
  }
  if (result.bytes.byteLength === 0) return { ok: true, body: undefined, streaming: false }
  const copy = new ArrayBuffer(result.bytes.byteLength)
  new Uint8Array(copy).set(result.bytes)
  return { ok: true, body: copy, streaming: false }
}

function responseHeaders(): Headers {
  return new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SAFE_RESPONSE_HEADERS,
  })
}

async function proxyResponse(upstream: Response): Promise<Response> {
  if (upstream.status >= 500) {
    await cancelBody(upstream)
    return jsonError(503, 'LIBRARY_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  const text = await readBoundedResponseText(upstream, resolveWebUploadLimits().libraryJsonBytes)
  if (text === undefined) {
    return jsonError(502, 'LIBRARY_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return jsonError(502, 'LIBRARY_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
    }
    return new Response(text, { status: upstream.status, headers: responseHeaders() })
  } catch {
    return jsonError(502, 'LIBRARY_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
}

type ForwardInput = {
  request: Request
  baseUrl: string
  path: string
  url: URL
  body: ArrayBuffer | ReadableStream<Uint8Array> | undefined
  streaming: boolean
}

async function forward(input: ForwardInput): Promise<Response> {
  const { request, path, body } = input
  try {
    const upstream = await fetch(
      `${input.baseUrl}${path}${input.url.search}`,
      streamingInit(
        {
          method: request.method.toUpperCase(),
          headers: upstreamHeaders(request, body !== undefined),
          ...(body === undefined ? {} : { body }),
          redirect: 'error',
          cache: 'no-store',
          signal: requestSignalWithTimeout(
            request,
            path.endsWith('/items') && request.method === 'POST' ? 120_000 : 15_000,
          ),
        },
        input.streaming,
      ),
    )
    return proxyResponse(upstream)
  } catch {
    return jsonError(503, 'LIBRARY_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
}

export async function proxyLibraryToBusinessApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  if (!allowedMethods(method)) {
    return jsonError(405, 'LIBRARY_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'GET, POST, DELETE' })
  }
  if (method !== 'GET' && !sameOriginRequest(request)) {
    return jsonError(403, 'LIBRARY_ORIGIN_FORBIDDEN', '请求来源不受信任')
  }
  const path = targetPathOf(url)
  if (!path) return jsonError(400, 'LIBRARY_INVALID_PATH', '请求路径不合法')
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return jsonError(503, 'LIBRARY_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  const body = await readBody(request, method, path)
  if (!body.ok) return body.response
  return forward({ request, baseUrl, path, url, body: body.body, streaming: body.streaming })
}

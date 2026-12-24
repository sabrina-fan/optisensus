import { resolveBusinessApiBase } from './api-base.ts'
import { jsonError, sameOriginRequest } from './identity-proxy.ts'

const PREFIX = '/api/cy/frame-jobs/'
const MAX_JSON_BYTES = 1024 * 1024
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

type ProxyTarget = {
  readonly path: string
  readonly stream: boolean
  readonly allowPost: boolean
}

function decodeSegment(raw: string): string | undefined {
  try {
    const value = decodeURIComponent(raw)
    if (value.length === 0 || value === '.' || value === '..' || value.length > 512) return undefined
    return /[/\\\0]/u.test(value) ? undefined : value
  } catch {
    return undefined
  }
}

function safeSegments(url: URL): string[] | undefined {
  if (!url.pathname.startsWith(PREFIX)) return undefined
  const raw = url.pathname
    .slice(PREFIX.length)
    .split('/')
    .filter((part) => part.length > 0)
  if (raw.length < 6) return undefined
  const decoded = raw.map(decodeSegment)
  return decoded.some((part) => part === undefined) ? undefined : (decoded as string[])
}

function validJobId(value: string): boolean {
  return /^[A-Za-z0-9._:-]{1,128}$/u.test(value)
}

type Prefix = { readonly workspaceId: string; readonly projectId: string; readonly rest: string[] }

function prefixOf(parts: readonly string[]): Prefix | undefined {
  if (parts.length < 6) return undefined
  const [workspaceId, workbenches, workbench, projects, projectId, frameJobs, ...rest] = parts
  if (
    workbenches !== 'workbenches' ||
    workbench !== 'cy' ||
    projects !== 'projects' ||
    frameJobs !== 'frame-jobs'
  ) {
    return undefined
  }
  if (!workspaceId || !projectId) return undefined
  return { workspaceId, projectId, rest }
}

const JOB_TAILS: Readonly<Record<string, { path: string; stream: boolean; allowPost: boolean }>> = {
  '': { path: '', stream: false, allowPost: false },
  reconcile: { path: '/reconcile', stream: false, allowPost: true },
  events: { path: '/events', stream: false, allowPost: false },
  'events/stream': { path: '/events/stream', stream: true, allowPost: false },
}

function targetOf(parts: readonly string[]): ProxyTarget | undefined {
  const prefix = prefixOf(parts)
  if (!prefix) return undefined
  const base = `/v1/workbench/workspaces/${encodeURIComponent(prefix.workspaceId)}/workbenches/cy/projects/${encodeURIComponent(prefix.projectId)}/frame-jobs`
  const { rest } = prefix
  if (rest.length === 0) return { path: base, stream: false, allowPost: true }
  const [jobId, ...tail] = rest
  if (!jobId || !validJobId(jobId)) return undefined
  const tailTarget = JOB_TAILS[tail.join('/')]
  if (!tailTarget) return undefined
  const { path: suffix, ...flags } = tailTarget
  return { path: `${base}/${encodeURIComponent(jobId)}${suffix}`, ...flags }
}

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

function upstreamHeaders(request: Request, hasBody: boolean, stream: boolean): Headers {
  const accept = request.headers.get('accept') ?? (stream ? 'text/event-stream' : 'application/json')
  const headers = new Headers({ Accept: accept })
  if (hasBody) headers.set('Content-Type', request.headers.get('content-type') ?? 'application/json')
  addHeader(headers, request, 'cookie', 'Cookie', 16_384)
  addHeader(headers, request, 'origin', 'Origin', 2_048)
  addHeader(headers, request, 'user-agent', 'User-Agent', 512)
  addHeader(headers, request, 'last-event-id', 'Last-Event-ID', 64)
  return headers
}

type BodyRead = { ok: true; body: ArrayBuffer | undefined } | { ok: false; response: Response }

async function readBody(request: Request, method: string): Promise<BodyRead> {
  if (method !== 'POST') return { ok: true, body: undefined }
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_JSON_BYTES) {
    return { ok: false, response: jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大') }
  }
  try {
    const body = await request.arrayBuffer()
    if (body.byteLength === 0) return { ok: true, body: undefined }
    if (body.byteLength > MAX_JSON_BYTES) {
      return { ok: false, response: jsonError(413, 'FRAME_JOB_PAYLOAD_TOO_LARGE', '请求内容过大') }
    }
    return { ok: true, body }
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

async function proxyJson(upstream: Response): Promise<Response> {
  if (upstream.status >= 500) {
    return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  const text = await upstream.text()
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
    }
    return new Response(text, { status: upstream.status, headers: jsonHeaders() })
  } catch {
    return jsonError(502, 'FRAME_JOB_UPSTREAM_RESPONSE_INVALID', '业务响应异常，请稍后重试')
  }
}

function proxyStream(upstream: Response): Response {
  if (upstream.status >= 500 || !upstream.body) {
    return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
  return new Response(upstream.body, { status: 200, headers: new Headers(STREAM_HEADERS) })
}

async function forward(
  request: Request,
  baseUrl: string,
  target: ProxyTarget,
  search: string,
  body: ArrayBuffer | undefined,
): Promise<Response> {
  try {
    const upstream = await fetch(`${baseUrl}${target.path}${search}`, {
      method: request.method.toUpperCase(),
      headers: upstreamHeaders(request, body !== undefined, target.stream),
      ...(body === undefined ? {} : { body }),
      redirect: 'error',
      cache: 'no-store',
      signal: target.stream ? request.signal : AbortSignal.timeout(30_000),
    })
    return target.stream ? proxyStream(upstream) : await proxyJson(upstream)
  } catch {
    if (request.signal.aborted) return jsonError(499, 'FRAME_JOB_ABORTED', '请求已取消')
    return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  }
}

function methodGate(request: Request, method: string, target: ProxyTarget): Response | undefined {
  if (method === 'POST' && !sameOriginRequest(request)) {
    return jsonError(403, 'FRAME_JOB_ORIGIN_FORBIDDEN', '请求来源不受信任')
  }
  if (method === 'POST' && !target.allowPost) {
    return jsonError(405, 'FRAME_JOB_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'GET' })
  }
  return undefined
}

export async function proxyFrameJobsToBusinessApi(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  if (method !== 'GET' && method !== 'POST') {
    return jsonError(405, 'FRAME_JOB_METHOD_NOT_ALLOWED', '请求方法不受支持', { Allow: 'GET, POST' })
  }
  const parts = safeSegments(url)
  const target = parts ? targetOf(parts) : undefined
  if (!target) return jsonError(400, 'FRAME_JOB_INVALID_PATH', '请求路径不合法')
  const blocked = methodGate(request, method, target)
  if (blocked) return blocked
  const baseUrl = resolveBusinessApiBase()
  if (!baseUrl) return jsonError(503, 'FRAME_JOB_UPSTREAM_UNAVAILABLE', '业务服务暂不可用，请稍后重试')
  const body = await readBody(request, method)
  if (!body.ok) return body.response
  return forward(request, baseUrl, target, url.search, body.body)
}

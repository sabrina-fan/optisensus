import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https'
import type { LocalStackOptions, ProxyLogEntry } from './qa-cy-local-stack-types.mts'

export type FailState = { remaining: number; speech?: LocalStackOptions['speech'] }

type ProxyContext = {
  platformApiPort: number
  portRef: { value: number }
  logs: ProxyLogEntry[]
  failState: FailState
}

type RequestContext = ProxyContext & {
  method: string
  started: number
  corsHeaders: Record<string, string>
}

export function proxySummary(logs: readonly ProxyLogEntry[]): Record<string, unknown> {
  const count = (predicate: (entry: ProxyLogEntry) => boolean): number => logs.filter(predicate).length
  return {
    totalRequests: logs.length,
    storageUploadSessions: count((entry) => entry.method === 'POST' && entry.path === '/v1/storage/uploads'),
    storageUploadCompletions: count(
      (entry) => entry.method === 'POST' && /^\/v1\/storage\/uploads\/[^/]+\/complete$/u.test(entry.path),
    ),
    storageReadTickets: count(
      (entry) => entry.method === 'POST' && /^\/v1\/storage\/assets\/[^/]+\/read-grants$/u.test(entry.path),
    ),
    storageWriteTickets: count(
      (entry) => entry.method === 'POST' && entry.path === '/v1/storage/write-grants',
    ),
    storageWriteCompletions: count(
      (entry) =>
        entry.method === 'POST' && /^\/v1\/storage\/write-grants\/[^/]+\/complete$/u.test(entry.path),
    ),
    objectPuts: count((entry) => entry.method === 'PUT' && entry.path.startsWith('/v1/cos/grants/')),
    objectGets: count((entry) => entry.method === 'GET' && entry.path.startsWith('/v1/cos/grants/')),
    injectedWriteFailures: count((entry) => entry.injected === 'writeComplete'),
    failedResponses: count((entry) => entry.status >= 400),
  }
}

function requestPath(request: IncomingMessage): string {
  const url = request.url ?? '/'
  return url.split('?')[0] ?? '/'
}

function corsHeadersFor(pathname: string): Record<string, string> {
  // 本地 COS 文件系统模拟器没有真实 COS 桶级 CORS 配置；浏览器直传/读取签名 URL 时由代理补齐等价 CORS 响应。
  if (!pathname.startsWith('/v1/cos/grants/')) return {}
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, HEAD, PUT, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Range',
    'access-control-expose-headers': 'ETag, Content-Range, Accept-Ranges',
  }
}

function isWriteCompletePath(request: IncomingMessage, pathname: string): boolean {
  return request.method === 'POST' && /^\/v1\/storage\/write-grants\/[^/]+\/complete$/u.test(pathname)
}

function maybeInjectFailure(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  context: RequestContext,
): boolean {
  if (context.failState.remaining <= 0 || !isWriteCompletePath(request, pathname)) return false
  context.failState.remaining -= 1
  context.logs.push({
    method: request.method ?? '',
    path: pathname,
    status: 503,
    durationMs: Date.now() - context.started,
    injected: 'writeComplete',
  })
  const text = JSON.stringify({
    code: 'PLATFORM_UNAVAILABLE',
    message: 'synthetic injected write complete failure',
    retryable: true,
  })
  response.writeHead(503, {
    ...context.corsHeaders,
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  })
  response.end(text)
  return true
}

function onUpstreamResponse(
  upstreamResponse: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  context: RequestContext,
): void {
  const speech = context.failState.speech
  if (speech && context.method === 'PUT' && pathname.startsWith('/v1/cos/grants/'))
    upstreamResponse.once('end', speech.uploaded)
  if (
    speech &&
    speech.dropPath === pathname &&
    context.method === 'POST' &&
    upstreamResponse.statusCode === 202
  ) {
    delete speech.dropPath
    upstreamResponse.once('end', () => {
      context.logs.push({
        method: 'POST',
        path: pathname,
        status: 202,
        durationMs: Date.now() - context.started,
        injected: 'speechReceipt',
      })
      response.destroy()
    })
    upstreamResponse.resume()
    return
  }
  response.writeHead(upstreamResponse.statusCode ?? 502, {
    ...upstreamResponse.headers,
    ...context.corsHeaders,
  })
  context.logs.push({
    method: context.method,
    path: pathname,
    status: upstreamResponse.statusCode ?? 0,
    durationMs: Date.now() - context.started,
  })
  upstreamResponse.pipe(response)
}

function onUpstreamError(response: ServerResponse, pathname: string, context: RequestContext): void {
  context.logs.push({
    method: context.method,
    path: pathname,
    status: 502,
    durationMs: Date.now() - context.started,
  })
  if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
  response.end(JSON.stringify({ code: 'PLATFORM_PROXY_UPSTREAM_UNAVAILABLE', retryable: true }))
}

function forwardProxyRequest(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  context: RequestContext,
): void {
  const headers: Record<string, string | string[] | undefined> = { ...request.headers }
  headers['x-forwarded-proto'] = 'https'
  headers['x-forwarded-host'] = `127.0.0.1:${context.portRef.value}`
  delete headers['x-forwarded-prefix']
  const upstream = httpRequest(
    {
      host: '127.0.0.1',
      port: context.platformApiPort,
      method: request.method,
      path: request.url,
      headers,
    },
    (upstreamResponse) => onUpstreamResponse(upstreamResponse, response, pathname, context),
  )
  upstream.on('error', () => onUpstreamError(response, pathname, context))
  request.pipe(upstream)
}

function handleProxyRequest(request: IncomingMessage, response: ServerResponse, context: ProxyContext): void {
  const started = Date.now()
  const pathname = requestPath(request)
  if (pathname === '/qa-speech.wav' && context.failState.speech && request.method === 'GET') {
    const audio = context.failState.speech.audio
    response.writeHead(200, { 'content-type': 'audio/wav', 'content-length': audio.length })
    response.end(audio)
    return
  }
  const corsHeaders = corsHeadersFor(pathname)
  if (pathname.startsWith('/v1/cos/grants/') && request.method === 'OPTIONS') {
    context.logs.push({ method: request.method ?? '', path: pathname, status: 204, durationMs: 0 })
    response.writeHead(204, corsHeaders)
    response.end()
    return
  }
  const requestContext: RequestContext = {
    ...context,
    method: request.method ?? '',
    started,
    corsHeaders,
  }
  if (maybeInjectFailure(request, response, pathname, requestContext)) return
  forwardProxyRequest(request, response, pathname, requestContext)
}

function listenServer(server: HttpsServer): Promise<number> {
  return new Promise((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolveListen(typeof address === 'object' && address !== null ? address.port : 0)
    })
  })
}

export async function createLocalProxy(input: {
  cert: Buffer
  key: Buffer
  platformApiPort: number
  logs: ProxyLogEntry[]
  failState: FailState
}): Promise<{ url: string; port: number; close: () => Promise<void> }> {
  const portRef = { value: 0 }
  const context: ProxyContext = {
    platformApiPort: input.platformApiPort,
    portRef,
    logs: input.logs,
    failState: input.failState,
  }
  const server = createHttpsServer({ cert: input.cert, key: input.key }, (request, response) =>
    handleProxyRequest(request, response, context),
  )
  const port = await listenServer(server)
  portRef.value = port
  return {
    url: `https://127.0.0.1:${port}`,
    port,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  }
}

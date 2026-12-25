import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import type { Socket } from 'node:net'
import { IntegrationError, isRecord } from '../integration/safety.mts'

export type ProxyMode = 'pass' | 'offline'

export type ProxyRequestRecord = {
  seq: number
  at: string
  method: string
  path: string
  action: 'forwarded' | 'offline' | 'drop-after-forward' | 'upstream-failed'
  upstreamStatus: number | null
}

export type DropRule = {
  readonly method?: string
  readonly pathPrefix: string
  remaining: number
}

export type FaultProxy = {
  readonly url: string
  readonly targetUrl: string
  readonly requests: ProxyRequestRecord[]
  mode: () => ProxyMode
  setMode: (mode: ProxyMode) => void
  dropAfterNextForward: (rule: Omit<DropRule, 'remaining'>) => void
  resetRequests: () => void
  close: () => Promise<void>
}

export type FaultProxyTls = {
  readonly cert: string
  readonly key: string
}

type ProxyState = {
  readonly upstream: URL
  readonly targetUrl: string
  readonly tls: FaultProxyTls | undefined
  readonly requests: ProxyRequestRecord[]
  mode: ProxyMode
  dropRule: DropRule | undefined
  seq: number
}

function parsePath(url: string | undefined): string {
  try {
    return new URL(url ?? '/', 'http://proxy.invalid').pathname
  } catch {
    return '/'
  }
}

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.once('end', () => resolve(Buffer.concat(chunks)))
    request.once('error', reject)
  })
}

function beginRecord(state: ProxyState, method: string, path: string): ProxyRequestRecord {
  state.seq += 1
  const record: ProxyRequestRecord = {
    seq: state.seq,
    at: new Date().toISOString(),
    method,
    path,
    action: 'forwarded',
    upstreamStatus: null,
  }
  state.requests.push(record)
  return record
}

function cleanHeaders(
  raw: IncomingHttpHeaders,
  request: IncomingMessage,
  upstream: URL,
  tls: FaultProxyTls | undefined,
): Record<string, string> {
  const headers: Record<string, string | string[] | undefined> = { ...raw }
  delete headers.host
  delete headers['content-length']
  delete headers['transfer-encoding']
  headers.host = upstream.host
  if (tls !== undefined) {
    headers['x-forwarded-proto'] = 'https'
    const forwardedHost = request.headers.host
    if (typeof forwardedHost === 'string' && forwardedHost.length > 0) {
      headers['x-forwarded-host'] = forwardedHost
    }
  }
  return Object.fromEntries(
    Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== undefined),
  )
}

function shouldDrop(state: ProxyState, method: string, path: string): boolean {
  const rule = state.dropRule
  if (rule === undefined) return false
  const matches = (rule.method === undefined || rule.method === method) && path.startsWith(rule.pathPrefix)
  if (!matches) return false
  rule.remaining -= 1
  if (rule.remaining <= 0) state.dropRule = undefined
  return true
}

function relayResponse(
  state: ProxyState,
  upstreamResponse: IncomingMessage,
  response: ServerResponse,
  record: ProxyRequestRecord,
): void {
  record.upstreamStatus = upstreamResponse.statusCode ?? null
  if (shouldDrop(state, record.method, record.path)) {
    record.action = 'drop-after-forward'
    upstreamResponse.resume()
    response.destroy()
    return
  }
  response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
  upstreamResponse.pipe(response)
}

function sendUpstream(
  state: ProxyState,
  request: IncomingMessage,
  response: ServerResponse,
  record: ProxyRequestRecord,
  body: Buffer,
): void {
  const headers = cleanHeaders(request.headers, request, state.upstream, state.tls)
  const upstreamRequest = httpRequest(
    {
      hostname: state.upstream.hostname,
      port: state.upstream.port,
      method: record.method,
      path: request.url ?? '/',
      headers: { ...headers, 'content-length': String(body.length) },
    },
    (upstreamResponse) => relayResponse(state, upstreamResponse, response, record),
  )
  upstreamRequest.once('error', () => {
    record.action = 'upstream-failed'
    if (!response.destroyed) response.destroy()
  })
  upstreamRequest.end(body)
}

async function forwardRecord(
  state: ProxyState,
  request: IncomingMessage,
  response: ServerResponse,
  record: ProxyRequestRecord,
): Promise<void> {
  try {
    const body = await readBody(request)
    sendUpstream(state, request, response, record, body)
  } catch {
    record.action = 'upstream-failed'
    request.socket.destroy()
  }
}

function createHandler(state: ProxyState): (request: IncomingMessage, response: ServerResponse) => void {
  return (request, response) => {
    const method = request.method ?? 'GET'
    const path = parsePath(request.url)
    const record = beginRecord(state, method, path)
    if (state.mode === 'offline') {
      record.action = 'offline'
      request.socket.destroy()
      return
    }
    void forwardRecord(state, request, response, record)
  }
}

function createProxyServer(state: ProxyState): Server {
  const handler = createHandler(state)
  return state.tls === undefined
    ? createServer(handler)
    : createHttpsServer({ cert: state.tls.cert, key: state.tls.key }, handler)
}

function listenLocal(server: Server, sockets: Set<Socket>): Promise<number> {
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  return new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  }).then(async () => {
    const address = server.address()
    if (!isRecord(address) || typeof address.port !== 'number') {
      server.close()
      throw new IntegrationError('PROXY_START_FAILED', '故障代理未能取得本地端口')
    }
    return address.port
  })
}

function proxyApiOf(state: ProxyState, server: Server, sockets: Set<Socket>, url: string): FaultProxy {
  return {
    url,
    targetUrl: state.targetUrl,
    requests: state.requests,
    mode: () => state.mode,
    setMode(next) {
      state.mode = next
    },
    dropAfterNextForward(rule) {
      state.dropRule = { ...rule, remaining: 1 }
    },
    resetRequests() {
      state.requests.length = 0
    },
    async close() {
      server.closeAllConnections()
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

export async function startFaultProxy(targetUrl: string, tls?: FaultProxyTls): Promise<FaultProxy> {
  const upstream = new URL(targetUrl)
  if (upstream.protocol !== 'http:' || upstream.hostname !== '127.0.0.1') {
    throw new IntegrationError('PROXY_TARGET_INVALID', '故障代理只允许转发到本机测试中台')
  }
  const state: ProxyState = {
    upstream,
    targetUrl,
    tls,
    requests: [],
    mode: 'pass',
    dropRule: undefined,
    seq: 0,
  }
  const sockets = new Set<Socket>()
  const server = createProxyServer(state)
  const port = await listenLocal(server, sockets)
  return proxyApiOf(
    state,
    server,
    sockets,
    `${tls === undefined ? 'http' : 'https'}://127.0.0.1:${String(port)}`,
  )
}

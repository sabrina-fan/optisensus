import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

export type ProviderProxyStats = {
  totalRequests: number
  modelRequests: number
  modelSubmitCount: number
  speechRequests: number
  delayedRequests: number
  activeModelCalls: number
  maxActiveModelCalls: number
  activeModelSubmits: number
  maxActiveModelSubmits: number
  delayMs: number
}

export type ProviderProxy = {
  readonly url: string
  setDelayMs(delayMs: number): void
  stats(): ProviderProxyStats
  resetStats(): void
  close(): Promise<void>
}

const HOP_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'host',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

type ProxyState = ProviderProxyStats

function initialState(delayMs: number): ProxyState {
  return {
    totalRequests: 0,
    modelRequests: 0,
    modelSubmitCount: 0,
    speechRequests: 0,
    delayedRequests: 0,
    activeModelCalls: 0,
    maxActiveModelCalls: 0,
    activeModelSubmits: 0,
    maxActiveModelSubmits: 0,
    delayMs,
  }
}

function sanitizedHeaders(request: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || HOP_HEADERS.has(name.toLowerCase())) continue
    headers[name] = Array.isArray(value) ? value.join(', ') : value
  }
  return headers
}

async function bodyOf(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  }
  return Buffer.concat(chunks)
}

function responseHeadersOf(upstream: Response, length: number): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [name, value] of upstream.headers.entries()) {
    if (!HOP_HEADERS.has(name.toLowerCase())) headers[name] = value
  }
  headers['content-length'] = String(length)
  return headers
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isModelPath(pathname: string): boolean {
  return pathname === '/v1/models/invocations' || pathname.startsWith('/v1/models/invocations/')
}

function isModelSubmit(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === '/v1/models/invocations'
}

type RequestKind = {
  readonly model: boolean
  readonly submit: boolean
  readonly delayMs: number
  readonly path: string
}

function beginAccounting(
  state: ProxyState,
  request: IncomingMessage,
  pathname: string,
  path: string,
): RequestKind {
  const model = isModelPath(pathname)
  const submit = isModelSubmit(request.method ?? 'GET', pathname)
  if (model) {
    state.modelRequests += 1
    state.activeModelCalls += 1
    state.maxActiveModelCalls = Math.max(state.maxActiveModelCalls, state.activeModelCalls)
  }
  if (submit) {
    state.modelSubmitCount += 1
    state.activeModelSubmits += 1
    state.maxActiveModelSubmits = Math.max(state.maxActiveModelSubmits, state.activeModelSubmits)
  }
  if (pathname.startsWith('/v1/speech/')) state.speechRequests += 1
  return { model, submit, delayMs: submit ? state.delayMs : 0, path }
}

function endAccounting(state: ProxyState, kind: RequestKind): void {
  if (kind.model) state.activeModelCalls = Math.max(0, state.activeModelCalls - 1)
  if (kind.submit) state.activeModelSubmits = Math.max(0, state.activeModelSubmits - 1)
}

async function relay(
  state: ProxyState,
  targetBase: string,
  request: IncomingMessage,
  response: ServerResponse,
  kind: RequestKind,
): Promise<void> {
  if (kind.delayMs > 0) {
    state.delayedRequests += 1
    await delay(kind.delayMs)
  }
  const body = await bodyOf(request)
  const upstream = await fetch(`${targetBase}${kind.path}`, {
    method: request.method ?? 'GET',
    headers: sanitizedHeaders(request),
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'manual',
  })
  const payload = Buffer.from(await upstream.arrayBuffer())
  response.writeHead(upstream.status, responseHeadersOf(upstream, payload.length))
  response.end(payload)
}

async function forward(
  state: ProxyState,
  targetBase: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = request.url ?? '/'
  const pathname = new URL(path, 'http://proxy.invalid').pathname
  const kind = beginAccounting(state, request, pathname, path)
  try {
    await relay(state, targetBase, request, response, kind)
  } finally {
    endAccounting(state, kind)
  }
}

function listen(server: Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address !== 'object') {
        reject(new Error('无法取得模拟供应商代理端口'))
        return
      }
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise((resolve) => server.close(() => resolve()))
}

export async function startProviderProxy(targetBase: string, delayMs = 0): Promise<ProviderProxy> {
  let state = initialState(delayMs)
  const server = createServer((request, response) => {
    state.totalRequests += 1
    void forward(state, targetBase, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ code: 'PROVIDER_PROXY_FAILED', retryable: true }))
    })
  })
  const url = await listen(server)
  return {
    url,
    setDelayMs(value) {
      state.delayMs = value
    },
    stats() {
      return { ...state }
    },
    resetStats() {
      state = initialState(state.delayMs)
    },
    close: () => closeServer(server),
  }
}

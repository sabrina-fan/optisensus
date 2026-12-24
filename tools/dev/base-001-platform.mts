import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

export type PlatformMode = 'ready' | 'worker-unavailable' | 'invalid-trace' | 'unexpected' | 'timeout'
export type PlatformRequest = { method: string; path: string; traceId: string | undefined }
export type PlatformStub = {
  url: string
  port: number
  requests: PlatformRequest[]
  setMode: (mode: PlatformMode) => void
  start: () => Promise<void>
  stop: () => Promise<void>
}

type StubState = { mode: PlatformMode; requests: PlatformRequest[] }
type Reply = { status: number; body: unknown }

const mismatchTraceId = '00000000-0000-4000-8000-000000000000'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'close',
  })
  response.end(JSON.stringify(body))
}

async function listen(server: Server, port: number) {
  await new Promise<void>((resolve, reject) => {
    const fail = (error: Error) => reject(error)
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', fail)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('合成中台未取得监听端口')
  return address.port
}

async function close(server: Server) {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
}

function replyFor(mode: PlatformMode, method: string, path: string, traceId: string | undefined): Reply {
  if (method === 'GET' && path === '/health') return { status: 200, body: { status: 'ok' } }
  if (method !== 'GET' || path !== '/ready') {
    return { status: 404, body: { status: 'not_found' } }
  }
  if (mode === 'ready') {
    return {
      status: 200,
      body: { status: 'ready', workerReady: true, traceId: traceId ?? '' },
    }
  }
  if (mode === 'worker-unavailable') {
    return {
      status: 503,
      body: {
        status: 'not_ready',
        workerReady: false,
        traceId: traceId ?? '',
        code: 'WORKER_NOT_READY',
        message: '执行进程未就绪',
        retryable: true,
      },
    }
  }
  if (mode === 'invalid-trace') {
    return {
      status: 200,
      body: { status: 'ready', workerReady: true, traceId: mismatchTraceId },
    }
  }
  return { status: 500, body: { status: 'error', code: 'UNEXPECTED' } }
}

function route(state: StubState, request: IncomingMessage, response: ServerResponse) {
  const method = request.method ?? 'GET'
  const path = (request.url ?? '').split('?', 1)[0] ?? ''
  const header = request.headers['x-trace-id']
  const traceId = typeof header === 'string' ? header : undefined
  state.requests.push({ method, path, traceId })
  if (method === 'GET' && path === '/ready') {
    if (!traceId || !uuid.test(traceId)) {
      send(response, 400, { status: 'error', code: 'INVALID_TRACE_ID' })
      return
    }
    if (state.mode === 'timeout') return
  }
  const reply = replyFor(state.mode, method, path, traceId)
  send(response, reply.status, reply.body)
}

export async function startPlatformStub(
  options: { mode?: PlatformMode; port?: number } = {},
): Promise<PlatformStub> {
  const state: StubState = { mode: options.mode ?? 'ready', requests: [] }
  let server: Server | undefined
  let port = options.port ?? 0

  async function start() {
    if (server) return
    const next = createServer((request, response) => {
      route(state, request, response)
    })
    server = next
    try {
      port = await listen(next, port)
    } catch (error) {
      server = undefined
      throw error
    }
  }

  async function stop() {
    const current = server
    if (!current) return
    server = undefined
    await close(current)
  }

  await start()
  return {
    get url() {
      return `http://127.0.0.1:${port}`
    },
    get port() {
      return port
    },
    requests: state.requests,
    setMode(next) {
      state.mode = next
    },
    start,
    stop,
  }
}

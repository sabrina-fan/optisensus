import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

export type PlatformGatewayRoute = {
  readonly prefix: string
  readonly target: string
}

export type PlatformGateway = {
  readonly url: string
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

function forwardHeaders(request: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || HOP_HEADERS.has(name.toLowerCase())) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  return headers
}

async function requestBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  }
  return Buffer.concat(chunks)
}

function responseHeaders(upstream: Response, payloadLength: number): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [name, value] of upstream.headers.entries()) {
    if (!HOP_HEADERS.has(name.toLowerCase())) headers[name] = value
  }
  headers['content-length'] = String(payloadLength)
  return headers
}

async function forward(
  targetBase: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = request.url ?? '/'
  const body = await requestBody(request)
  const upstream = await fetch(`${targetBase}${path}`, {
    method: request.method ?? 'GET',
    headers: forwardHeaders(request),
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'manual',
  })
  const payload = Buffer.from(await upstream.arrayBuffer())
  response.writeHead(upstream.status, responseHeaders(upstream, payload.length))
  response.end(payload)
}

function targetFor(routes: readonly PlatformGatewayRoute[], fallback: string, pathname: string): string {
  return routes.find((route) => pathname.startsWith(route.prefix))?.target ?? fallback
}

function listen(server: Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      assert.ok(address && typeof address === 'object')
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise((resolve) => server.close(() => resolve()))
}

export async function startPlatformGateway(options: {
  routes: readonly PlatformGatewayRoute[]
  fallback: string
}): Promise<PlatformGateway> {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    const target = targetFor(options.routes, options.fallback, pathname)
    void forward(target, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ code: 'PLATFORM_UNAVAILABLE', message: '组合测试中台转发失败' }))
    })
  })
  const url = await listen(server)
  return { url, close: () => closeServer(server) }
}

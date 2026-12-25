import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

type ProxyState = {
  tamperDigest: boolean
}

type RequestLog = { method: string; path: string; status: number }

export type QaFrameRemoteProxy = {
  readonly url: string
  setTamperDigest(value: boolean): void
  requests: RequestLog[]
  close(): Promise<void>
}

function requestBody(request: IncomingMessage, method: string): Promise<Buffer | undefined> {
  if (method === 'GET' || method === 'HEAD') return Promise.resolve(undefined)
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })
}

function tamperedDigest(body: unknown, enabled: boolean): unknown {
  if (!enabled || typeof body !== 'object' || body === null || Array.isArray(body)) return body
  const record = body as Record<string, unknown>
  const output = record.output
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return body
  return { ...record, output: { ...(output as Record<string, unknown>), sha256: '0'.repeat(64) } }
}

function forwardHeaders(request: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json', 'accept-encoding': 'identity' }
  for (const name of [
    'authorization',
    'content-type',
    'x-trace-id',
    'x-tenant-id',
    'x-namespace',
    'x-actor-id',
  ]) {
    const value = request.headers[name]
    if (typeof value === 'string') headers[name] = value
  }
  return headers
}

type ForwardedInput = {
  readonly method: string
  readonly path: string
  readonly contentType: string
  readonly ok: boolean
  readonly bytes: Buffer
  readonly state: ProxyState
}

function forwardedBody(input: ForwardedInput): Buffer {
  const path = input.path.split('?')[0] ?? ''
  const isExecutionGet = input.method === 'GET' && /^\/v2\/executions\/[^/]+$/u.test(path)
  if (!isExecutionGet || !input.ok || !input.contentType.includes('application/json')) return input.bytes
  try {
    const parsed = JSON.parse(input.bytes.toString('utf8')) as unknown
    return Buffer.from(JSON.stringify(tamperedDigest(parsed, input.state.tamperDigest)), 'utf8')
  } catch {
    return input.bytes
  }
}

async function forward(
  upstreamBase: string,
  request: IncomingMessage,
  response: ServerResponse,
  state: ProxyState,
  log: RequestLog[],
): Promise<void> {
  const method = request.method ?? 'GET'
  const path = request.url ?? '/'
  const body = await requestBody(request, method)
  const upstream = await fetch(`${upstreamBase}${path}`, {
    method,
    headers: forwardHeaders(request),
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  const contentType = upstream.headers.get('content-type') ?? ''
  const bytes = forwardedBody({
    method,
    path,
    contentType,
    ok: upstream.ok,
    bytes: Buffer.from(await upstream.arrayBuffer()),
    state,
  })
  log.push({ method, path: path.split('?')[0] ?? path, status: upstream.status })
  response.writeHead(upstream.status, contentType.length > 0 ? { 'content-type': contentType } : {})
  response.end(bytes)
}

export async function startQaFrameRemoteProxy(upstreamBase: string): Promise<QaFrameRemoteProxy> {
  const state: ProxyState = { tamperDigest: false }
  const requests: RequestLog[] = []
  const server: Server = createServer((request, response) => {
    void forward(upstreamBase, request, response, state, requests).catch(() => {
      if (!response.writableEnded) {
        response.writeHead(502, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ code: 'PROXY_UPSTREAM_FAILED', retryable: true }))
      }
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address() as AddressInfo
  assert.ok(address.port > 0)
  return {
    url: `http://127.0.0.1:${address.port}`,
    setTamperDigest(value) {
      state.tamperDigest = value
    },
    requests,
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

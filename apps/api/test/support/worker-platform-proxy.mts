import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

type GatePredicate = (request: { readonly method: string; readonly pathname: string }) => boolean

type PendingGate = {
  readonly predicate: GatePredicate
  readonly started: Promise<void>
  readonly markStarted: () => void
  readonly released: () => void
  readonly waitRelease: Promise<void>
}

export type PlatformProxyGate = {
  readonly started: Promise<void>
  release(): void
}

export type PlatformProxy = {
  readonly url: string
  gate(predicate: GatePredicate): PlatformProxyGate
  close(): Promise<void>
}

export function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks)
}

function forward(request: IncomingMessage, response: ServerResponse, targetBase: string, body: Buffer): void {
  const target = new URL(targetBase)
  const headers: Record<string, string | string[] | undefined> = { ...request.headers }
  headers.host = target.host
  headers['content-length'] = String(body.length)
  const upstream = httpRequest(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: request.method,
      path: request.url,
      headers,
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
      upstreamResponse.pipe(response)
    },
  )
  upstream.on('error', () => {
    if (!response.headersSent) {
      response.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
    }
    response.end(JSON.stringify({ code: 'PROXY_UPSTREAM_ERROR' }))
  })
  upstream.end(body)
}

function routeTarget(pathname: string, simulatorUrl: string, assetsUrl: string): string {
  if (pathname.startsWith('/v1/storage/') && pathname.includes('/holds')) return assetsUrl
  return simulatorUrl
}

export async function startPlatformProxy(input: {
  readonly simulatorUrl: string
  readonly assetsUrl: string
}): Promise<PlatformProxy> {
  const gates: PendingGate[] = []
  const server = createServer((request, response) => {
    void (async () => {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
      const body = await bodyOf(request)
      const method = request.method ?? 'GET'
      const index = gates.findIndex((gate) => gate.predicate({ method, pathname }))
      if (index >= 0) {
        const [gate] = gates.splice(index, 1)
        gate?.markStarted()
        await gate?.waitRelease
      }
      forward(request, response, routeTarget(pathname, input.simulatorUrl, input.assetsUrl), body)
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${address.port}`,
    gate(predicate) {
      const started = deferred()
      const released = deferred()
      const pending: PendingGate = {
        predicate,
        started: started.promise,
        markStarted: started.resolve,
        released: released.resolve,
        waitRelease: released.promise,
      }
      gates.push(pending)
      return { started: pending.started, release: pending.released }
    },
    async close() {
      for (const gate of gates) gate.released()
      gates.length = 0
      server.closeAllConnections()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    },
  }
}

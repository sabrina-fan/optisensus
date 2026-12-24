import { createPublicKey } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { RunningProcess } from '../../../../tools/dev/services-harness.mts'
import {
  startAssetsPlatformStub,
  type AssetsPlatformStub,
} from '../../../api/test/support/assets-platform-stub.mts'
import { startMp003Simulator, type Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { identity, publicPem, type ProbeObservation } from './identity-fixtures.mts'
import { startPlatformSupport } from './identity-platform-stub.mts'

export type WebPlatformSupport = {
  url: string
  observations: ProbeObservation[]
  assets: AssetsPlatformStub
  simulator: Mp003Simulator
  local: boolean
  realProcess?: RunningProcess
  close: () => Promise<void>
}

export type WebPlatformOptions = {
  readGrantScheme?: 'http' | 'https'
}

async function requestBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks)
}

function forwardedHeaders(request: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || name === 'host' || name === 'connection' || name === 'content-length') continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  return headers
}

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

async function forward(
  targetBase: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', targetBase)
  const body = await requestBody(request)
  const upstream = await fetch(url, {
    method: request.method ?? 'GET',
    headers: forwardedHeaders(request),
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'manual',
  })
  const payload = Buffer.from(await upstream.arrayBuffer())
  const headers: Record<string, string> = {}
  for (const [name, value] of upstream.headers.entries()) {
    if (HOP_BY_HOP_HEADERS.has(name.toLowerCase()) || name.toLowerCase() === 'set-cookie') continue
    headers[name] = value
  }
  const cookies = upstream.headers.getSetCookie()
  response.writeHead(upstream.status, {
    ...headers,
    'content-length': String(payload.length),
    ...(cookies.length === 0 ? {} : { 'set-cookie': cookies }),
  })
  response.end(payload)
}

async function listen(server: ReturnType<typeof createServer>): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('组合中台桩未取得端口')
  return `http://127.0.0.1:${address.port}`
}

export async function startWebPlatformCombined(
  options: WebPlatformOptions = {},
): Promise<WebPlatformSupport> {
  const identitySupport = await startPlatformSupport({
    publicKeyPem: publicPem,
    identity,
    acceptAnyOwnerNamespace: true,
  })
  const assets = await startAssetsPlatformStub({
    ...identity,
    publicKey: createPublicKey(publicPem),
    partSizeBytes: 4096,
    readGrantTtlSeconds: 2,
    readGrantScheme: options.readGrantScheme ?? 'http',
    cors: true,
  })
  const simulator = await startMp003Simulator()
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    const target =
      pathname.startsWith('/v2/') || pathname.startsWith('/v3/')
        ? simulator.url
        : pathname === '/v1/identity/probe' || pathname === '/ready'
          ? identitySupport.url
          : assets.url
    void forward(target, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ code: 'PLATFORM_UNAVAILABLE', message: '组合测试桩转发失败' }))
    })
  })
  const url = await listen(server)
  return {
    url,
    observations: identitySupport.observations,
    assets,
    simulator,
    local: identitySupport.local,
    ...(identitySupport.realProcess ? { realProcess: identitySupport.realProcess } : {}),
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await simulator.close().catch(() => undefined)
      await assets.close().catch(() => undefined)
      await identitySupport.close().catch(() => undefined)
    },
  }
}

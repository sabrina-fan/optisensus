import { createPublicKey } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { RunningProcess } from '../../../../tools/dev/services-harness.mts'
import {
  startAssetsPlatformStub,
  type AssetsPlatformStub,
} from '../../../api/test/support/assets-platform-stub.mts'
import { startMp003Simulator, type Mp003Simulator } from '../../../api/test/support/mp-003-simulator.mts'
import { startMp005Simulator, type Mp005Simulator } from '../../../api/test/support/mp-005-simulator.mts'
import { identity, keyPair, publicPem, type ProbeObservation } from './identity-fixtures.mts'
import { startPlatformSupport } from './identity-platform-stub.mts'

export type WebPlatformSupport = {
  url: string
  observations: ProbeObservation[]
  assets: AssetsPlatformStub
  simulator: Mp003Simulator
  modelSimulator: Mp005Simulator
  local: boolean
  realProcess?: RunningProcess
  close: () => Promise<void>
}

export type WebPlatformOptions = {
  readGrantScheme?: 'http' | 'https'
  readThroughPlatform?: boolean
  modelUsage?: boolean
  modelCost?: Parameters<typeof startMp005Simulator>[0]['modelCost']
  holdsToModelSimulator?: boolean
}

const MODEL_SIMULATOR_STORAGE_HOLD = /^\/v1\/storage\/assets\/[^/]+\/holds(?:\/[^/]+)?$/u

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

async function startModelSimulator(modelCost: WebPlatformOptions['modelCost']): Promise<Mp005Simulator> {
  return startMp005Simulator({
    ...(modelCost && { modelCost }),
    clientId: identity.clientId,
    tenantId: identity.tenantId,
    environment: identity.environment ?? 'test',
    keyId: identity.keyId,
    issuer: identity.issuer,
    audience: identity.audience,
    publicKey: keyPair.publicKey,
    baseScope: identity.scope,
  })
}

function isSimulatedVersionHold(pathname: string): boolean {
  return /^\/v1\/storage\/assets\/av_sim_[^/]+\/holds(?:\/|$)/u.test(pathname)
}

function routesToModelSimulator(pathname: string, holdEnabled: boolean): boolean {
  return (
    pathname.startsWith('/v1/models/') ||
    pathname.startsWith('/v1/speech/') ||
    isSimulatedVersionHold(pathname) ||
    (holdEnabled && MODEL_SIMULATOR_STORAGE_HOLD.test(pathname))
  )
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
    ...(options.readThroughPlatform ? { readGrantHost: () => new URL(url).host } : {}),
    cors: true,
  })
  const simulator = await startMp003Simulator()
  const modelSimulator = await startModelSimulator(options.modelCost)
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    const target =
      pathname.startsWith('/v2/') || pathname.startsWith('/v3/')
        ? simulator.url
        : (options.modelUsage && pathname.startsWith('/v1/usage/')) ||
            routesToModelSimulator(pathname, options.holdsToModelSimulator === true)
          ? modelSimulator.url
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
    modelSimulator,
    local: identitySupport.local,
    ...(identitySupport.realProcess ? { realProcess: identitySupport.realProcess } : {}),
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await modelSimulator.close().catch(() => undefined)
      await simulator.close().catch(() => undefined)
      await assets.close().catch(() => undefined)
      await identitySupport.close().catch(() => undefined)
    },
  }
}

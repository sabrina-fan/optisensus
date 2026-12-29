import { verify } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import type { RunningProcess } from '../../../../tools/dev/services-harness.mts'
import { startOnFreePort } from '../../../../tools/dev/services-harness.mts'
import type { PlatformIdentity, ProbeObservation } from './identity-fixtures.mts'

export type PlatformSupportConfig = {
  publicKeyPem: string
  identity: PlatformIdentity
  acceptAnyOwnerNamespace?: boolean
}

export type PlatformSupport = {
  url: string
  observations: ProbeObservation[]
  realProcess?: RunningProcess
  local: boolean
  close: () => Promise<void>
}

type ParsedToken = {
  header: Record<string, unknown>
  claims: Record<string, unknown>
  signatureOk: boolean
}

function sendPlatform(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function decodePart(part: string | undefined): Record<string, unknown> {
  if (part === undefined) return {}
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function verifySignature(parts: string[], publicKeyPem: string): boolean {
  if (parts.length !== 3) return false
  try {
    return verify(
      null,
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      publicKeyPem,
      Buffer.from(parts[2]!, 'base64url'),
    )
  } catch {
    return false
  }
}

function parseToken(token: string, publicKeyPem: string): ParsedToken {
  const parts = token.split('.')
  return {
    header: decodePart(parts[0]),
    claims: decodePart(parts[1]),
    signatureOk: verifySignature(parts, publicKeyPem),
  }
}

function expectedClaims(identity: PlatformIdentity): Record<string, unknown> {
  return {
    iss: identity.issuer,
    aud: identity.audience,
    clientId: identity.clientId,
    ...(identity.environment === undefined ? {} : { environment: identity.environment }),
    tenantId: identity.tenantId,
    ownerNamespace: identity.ownerNamespace,
    scope: identity.scope,
  }
}

function claimsMatch(claims: Record<string, unknown>, config: PlatformSupportConfig): boolean {
  for (const [key, value] of Object.entries(expectedClaims(config.identity))) {
    if (key === 'ownerNamespace' && config.acceptAnyOwnerNamespace === true) {
      if (typeof claims.ownerNamespace !== 'string' || claims.ownerNamespace.length === 0) return false
      continue
    }
    if (claims[key] !== value) return false
  }
  return true
}

function timeValid(claims: Record<string, unknown>, now: number): boolean {
  const exp = typeof claims.exp === 'number' ? claims.exp : 0
  const iat = typeof claims.iat === 'number' ? claims.iat : 0
  return iat <= now && exp > now && exp - iat > 0 && exp - iat <= 60
}

function tokenValid(parsed: ParsedToken, config: PlatformSupportConfig, now: number): boolean {
  const { header, claims, signatureOk } = parsed
  const jtiOk = typeof claims.jti === 'string' && claims.jti.length > 0
  return (
    header.alg === 'EdDSA' &&
    header.kid === config.identity.keyId &&
    signatureOk &&
    claimsMatch(claims, config) &&
    jtiOk &&
    timeValid(claims, now)
  )
}

function traceIdFrom(request: IncomingMessage): string | undefined {
  const value = request.headers['x-trace-id']
  return typeof value === 'string' ? value : undefined
}

const traceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function sendReadiness(request: IncomingMessage, response: ServerResponse): void {
  if (request.method !== 'GET') {
    sendPlatform(response, 405, { code: 'METHOD_NOT_ALLOWED' })
    return
  }
  const traceId = traceIdFrom(request)
  if (!traceId || !traceIdPattern.test(traceId)) {
    sendPlatform(response, 400, {
      code: 'INVALID_TRACE_ID',
      message: 'X-Trace-Id 须为 UUID',
      retryable: false,
    })
    return
  }
  sendPlatform(response, 200, { status: 'ready', workerReady: true, traceId })
}

function probeResponse(claims: Record<string, unknown>, traceId: string | undefined) {
  return {
    status: 'ok',
    service: 'platform-api',
    ...(traceId ? { traceId } : {}),
    subject: {
      issuer: claims.iss,
      audience: claims.aud,
      clientId: claims.clientId,
      ...(typeof claims.environment === 'string' ? { environment: claims.environment } : {}),
      tenantId: claims.tenantId,
      ownerNamespace: claims.ownerNamespace,
      ...(typeof claims.actorId === 'string' ? { actorId: claims.actorId } : {}),
      scope: claims.scope,
    },
    jti: claims.jti,
  }
}

function platformHandler(config: PlatformSupportConfig, observations: ProbeObservation[]) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    if (request.url === '/ready') {
      sendReadiness(request, response)
      return
    }
    if (request.method !== 'GET' || request.url !== '/v1/identity/probe') {
      sendPlatform(response, 404, { code: 'NOT_FOUND' })
      return
    }
    const authorization = request.headers.authorization
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
      sendPlatform(response, 401, { code: 'SERVICE_UNAUTHORIZED', message: '服务身份令牌无效' })
      return
    }
    const token = authorization.slice('Bearer '.length)
    const parsed = parseToken(token, config.publicKeyPem)
    const traceId = traceIdFrom(request)
    const now = Math.floor(Date.now() / 1000)
    if (!tokenValid(parsed, config, now)) {
      sendPlatform(response, 401, { code: 'SERVICE_UNAUTHORIZED', message: '服务身份令牌无效' })
      return
    }
    observations.push({ claims: parsed.claims, traceId })
    sendPlatform(response, 200, probeResponse(parsed.claims, traceId))
  }
}

async function listenLocal(server: Server): Promise<string> {
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('中台测试桩未取得端口')
  return `http://127.0.0.1:${address.port}`
}

async function startLocalPlatform(config: PlatformSupportConfig): Promise<PlatformSupport> {
  const observations: ProbeObservation[] = []
  const server = createServer(platformHandler(config, observations))
  const url = await listenLocal(server)
  return {
    url,
    observations,
    local: true,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    },
  }
}

function platformEnv(config: PlatformSupportConfig, port: number): NodeJS.ProcessEnv {
  const { identity } = config
  return {
    ...process.env,
    NODE_ENV: 'production',
    PLATFORM_API_HOST: '127.0.0.1',
    PLATFORM_API_PORT: String(port),
    PLATFORM_WORKER_URL: 'http://127.0.0.1:1',
    PLATFORM_SERVICE_JWT_PUBLIC_KEY: config.publicKeyPem,
    PLATFORM_SERVICE_JWT_KEY_ID: identity.keyId,
    PLATFORM_SERVICE_JWT_ISSUER: identity.issuer,
    PLATFORM_SERVICE_JWT_AUDIENCE: identity.audience,
    PLATFORM_SERVICE_JWT_CLIENT_ID: identity.clientId,
    ...(identity.environment === undefined ? {} : { PLATFORM_SERVICE_JWT_ENVIRONMENT: identity.environment }),
    PLATFORM_SERVICE_JWT_TENANT_ID: identity.tenantId,
    PLATFORM_SERVICE_JWT_OWNER_NAMESPACE: identity.ownerNamespace,
    PLATFORM_SERVICE_JWT_REQUIRED_SCOPES: identity.scope,
    PLATFORM_SERVICE_JWT_MAX_TTL_SECONDS: '60',
    PLATFORM_SERVICE_JWT_CLOCK_SKEW_SECONDS: '0',
  }
}

async function startRealPlatform(entry: string, config: PlatformSupportConfig): Promise<PlatformSupport> {
  const started = await startOnFreePort({
    args: [entry],
    cwd: dirname(entry),
    env: (port) => platformEnv(config, port),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '中台服务身份 API',
    timeoutMs: 15000,
  })
  return {
    url: `http://127.0.0.1:${started.port}`,
    observations: [],
    realProcess: started.running,
    local: false,
    close: async () => {
      await started.running.stop().catch(() => undefined)
    },
  }
}

export async function startPlatformSupport(config: PlatformSupportConfig): Promise<PlatformSupport> {
  const entry = process.env.TC_PLATFORM_API_ENTRY?.trim()
  if (entry) return startRealPlatform(entry, config)
  return startLocalPlatform(config)
}

import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { verify, type KeyObject } from 'node:crypto'

export type ProbeObservation = {
  token: string
  claims: Record<string, unknown>
  traceId: string | undefined
}

export type PlatformIdentity = {
  keyId: string
  issuer: string
  audience: string
  clientId: string
  environment?: string
  tenantId: string
  ownerNamespace: string
  scope: string
}

export type PlatformStubConfig = PlatformIdentity & {
  publicKey: KeyObject
  acceptAnyOwnerNamespace?: boolean
  requireActorId?: boolean
}

export type PlatformStub = {
  server: Server
  url: string
  probes: ProbeObservation[]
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

function verifySignature(parts: string[], publicKey: KeyObject): boolean {
  if (parts.length !== 3) return false
  try {
    return verify(
      null,
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      publicKey,
      Buffer.from(parts[2]!, 'base64url'),
    )
  } catch {
    return false
  }
}

function parseToken(token: string, publicKey: KeyObject): ParsedToken {
  const parts = token.split('.')
  return {
    header: decodePart(parts[0]),
    claims: decodePart(parts[1]),
    signatureOk: verifySignature(parts, publicKey),
  }
}

function bearerToken(authorization: string | string[] | undefined): string | undefined {
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return undefined
  return authorization.slice('Bearer '.length)
}

function headerTraceId(request: IncomingMessage): string | undefined {
  const value = request.headers['x-trace-id']
  return typeof value === 'string' ? value : undefined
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

function claimsMatch(claims: Record<string, unknown>, config: PlatformStubConfig): boolean {
  for (const [key, value] of Object.entries(expectedClaims(config))) {
    if (key === 'ownerNamespace' && config.acceptAnyOwnerNamespace === true) {
      if (typeof claims.ownerNamespace !== 'string' || claims.ownerNamespace.length === 0) return false
      continue
    }
    if (claims[key] !== value) return false
  }
  if (config.requireActorId === true && (typeof claims.actorId !== 'string' || claims.actorId.length === 0)) {
    return false
  }
  return true
}

function claimsTimeValid(claims: Record<string, unknown>, now: number): boolean {
  const exp = typeof claims.exp === 'number' ? claims.exp : 0
  const iat = typeof claims.iat === 'number' ? claims.iat : 0
  return exp > now && exp <= now + 60 && iat <= now
}

function tokenValid(parsed: ParsedToken, config: PlatformStubConfig, traceId: string | undefined): boolean {
  const { header, claims, signatureOk } = parsed
  const jtiOk = typeof claims.jti === 'string' && claims.jti.length > 0
  return (
    header.alg === 'EdDSA' &&
    header.kid === config.keyId &&
    signatureOk &&
    claimsMatch(claims, config) &&
    jtiOk &&
    claimsTimeValid(claims, Math.floor(Date.now() / 1000)) &&
    traceId !== undefined
  )
}

function subjectFromClaims(claims: Record<string, unknown>): Record<string, unknown> {
  return {
    issuer: claims.iss,
    audience: claims.aud,
    clientId: claims.clientId,
    ...(typeof claims.environment === 'string' ? { environment: claims.environment } : {}),
    tenantId: claims.tenantId,
    ownerNamespace: claims.ownerNamespace,
    ...(typeof claims.actorId === 'string' ? { actorId: claims.actorId } : {}),
    scope: claims.scope,
  }
}

function probeHandler(config: PlatformStubConfig, probes: ProbeObservation[]) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    if (request.method !== 'GET' || request.url !== '/v1/identity/probe') {
      sendPlatform(response, 404, { code: 'NOT_FOUND' })
      return
    }
    const token = bearerToken(request.headers.authorization)
    if (token === undefined) {
      sendPlatform(response, 401, { code: 'SERVICE_UNAUTHORIZED', message: '需要业务服务令牌' })
      return
    }
    const parsed = parseToken(token, config.publicKey)
    const traceId = headerTraceId(request)
    probes.push({ token, claims: parsed.claims, traceId })
    if (!tokenValid(parsed, config, traceId)) {
      sendPlatform(response, 401, { code: 'INVALID_SERVICE_TOKEN', message: '服务令牌无效' })
      return
    }
    sendPlatform(response, 200, {
      status: 'ok',
      service: 'platform-api',
      subject: subjectFromClaims(parsed.claims),
      jti: parsed.claims.jti,
    })
  }
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return `http://127.0.0.1:${address.port}`
}

export async function startPlatformStub(config: PlatformStubConfig): Promise<PlatformStub> {
  const probes: ProbeObservation[] = []
  const server = createServer(probeHandler(config, probes))
  const url = await listen(server)
  return {
    server,
    url,
    probes,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    },
  }
}

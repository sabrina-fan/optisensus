import { verify, type KeyObject } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { header } from './mp-005-simulator-http.mts'
import { SimHttpError, type SimRequestClaims, type SimulatorOptions } from './mp-005-simulator-types.mts'

const TRACE = /^[A-Za-z0-9._:-]{1,64}$/u

function unauthenticated(): never {
  throw new SimHttpError(401, 'UNAUTHENTICATED')
}

function forbidden(): never {
  throw new SimHttpError(403, 'FORBIDDEN')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decodeSegment(part: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function bearerToken(request: IncomingMessage): string {
  const raw = header(request, 'authorization')
  if (raw === undefined || !raw.startsWith('Bearer ')) unauthenticated()
  const token = raw.slice(7).trim()
  if (token.length === 0) unauthenticated()
  return token
}

function tokenSegments(token: string): [string, string, string] {
  const parts = token.split('.')
  if (parts.length !== 3) unauthenticated()
  const [headerPart, payloadPart, signature] = parts
  if (!headerPart || !payloadPart || !signature) unauthenticated()
  return [headerPart, payloadPart, signature]
}

function verifyToken(signingInput: string, signature: string, publicKey: KeyObject): boolean {
  try {
    return verify(null, Buffer.from(signingInput, 'utf8'), publicKey, Buffer.from(signature, 'base64url'))
  } catch {
    return false
  }
}

function parseTokenPayload(request: IncomingMessage, options: SimulatorOptions): Record<string, unknown> {
  const [headerPart, payloadPart, signature] = tokenSegments(bearerToken(request))
  const tokenHeader = decodeSegment(headerPart)
  const payload = decodeSegment(payloadPart)
  if (!tokenHeader || !payload) unauthenticated()
  if (tokenHeader.alg !== 'EdDSA' || tokenHeader.kid !== options.keyId) unauthenticated()
  if (!verifyToken(`${headerPart}.${payloadPart}`, signature, options.publicKey)) unauthenticated()
  return payload
}

function textClaim(payload: Record<string, unknown>, key: string): string {
  const value = payload[key]
  if (typeof value !== 'string') unauthenticated()
  return value
}

function claimsOf(options: SimulatorOptions, payload: Record<string, unknown>): SimRequestClaims {
  const clientId = textClaim(payload, 'clientId')
  const environment = textClaim(payload, 'environment')
  const tenantId = textClaim(payload, 'tenantId')
  const ownerNamespace = textClaim(payload, 'ownerNamespace')
  const actorId = textClaim(payload, 'actorId')
  const scope = textClaim(payload, 'scope')
  if (payload.iss !== options.issuer || payload.aud !== options.audience) unauthenticated()
  if (clientId !== options.clientId || environment !== options.environment || tenantId !== options.tenantId) {
    unauthenticated()
  }
  if (actorId.length === 0 || ownerNamespace.length === 0) forbidden()
  return { clientId, environment, tenantId, ownerNamespace, actorId, scope }
}

export function authenticateSimulator(
  request: IncomingMessage,
  options: SimulatorOptions,
  requiredScope: string,
): SimRequestClaims {
  const claims = claimsOf(options, parseTokenPayload(request, options))
  const scopes = claims.scope.split(/\s+/u).filter((item) => item.length > 0)
  const baseScopes = options.baseScope.split(/\s+/u).filter((item) => item.length > 0)
  if (!baseScopes.every((item) => scopes.includes(item)) || !scopes.includes(requiredScope)) forbidden()
  return claims
}

export function assertSimulatorIdentityHeaders(request: IncomingMessage, claims: SimRequestClaims): void {
  if (
    header(request, 'x-tenant-id') !== claims.tenantId ||
    header(request, 'x-namespace') !== claims.ownerNamespace ||
    header(request, 'x-actor-id') !== claims.actorId
  ) {
    forbidden()
  }
}

export function simulatorTraceOf(headerValue: string | undefined): string {
  return headerValue !== undefined && TRACE.test(headerValue) ? headerValue : 'trace-unavailable'
}

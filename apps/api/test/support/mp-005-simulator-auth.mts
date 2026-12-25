import { verify, type KeyObject } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { SimHttpError, type SimRequestClaims, type SimulatorState } from './mp-005-simulator-types.mts'
import { header } from './mp-005-simulator-http.mts'

type RequiredScope =
  | 'model.read'
  | 'model.execute'
  | 'model.admin'
  | 'speech.execute'
  | 'speech.read'
  | 'storage.read'
  | 'storage.write'

function unauthenticated(): never {
  throw new SimHttpError(401, 'UNAUTHENTICATED')
}

export function forbidden(): never {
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

function parseTokenPayload(request: IncomingMessage, state: SimulatorState): Record<string, unknown> {
  const [headerPart, payloadPart, signature] = tokenSegments(bearerToken(request))
  const tokenHeader = decodeSegment(headerPart)
  const payload = decodeSegment(payloadPart)
  if (!tokenHeader || !payload) unauthenticated()
  if (tokenHeader.alg !== 'EdDSA' || tokenHeader.kid !== state.options.keyId) unauthenticated()
  const valid = verifyToken(`${headerPart}.${payloadPart}`, signature, state.options.publicKey)
  if (!valid) unauthenticated()
  return payload
}

function textClaim(payload: Record<string, unknown>, key: string): string {
  const value = payload[key]
  if (typeof value !== 'string') unauthenticated()
  return value
}

function claimsOf(state: SimulatorState, payload: Record<string, unknown>): SimRequestClaims {
  const clientId = textClaim(payload, 'clientId')
  const environment = textClaim(payload, 'environment')
  const tenantId = textClaim(payload, 'tenantId')
  const ownerNamespace = textClaim(payload, 'ownerNamespace')
  const actorId = textClaim(payload, 'actorId')
  const scope = textClaim(payload, 'scope')
  if (payload.iss !== state.options.issuer || payload.aud !== state.options.audience) unauthenticated()
  if (
    clientId !== state.options.clientId ||
    environment !== state.options.environment ||
    tenantId !== state.options.tenantId
  ) {
    unauthenticated()
  }
  if (actorId.length === 0 || ownerNamespace.length === 0) forbidden()
  return { clientId, environment, tenantId, ownerNamespace, actorId, scope }
}

function verifyAdminToken(request: IncomingMessage, state: SimulatorState): Record<string, unknown> {
  const { adminClientId, adminKeyId, adminPublicKey } = state.options
  if (!adminClientId || !adminKeyId || !adminPublicKey) unauthenticated()
  const [headerPart, payloadPart, signature] = tokenSegments(bearerToken(request))
  const tokenHeader = decodeSegment(headerPart)
  const payload = decodeSegment(payloadPart)
  if (!tokenHeader || !payload) unauthenticated()
  if (tokenHeader.alg !== 'EdDSA' || tokenHeader.kid !== adminKeyId) unauthenticated()
  const valid = verifyToken(`${headerPart}.${payloadPart}`, signature, adminPublicKey)
  if (!valid) unauthenticated()
  return payload
}

function adminClaimsOf(
  request: IncomingMessage,
  state: SimulatorState,
  payload: Record<string, unknown>,
): SimRequestClaims {
  const adminClientId = state.options.adminClientId
  if (!adminClientId) unauthenticated()
  const clientId = textClaim(payload, 'clientId')
  const environment = textClaim(payload, 'environment')
  const tenantId = textClaim(payload, 'tenantId')
  const ownerNamespace = textClaim(payload, 'ownerNamespace')
  const actorId = textClaim(payload, 'actorId')
  const scope = textClaim(payload, 'scope')
  if (payload.iss !== state.options.issuer || payload.aud !== state.options.audience) unauthenticated()
  if (
    clientId !== adminClientId ||
    environment !== state.options.environment ||
    tenantId !== state.options.tenantId
  ) {
    unauthenticated()
  }
  if (actorId.length === 0 || ownerNamespace.length === 0) forbidden()
  const scopes = scope.split(/\s+/u).filter((item) => item.length > 0)
  if (!scopes.includes('model.admin') || scopes.some((item) => item !== 'model.admin')) forbidden()
  const expectedCatalog = state.options.catalogClientId ?? state.options.clientId
  const catalogHeader = header(request, 'x-catalog-client-id')
  if (catalogHeader !== undefined && catalogHeader !== expectedCatalog) forbidden()
  return {
    clientId,
    environment,
    tenantId,
    ownerNamespace,
    actorId,
    scope,
    catalogClientId: expectedCatalog,
  }
}

export function authenticate(
  request: IncomingMessage,
  state: SimulatorState,
  requiredScope: RequiredScope,
): SimRequestClaims {
  if (requiredScope === 'model.admin') {
    return adminClaimsOf(request, state, verifyAdminToken(request, state))
  }
  const claims = claimsOf(state, parseTokenPayload(request, state))
  const scopes = claims.scope.split(/\s+/u).filter((item) => item.length > 0)
  if (scopes.includes('model.admin')) unauthenticated()
  const baseScopes = state.options.baseScope.split(/\s+/u).filter((item) => item.length > 0)
  if (!baseScopes.every((item) => scopes.includes(item)) || !scopes.includes(requiredScope)) {
    forbidden()
  }
  return claims
}

export function assertIdentityHeaders(request: IncomingMessage, claims: SimRequestClaims): void {
  if (
    header(request, 'x-tenant-id') !== claims.tenantId ||
    header(request, 'x-namespace') !== claims.ownerNamespace ||
    header(request, 'x-actor-id') !== claims.actorId
  ) {
    forbidden()
  }
}

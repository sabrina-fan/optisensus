import { randomUUID, verify } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { decodePart, iso, sendError, sha256 } from './assets-platform-stub-http.mts'
import type {
  AssetsPlatformStubConfig,
  FaultKind,
  StubGrant,
  StubHold,
  StubState,
  StubUpload,
  StubVersion,
  StorageScope,
} from './assets-platform-stub-types.mts'

export function createStubState(config: AssetsPlatformStubConfig): StubState {
  return {
    config,
    deriveSources: new Set(),
    partSizeBytes: config.partSizeBytes ?? 8,
    uploads: new Map(),
    versions: new Map(),
    grants: new Map(),
    writes: new Map(),
    storedContent: new Set(),
    requests: [],
    holdEvents: [],
    readGrants: [],
    faults: {
      upload: null,
      hold: null,
      release: null,
      complete: null,
      writeComplete: null,
      cleanup: null,
      read: null,
    },
    nextReadGate: null,
    nextHoldGate: null,
    readCorruption: null,
  }
}

export function consumeFault(state: StubState, kind: FaultKind, response: ServerResponse): boolean {
  const fault = state.faults[kind]
  if (fault === null) return false
  state.faults[kind] = null
  sendError(response, fault.status, fault.code, fault.message)
  return true
}

function bearerToken(request: IncomingMessage): string | undefined {
  const authorization = request.headers.authorization
  return typeof authorization === 'string' && authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : undefined
}

type ParsedToken = {
  header: Record<string, unknown>
  claims: Record<string, unknown>
}

function parseToken(state: StubState, token: string): ParsedToken | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const header = decodePart(parts[0])
  const claims = decodePart(parts[1])
  let signatureOk = false
  try {
    signatureOk = verify(
      null,
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      state.config.publicKey,
      Buffer.from(parts[2]!, 'base64url'),
    )
  } catch {
    signatureOk = false
  }
  return signatureOk ? { header, claims } : null
}

function recordObservation(
  state: StubState,
  request: IncomingMessage,
  claims: Record<string, unknown>,
): void {
  state.requests.push({
    method: request.method ?? 'GET',
    pathname: new URL(request.url ?? '/', 'http://127.0.0.1').pathname,
    ...(typeof claims.ownerNamespace === 'string' ? { ownerNamespace: claims.ownerNamespace } : {}),
    ...(typeof claims.actorId === 'string' ? { actorId: claims.actorId } : {}),
    ...(typeof claims.scope === 'string' ? { scope: claims.scope } : {}),
  })
}

function headerMatches(config: AssetsPlatformStubConfig, header: Record<string, unknown>): boolean {
  return header.alg === 'EdDSA' && header.kid === config.keyId
}

function issuerMatches(config: AssetsPlatformStubConfig, claims: Record<string, unknown>): boolean {
  const environmentOk = config.environment === undefined || claims.environment === config.environment
  return (
    claims.iss === config.issuer &&
    claims.aud === config.audience &&
    claims.clientId === config.clientId &&
    environmentOk &&
    claims.tenantId === config.tenantId
  )
}

function actorClaimsPresent(claims: Record<string, unknown>): boolean {
  return (
    typeof claims.ownerNamespace === 'string' &&
    claims.ownerNamespace.length > 0 &&
    typeof claims.actorId === 'string' &&
    claims.actorId.length > 0 &&
    typeof claims.jti === 'string' &&
    claims.jti.length > 0
  )
}

function timeClaimsValid(claims: Record<string, unknown>, now: number): boolean {
  const exp = typeof claims.exp === 'number' ? claims.exp : 0
  const iat = typeof claims.iat === 'number' ? claims.iat : 0
  return exp > now && exp <= now + 60 && iat <= now
}

function claimsMatchConfig(
  state: StubState,
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
): boolean {
  const now = Math.floor(Date.now() / 1000)
  return (
    headerMatches(state.config, header) &&
    issuerMatches(state.config, claims) &&
    actorClaimsPresent(claims) &&
    timeClaimsValid(claims, now)
  )
}

function scopeOf(claims: Record<string, unknown>): StorageScope {
  return {
    ownerNamespace: String(claims.ownerNamespace),
    clientId: String(claims.clientId),
    environment: typeof claims.environment === 'string' ? claims.environment : null,
    tenantId: String(claims.tenantId),
  }
}

export function verifyToken(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  requiredScope: string,
): { scope: StorageScope; actorId: string } | null {
  const token = bearerToken(request)
  if (token === undefined) {
    sendError(response, 401, 'SERVICE_UNAUTHORIZED', '服务身份令牌无效')
    return null
  }
  const parsed = parseToken(state, token)
  if (parsed === null) {
    sendError(response, 401, 'SERVICE_UNAUTHORIZED', '服务身份令牌无效')
    return null
  }
  recordObservation(state, request, parsed.claims)
  if (!claimsMatchConfig(state, parsed.header, parsed.claims)) {
    sendError(response, 401, 'SERVICE_UNAUTHORIZED', '服务身份令牌无效')
    return null
  }
  const scopes = typeof parsed.claims.scope === 'string' ? parsed.claims.scope.split(/\s+/u) : []
  if (!scopes.includes(requiredScope)) {
    sendError(response, 403, 'SERVICE_SCOPE_FORBIDDEN', '服务身份无此操作权限')
    return null
  }
  return { scope: scopeOf(parsed.claims), actorId: String(parsed.claims.actorId) }
}

export function sameScope(left: StorageScope, right: StorageScope): boolean {
  return left.ownerNamespace === right.ownerNamespace
}

export function sameGrantScope(left: StorageScope, right: StorageScope): boolean {
  return (
    sameScope(left, right) &&
    left.clientId === right.clientId &&
    left.tenantId === right.tenantId &&
    left.environment === right.environment
  )
}

export function findVersion(state: StubState, scope: StorageScope, versionId: string): StubVersion | null {
  const version = state.versions.get(versionId)
  if (version === undefined || !sameScope(version.scope, scope)) return null
  return version
}

export function versionView(version: StubVersion): Record<string, unknown> {
  const created = Date.parse(version.createdAt)
  return {
    versionId: version.versionId,
    status: version.status,
    sha256: version.sha256,
    byteSize: version.byteSize,
    contentType: version.contentType,
    fileName: version.fileName,
    retentionClass: version.retentionClass,
    createdAt: version.createdAt,
    graceUntil: iso(created + 300_000),
    retentionUntil: iso(created + 86_400_000),
  }
}

export function holdView(hold: StubHold): Record<string, unknown> {
  return {
    versionId: hold.versionId,
    holderId: hold.holderId,
    state: hold.state,
    createdAt: hold.createdAt,
    ...(hold.releasedAt === undefined ? {} : { releasedAt: hold.releasedAt }),
  }
}

export function uploadView(upload: StubUpload): Record<string, unknown> {
  return {
    uploadId: upload.uploadId,
    status: upload.status,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    retentionClass: upload.retentionClass,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedParts: [...upload.parts.keys()]
      .sort((a, b) => a - b)
      .map((partNumber) => ({
        partNumber,
        byteSize: upload.parts.get(partNumber)!.length,
        sha256: sha256(upload.parts.get(partNumber)!),
      })),
    expiresAt: iso(upload.expiresAt),
    graceUntil: iso(upload.expiresAt + 300_000),
    ...(upload.versionId === undefined ? {} : { versionId: upload.versionId }),
  }
}

export function issueUploadGrant(state: StubState, upload: StubUpload, revokedPrior = true): StubGrant {
  if (revokedPrior) revokeUploadGrants(state, upload.uploadId)
  const grant: StubGrant = {
    grantId: `gstub_${randomUUID()}`,
    kind: 'upload',
    scope: upload.scope,
    uploadId: upload.uploadId,
    expiresAt: Math.floor(Date.now() / 1000) + 30,
    revoked: false,
  }
  state.grants.set(grant.grantId, grant)
  return grant
}

export function revokeUploadGrants(state: StubState, uploadId: string): void {
  for (const grant of state.grants.values()) {
    if (grant.kind === 'upload' && grant.uploadId === uploadId) grant.revoked = true
  }
}

export function grantUrl(
  grant: StubGrant,
  request: IncomingMessage,
  scheme: 'http' | 'https' = 'http',
  base = request.headers.host,
): string {
  const host = typeof base === 'string' && base.length > 0 ? base : '127.0.0.1'
  return `${scheme}://${host}/v1/cos/grants/${encodeURIComponent(grant.grantId)}?sig=${encodeURIComponent(grant.grantId)}`
}

export function uploadGrantView(grant: StubGrant, request: IncomingMessage): Record<string, unknown> {
  return {
    url: grantUrl(grant, request, 'http'),
    method: 'PUT',
    expiresAt: iso(grant.expiresAt * 1000),
  }
}

export function createVersion(
  state: StubState,
  input: {
    scope: StorageScope
    versionId?: string
    bytes: Buffer
    contentType: string
    fileName: string
    retentionClass?: StubVersion['retentionClass']
    status?: StubVersion['status']
  },
): StubVersion {
  const digest = sha256(input.bytes)
  const contentKey = `${input.scope.ownerNamespace}|${digest}`
  const deduplicated = state.storedContent.has(contentKey)
  state.storedContent.add(contentKey)
  const version: StubVersion = {
    versionId: input.versionId ?? `av_${randomUUID()}`,
    scope: input.scope,
    status: input.status ?? 'ready',
    sha256: digest,
    byteSize: input.bytes.length,
    contentType: input.contentType,
    fileName: input.fileName,
    retentionClass: input.retentionClass ?? 'original',
    bytes: Buffer.from(input.bytes),
    deduplicated,
    holds: new Map(),
    createdAt: new Date().toISOString(),
  }
  state.versions.set(version.versionId, version)
  return version
}

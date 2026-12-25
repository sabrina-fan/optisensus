import { createHash, randomUUID, verify as verifySignature } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { createServiceToken } from '../../src/service-token.ts'
import { bearer, decodeSegment } from './frame-studio-platform-http-utils.mts'
import type { Claims, ExecutionRecord, MediaContext, PlatformState } from './frame-studio-platform-state.mts'

function scopesOf(claims: Claims): string[] {
  return typeof claims.scope === 'string' ? claims.scope.split(/\s+/u) : []
}

function signatureValid(parts: readonly string[], publicKey: PlatformState['config']['publicKey']): boolean {
  if (parts.length !== 3) return false
  try {
    return verifySignature(
      null,
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      publicKey,
      Buffer.from(parts[2]!, 'base64url'),
    )
  } catch {
    return false
  }
}

function headerValid(state: PlatformState, header: Record<string, unknown>): boolean {
  return header.alg === 'EdDSA' && header.kid === state.config.keyId
}

function identityMatches(state: PlatformState, claims: Claims): boolean {
  if (claims.iss !== state.config.issuer) return false
  if (claims.aud !== state.config.audience) return false
  if (claims.clientId !== state.config.clientId) return false
  if (claims.environment !== state.config.environment) return false
  return claims.tenantId === state.config.tenantId
}

function subjectValid(claims: Claims, now: number, requiredScope: string): boolean {
  if (typeof claims.ownerNamespace !== 'string' || claims.ownerNamespace.length === 0) return false
  if (typeof claims.actorId !== 'string' || claims.actorId.length === 0) return false
  if (typeof claims.exp !== 'number' || claims.exp <= now || claims.iat > now) return false
  return scopesOf(claims).includes(requiredScope)
}

export function verifyToken(
  state: PlatformState,
  request: IncomingMessage,
  requiredScope: string,
): Claims | null {
  const token = bearer(request)
  if (token === undefined) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  if (!signatureValid(parts, state.config.publicKey)) return null
  const header = decodeSegment(parts[0])
  const claims = decodeSegment(parts[1]) as unknown as Claims
  const now = Math.floor(Date.now() / 1000)
  if (!headerValid(state, header)) return null
  if (!identityMatches(state, claims)) return null
  if (!subjectValid(claims, now, requiredScope)) return null
  return claims
}

export function contextMatches(claims: Claims, context: MediaContext): boolean {
  return (
    context.clientId === claims.clientId &&
    context.environment === claims.environment &&
    context.tenantId === claims.tenantId &&
    context.namespace === claims.ownerNamespace &&
    context.actorId === claims.actorId
  )
}

export function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

export function keyOf(
  claims: Claims,
  context: MediaContext,
  idempotencyKey: string,
  operation: string,
): string {
  return [
    textOf(context.clientId),
    textOf(context.environment),
    textOf(context.tenantId),
    textOf(context.namespace),
    operation,
    idempotencyKey,
  ].join('\u0000')
}

export function viewOf(execution: ExecutionRecord): Record<string, unknown> {
  return {
    executionId: execution.executionId,
    status: execution.status,
    progress: execution.progress,
    usageId: execution.usageId,
    assetVersionId: execution.assetVersionId,
    ...(execution.status === 'succeeded' && execution.output !== undefined
      ? { output: execution.output }
      : {}),
    ...(execution.status === 'failed' && execution.error !== undefined ? { error: execution.error } : {}),
  }
}

export function appendEvent(
  execution: ExecutionRecord,
  type: string,
  payload: Record<string, unknown>,
): void {
  execution.events.push({
    seq: execution.events.length + 1,
    type,
    attemptId: null,
    payload,
    createdAt: new Date().toISOString(),
  })
}

function workerToken(state: PlatformState, ownerNamespace: string): string {
  return createServiceToken(
    {
      keyId: state.config.keyId,
      issuer: state.config.issuer,
      audience: state.config.audience,
      clientId: state.config.clientId,
      environment: state.config.environment,
      tenantId: state.config.tenantId,
      ownerNamespace,
      scope: 'storage.read storage.write media.execute media.worker',
      ttlSeconds: 30,
      privateKey: state.workerKey,
    },
    {
      ownerNamespace,
      actorId: 'platform-worker',
      scope: 'storage.read storage.write media.execute media.worker',
    },
  ).token
}

type OutputUploadSession = {
  readonly uploadId: string
  readonly grantUrl: string
  readonly authHeaders: Record<string, string>
}

async function createOutputUpload(
  state: PlatformState,
  ownerNamespace: string,
  bytes: Buffer,
): Promise<OutputUploadSession> {
  const token = workerToken(state, ownerNamespace)
  const authHeaders = { Authorization: `Bearer ${token}`, 'X-Trace-Id': randomUUID() }
  const created = await fetch(`${state.assetsUrl}/v1/storage/uploads`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: 'frame-output.jpg',
      contentType: 'image/jpeg',
      byteSize: bytes.length,
      retentionClass: 'result',
    }),
  })
  if (created.status !== 201) throw new Error(`输出上传会话创建失败: ${created.status}`)
  const uploadPayload = (await created.json()) as {
    upload?: { uploadId?: string; uploadGrant?: { url?: string } }
  }
  const uploadId = uploadPayload.upload?.uploadId
  const grantUrl = uploadPayload.upload?.uploadGrant?.url
  if (typeof uploadId !== 'string' || typeof grantUrl !== 'string') {
    throw new Error('输出上传会话响应不完整')
  }
  return { uploadId, grantUrl, authHeaders }
}

async function putOutputPart(grantUrl: string, bytes: Buffer): Promise<void> {
  const target = new URL(grantUrl)
  target.searchParams.set('partNumber', '1')
  const uploaded = await fetch(target, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: bytes as unknown as BodyInit,
  })
  if (uploaded.status !== 200) throw new Error(`输出分片上传失败: ${uploaded.status}`)
}

async function completeOutputUpload(
  state: PlatformState,
  session: OutputUploadSession,
  bytes: Buffer,
  sha256: string,
): Promise<string> {
  const completed = await fetch(
    `${state.assetsUrl}/v1/storage/uploads/${encodeURIComponent(session.uploadId)}/complete`,
    {
      method: 'POST',
      headers: { ...session.authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha256, byteSize: bytes.length }),
    },
  )
  if (completed.status !== 201) throw new Error(`输出对象登记失败: ${completed.status}`)
  const body = (await completed.json()) as {
    version?: { versionId?: string; byteSize?: number; sha256?: string }
  }
  const versionId = body.version?.versionId
  if (typeof versionId !== 'string') throw new Error('输出对象响应不完整')
  return versionId
}

export async function workerUploadJpeg(
  state: PlatformState,
  ownerNamespace: string,
  bytes: Buffer,
): Promise<{ versionId: string; byteSize: number; sha256: string }> {
  const session = await createOutputUpload(state, ownerNamespace, bytes)
  await putOutputPart(session.grantUrl, bytes)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const versionId = await completeOutputUpload(state, session, bytes, sha256)
  return { versionId, byteSize: bytes.length, sha256 }
}

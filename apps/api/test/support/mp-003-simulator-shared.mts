import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Row, SimulatorClaims } from './mp-003-simulator-types.mts'

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
}

export function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function simulatorToken(claims: Partial<SimulatorClaims> & { scope?: string } = {}): string {
  const payload = {
    clientId: claims.clientId ?? 'console',
    ...(claims.environment === undefined ? {} : { environment: claims.environment }),
    tenantId: claims.tenantId ?? 'tenant-1',
    ownerNamespace: claims.ownerNamespace ?? 'ns:local',
    actorId: claims.actorId ?? 'user-1',
    scope: claims.scope ?? 'media.execute media.worker',
  }
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }), 'utf8').toString('base64url')
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `${header}.${body}.synthetic-signature`
}

function decodeTokenPayload(token: string): Row | undefined {
  const parts = token.split('.')
  if (parts.length !== 3) return undefined
  try {
    const parsed = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as unknown
    return isRecord(parsed) ? parsed : undefined
  } catch {
    // 不透明令牌仅用于契约客户端测试，按已认证处理。
    return undefined
  }
}

function validClaimsRecord(parsed: Row): boolean {
  if (typeof parsed.clientId !== 'string' || typeof parsed.tenantId !== 'string') return false
  return typeof parsed.ownerNamespace === 'string' && typeof parsed.scope === 'string'
}

function claimsFromRecord(parsed: Row): SimulatorClaims {
  return {
    clientId: parsed.clientId as string,
    ...(typeof parsed.environment === 'string' ? { environment: parsed.environment } : {}),
    tenantId: parsed.tenantId as string,
    ownerNamespace: parsed.ownerNamespace as string,
    ...(typeof parsed.actorId === 'string' ? { actorId: parsed.actorId } : {}),
    scope: parsed.scope as string,
  }
}

export function readToken(request: IncomingMessage): SimulatorClaims | null {
  const raw = request.headers.authorization
  if (typeof raw !== 'string' || !raw.startsWith('Bearer ')) return null
  const parsed = decodeTokenPayload(raw.slice('Bearer '.length))
  if (parsed === undefined || !validClaimsRecord(parsed)) return null
  return claimsFromRecord(parsed)
}

export function hasScope(claims: SimulatorClaims | null, scope: string): boolean {
  if (claims === null) return true
  return claims.scope.split(/\s+/u).includes(scope)
}

export function headerString(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name]
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined
}

export function checkCallerHeaders(request: IncomingMessage, claims: SimulatorClaims | null): boolean {
  if (claims === null) return true
  const tenant = headerString(request, 'x-tenant-id')
  const namespace = headerString(request, 'x-namespace')
  const actor = headerString(request, 'x-actor-id')
  return (
    tenant === claims.tenantId &&
    namespace === claims.ownerNamespace &&
    (claims.actorId === undefined || actor === claims.actorId)
  )
}

export function checkContext(context: unknown, claims: SimulatorClaims | null): boolean {
  if (claims === null) return true
  if (!isRecord(context)) return false
  return (
    context.clientId === claims.clientId &&
    (context.environment ?? '') === (claims.environment ?? '') &&
    context.tenantId === claims.tenantId &&
    context.namespace === claims.ownerNamespace &&
    (claims.actorId === undefined || context.actorId === claims.actorId)
  )
}

export async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

export function sendJson(response: ServerResponse, status: number, body?: unknown): void {
  if (response.writableEnded || response.destroyed) return
  if (body === undefined) {
    response.writeHead(status, { 'cache-control': 'no-store' })
    response.end()
    return
  }
  response.writeHead(status, JSON_HEADERS)
  response.end(JSON.stringify(body))
}

export function sendProblem(
  response: ServerResponse,
  status: number,
  code: string,
  retryable: boolean,
  traceId = 'sim-trace',
): void {
  sendJson(response, status, { code, traceId, retryable })
}

export function keyOf(scope: {
  clientId: string
  environment?: string
  tenantId: string
  ownerNamespace: string
  operation: string
  idempotencyKey: string
}): string {
  return [
    scope.clientId,
    scope.environment ?? '',
    scope.tenantId,
    scope.ownerNamespace,
    scope.operation,
    scope.idempotencyKey,
  ].join('\u001f')
}

export type ExecutionCallerCheck =
  | { readonly ok: true; readonly claims: SimulatorClaims | null }
  | { readonly ok: false; readonly status: 401 | 403; readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN' }

export function executionCallerCheck(request: IncomingMessage): ExecutionCallerCheck {
  const claims = readToken(request)
  if (claims === null && typeof request.headers.authorization !== 'string') {
    return { ok: false, status: 401, code: 'UNAUTHENTICATED' }
  }
  if (!hasScope(claims, 'media.execute')) return { ok: false, status: 403, code: 'FORBIDDEN' }
  return { ok: true, claims }
}

export function isTerminalStatus(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

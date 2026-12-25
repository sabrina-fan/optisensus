import { randomUUID } from 'node:crypto'
import { rejectHttp, type SimulatorHttp } from './mp-003-simulator-http.mts'
import { hasScope, isRecord, readToken, sendJson } from './mp-003-simulator-shared.mts'

function grantId(prefix: string): string {
  return `${prefix}${randomUUID()}`
}

function futureIso(seconds = 30): string {
  return new Date(Date.now() + seconds * 1000).toISOString()
}

function callerWithScope(ctx: SimulatorHttp, scope: string): boolean {
  const claims = readToken(ctx.request)
  if (claims === null) {
    rejectHttp(ctx, 401, 'UNAUTHENTICATED')
    return false
  }
  if (!hasScope(claims, scope)) {
    rejectHttp(ctx, 403, 'SERVICE_SCOPE_FORBIDDEN')
    return false
  }
  return true
}

function routeReadGrant(ctx: SimulatorHttp, versionId: string): boolean {
  if (ctx.method !== 'POST') return false
  if (!callerWithScope(ctx, 'storage.read')) return true
  const purpose = isRecord(ctx.body) && ctx.body.purpose === 'transfer' ? 'transfer' : 'preview'
  const grantIdText = grantId('gr_sim_')
  const grant = {
    grantId: grantIdText,
    url: `https://media-grants.simulator.invalid/v1/cos/grants/${encodeURIComponent(grantIdText)}`,
    method: 'GET',
    expiresAt: futureIso(),
    purpose,
    versionId,
  }
  ctx.state.log(ctx.method, ctx.path, 201, ctx.body, ctx.request)
  sendJson(ctx.response, 201, { grant })
  return true
}

function routeWriteGrants(ctx: SimulatorHttp): boolean {
  if (ctx.method !== 'POST') return false
  if (!callerWithScope(ctx, 'storage.write')) return true
  const body = isRecord(ctx.body) ? ctx.body : {}
  const contentType = typeof body.contentType === 'string' ? body.contentType : 'application/octet-stream'
  const maxBytes = typeof body.maxBytes === 'number' ? body.maxBytes : 0
  const writeId = grantId('wr_sim_')
  const grantIdText = grantId('gr_sim_')
  const grant = {
    grantId: grantIdText,
    url: `https://media-grants.simulator.invalid/v1/cos/grants/${encodeURIComponent(grantIdText)}`,
    method: 'PUT',
    expiresAt: futureIso(),
    maxBytes,
    contentType,
    writeId,
  }
  ctx.state.log(ctx.method, ctx.path, 201, ctx.body, ctx.request)
  sendJson(ctx.response, 201, { writeId, grant })
  return true
}

export function routeStorageGrants(ctx: SimulatorHttp): boolean {
  const parts = ctx.path.split('/').filter((part) => part.length > 0)
  if (parts[0] !== 'v1' || parts[1] !== 'storage') return false
  if (ctx.method === 'POST' && parts.length === 5 && parts[2] === 'assets' && parts[4] === 'read-grants') {
    return routeReadGrant(ctx, decodeURIComponent(parts[3]!))
  }
  if (ctx.method === 'POST' && parts.length === 3 && parts[2] === 'write-grants') {
    return routeWriteGrants(ctx)
  }
  return false
}

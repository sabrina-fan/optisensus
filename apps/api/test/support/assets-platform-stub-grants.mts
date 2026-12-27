import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { iso, readJson, sendError, sendJson } from './assets-platform-stub-http.mts'
import { grantUrl, sameGrantScope, verifyToken } from './assets-platform-stub-state.mts'
import type { StubGrant, StubState, StubWrite } from './assets-platform-stub-types.mts'

const lifetimeMs = 60_000

export function enableDeriveGrants(state: StubState, versionId: string) {
  const source = state.versions.get(versionId)
  if (!source) throw new Error('派生源版本不存在')
  const entry = { versionId, scope: source.scope }
  state.deriveSources.add(entry)
  return () => {
    state.deriveSources.delete(entry)
  }
}

function deriveWrite(state: StubState, write: StubWrite) {
  return (
    write.retentionClass === 'result' &&
    ['audio/wav', 'video/mp4'].includes(write.contentType) &&
    [...state.deriveSources].some((source) => sameGrantScope(source.scope, write.scope))
  )
}

function deriveUrl(grant: StubGrant, request: IncomingMessage) {
  return grantUrl(grant, request, 'https', '127.0.0.1:' + request.socket.localPort)
}

export function issueWrite(
  state: StubState,
  request: IncomingMessage,
  write: StubWrite,
  hardExpiresAt = Date.now() + lifetimeMs,
) {
  const expiresAt = Math.min(hardExpiresAt, Date.now() + (state.config.writeGrantTtlSeconds ?? 30) * 1000)
  const grant: StubGrant = {
    grantId: 'gstub_' + randomUUID(),
    kind: 'write',
    writeId: write.writeId,
    scope: write.scope,
    expiresAt: expiresAt / 1000,
    hardExpiresAt,
  }
  state.grants.set(grant.grantId, grant)
  return {
    grantId: grant.grantId,
    url: deriveWrite(state, write) ? deriveUrl(grant, request) : grantUrl(grant, request),
    method: 'PUT',
    expiresAt: iso(expiresAt),
    writeId: write.writeId,
    maxBytes: write.maxBytes,
    contentType: write.contentType,
  }
}

type ReadTarget = Pick<Extract<StubGrant, { kind: 'read' }>, 'versionId' | 'purpose' | 'scope'>
export function issueRead(
  state: StubState,
  request: IncomingMessage,
  target: ReadTarget,
  actorId: string,
  hardExpiresAt?: number,
) {
  const { versionId, purpose, scope } = target
  const derive =
    purpose === 'transfer' &&
    [...state.deriveSources].some(
      (source) => source.versionId === versionId && sameGrantScope(source.scope, scope),
    )
  const expiry = Math.floor(Date.now() / 1000) + (state.config.readGrantTtlSeconds ?? 30)
  const limit = hardExpiresAt ?? Date.now() + lifetimeMs
  const expiresAt = derive || hardExpiresAt !== undefined ? Math.min(expiry, limit / 1000) : expiry
  const grant: StubGrant = {
    grantId: 'gstub_' + randomUUID(),
    kind: 'read',
    scope,
    versionId,
    purpose,
    expiresAt,
    hardExpiresAt: limit,
  }
  state.grants.set(grant.grantId, grant)
  state.readGrants.push({
    grantId: grant.grantId,
    versionId,
    ownerNamespace: scope.ownerNamespace,
    actorId,
    purpose,
  })
  return {
    grantId: grant.grantId,
    url: derive
      ? deriveUrl(grant, request)
      : grantUrl(grant, request, state.config.readGrantScheme, state.config.readGrantHost?.()),
    method: 'GET',
    expiresAt: iso(grant.expiresAt * 1000),
    purpose,
    versionId,
  }
}

function deny(response: ServerResponse) {
  sendError(response, 403, 'RESOURCE_ACCESS_DENIED', '资源不存在或无权访问')
}

function renew(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  grant: Exclude<StubGrant, { kind: 'upload' }>,
  actorId: string,
) {
  if (Date.now() >= grant.hardExpiresAt) return sendError(response, 403, 'GRANT_EXPIRED', '授权已过期')
  if (grant.kind === 'read') {
    const version = state.versions.get(grant.versionId)
    if (!version || !sameGrantScope(version.scope, grant.scope)) return deny(response)
    if (version.status !== 'ready')
      return sendError(response, 409, 'ASSET_VERSION_UNAVAILABLE', '素材版本不可用')
    return sendJson(response, 200, { grant: issueRead(state, request, grant, actorId, grant.hardExpiresAt) })
  }
  const write = state.writes.get(grant.writeId)
  if (!write || !sameGrantScope(write.scope, grant.scope)) return deny(response)
  if (write.status !== 'pending') return sendError(response, 409, 'WRITE_NOT_OPEN', '写入目标不可用')
  sendJson(response, 200, { grant: issueWrite(state, request, write, grant.hardExpiresAt) })
}

export async function handleRenewGrant(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  segment: string,
) {
  if (request.method !== 'POST') return sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
  const caller = verifyToken(state, request, response, 'storage.write')
  if (!caller) return
  const body = await readJson(request)
  if (!body || Object.keys(body).length) return sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
  let id: string
  try {
    id = decodeURIComponent(segment)
  } catch {
    return sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
  }
  const grant = state.grants.get(id)
  if (!grant || !sameGrantScope(grant.scope, caller.scope)) return deny(response)
  if (grant.revoked) return sendError(response, 403, 'GRANT_INVALID', '授权无效')
  if (grant.kind === 'upload') return sendError(response, 400, 'INVALID_INPUT', '请通过上传会话续签')
  renew(state, request, response, grant, caller.actorId)
}

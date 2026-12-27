import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { iso, readJson, sendError, sendJson } from './assets-platform-stub-http.mts'
import {
  consumeFault,
  findVersion,
  grantUrl,
  holdView,
  versionView,
  verifyToken,
} from './assets-platform-stub-state.mts'
import type {
  StubGrant,
  StubHold,
  StubState,
  StubVersion,
  StorageScope,
} from './assets-platform-stub-types.mts'

type AssetIo = {
  state: StubState
  request: IncomingMessage
  response: ServerResponse
  method: string
  actorId: string
}

type VersionTarget = { version: StubVersion; scope: StorageScope }
type HoldTarget = { versionId: string; ownerNamespace: string }

function pushHoldEvent(
  state: StubState,
  target: HoldTarget,
  action: 'acquire' | 'release',
  holderId: string,
  outcome: string,
): void {
  state.holdEvents.push({
    action,
    versionId: target.versionId,
    holderId,
    ownerNamespace: target.ownerNamespace,
    outcome,
  })
}

function targetOf(version: StubVersion, scope: StorageScope): VersionTarget {
  return { version, scope }
}

async function handleHoldAcquire(io: AssetIo, target: VersionTarget): Promise<void> {
  const { state, request, response, method } = io
  const { version, scope } = target
  if (method !== 'POST') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  const body = await readJson(request)
  if (body === null || typeof body.holderId !== 'string' || body.holderId.length === 0) {
    sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
    return
  }
  const holderId = body.holderId
  const eventTarget = { versionId: version.versionId, ownerNamespace: scope.ownerNamespace }
  if (consumeFault(state, 'hold', response)) {
    pushHoldEvent(state, eventTarget, 'acquire', holderId, 'fault')
    return
  }
  if (version.status !== 'ready') {
    pushHoldEvent(state, eventTarget, 'acquire', holderId, 'unavailable')
    sendError(response, 409, 'ASSET_VERSION_UNAVAILABLE', '素材版本不可用，请重新选择或上传')
    return
  }
  const gate = state.nextHoldGate
  if (gate !== null) {
    state.nextHoldGate = null
    gate.start()
    await gate.waitRelease
  }
  const existing = version.holds.get(holderId)
  if (existing !== undefined && existing.state === 'active') {
    pushHoldEvent(state, eventTarget, 'acquire', holderId, 'already_active')
    sendJson(response, 200, { hold: holdView(existing) })
    return
  }
  const hold: StubHold = {
    versionId: version.versionId,
    holderId,
    state: 'active',
    createdAt: new Date().toISOString(),
  }
  version.holds.set(holderId, hold)
  pushHoldEvent(state, eventTarget, 'acquire', holderId, 'active')
  sendJson(response, 201, { hold: holdView(hold) })
}

function handleHoldRelease(io: AssetIo, target: VersionTarget, holderId: string): void {
  const { state, response, method } = io
  const { version, scope } = target
  if (method !== 'DELETE') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  const eventTarget = { versionId: version.versionId, ownerNamespace: scope.ownerNamespace }
  if (consumeFault(state, 'release', response)) {
    pushHoldEvent(state, eventTarget, 'release', holderId, 'fault')
    return
  }
  const existing = version.holds.get(holderId)
  if (existing !== undefined && existing.state === 'active') {
    existing.state = 'released'
    existing.releasedAt = new Date().toISOString()
  }
  pushHoldEvent(state, eventTarget, 'release', holderId, 'released')
  sendJson(response, 200, {
    hold: {
      versionId: version.versionId,
      holderId,
      state: 'released',
      ...(existing?.releasedAt === undefined ? {} : { releasedAt: existing.releasedAt }),
    },
  })
}

async function handleReadGrant(io: AssetIo, target: VersionTarget): Promise<void> {
  const { state, request, response, method } = io
  const { version, scope } = target
  if (method !== 'POST') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return
  }
  const body = (await readJson(request)) ?? {}
  const purpose = body.purpose === 'transfer' ? 'transfer' : 'preview'
  if (version.status !== 'ready') {
    sendError(response, 409, 'ASSET_VERSION_UNAVAILABLE', '素材版本不可用，请重新选择或上传')
    return
  }
  const grant: StubGrant = {
    grantId: `gstub_${randomUUID()}`,
    kind: 'read',
    scope,
    versionId: version.versionId,
    purpose,
    expiresAt: Math.floor(Date.now() / 1000) + (state.config.readGrantTtlSeconds ?? 30),
  }
  state.grants.set(grant.grantId, grant)
  state.readGrants.push({
    grantId: grant.grantId,
    versionId: version.versionId,
    ownerNamespace: scope.ownerNamespace,
    actorId: io.actorId,
    purpose,
  })
  sendJson(response, 201, {
    grant: {
      grantId: grant.grantId,
      url: grantUrl(grant, request, state.config.readGrantScheme, state.config.readGrantHost?.()),
      method: 'GET',
      expiresAt: iso(grant.expiresAt * 1000),
      purpose,
      versionId: version.versionId,
    },
  })
}

async function dispatchAssetAction(
  io: AssetIo,
  target: VersionTarget,
  action: string | undefined,
  extra: string | undefined,
): Promise<void> {
  const { response, method } = io
  if (action === undefined) {
    if (method !== 'GET') sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    else sendJson(response, 200, { version: versionView(target.version) })
    return
  }
  if (action === 'holds' && extra === undefined) {
    await handleHoldAcquire(io, target)
    return
  }
  if (action === 'holds' && extra !== undefined) {
    handleHoldRelease(io, target, decodeURIComponent(extra))
    return
  }
  if (action === 'read-grants') await handleReadGrant(io, target)
}

export async function handleAssetVersion(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  method: string,
): Promise<boolean> {
  const match = /^\/v1\/storage\/assets\/([^/]+)(?:\/(holds|read-grants)(?:\/([^/]+))?)?$/u.exec(pathname)
  if (match === null) return false
  const versionId = decodeURIComponent(match[1]!)
  const action = match[2]
  const extra = match[3]
  const requiredScope = action === 'read-grants' || action === undefined ? 'storage.read' : 'storage.write'
  const caller = verifyToken(state, request, response, requiredScope)
  if (caller === null) return true
  const version = findVersion(state, caller.scope, versionId)
  if (version === null) {
    sendError(response, 403, 'RESOURCE_ACCESS_DENIED', '资源不存在或无权访问')
    return true
  }
  const io: AssetIo = { state, request, response, method, actorId: caller.actorId }
  await dispatchAssetAction(io, targetOf(version, caller.scope), action, extra)
  return true
}

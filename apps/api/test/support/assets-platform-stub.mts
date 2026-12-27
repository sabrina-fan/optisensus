import { enableDeriveGrants } from './assets-platform-stub-grants.mts'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { sendError } from './assets-platform-stub-http.mts'
import { dispatchStubRequest } from './assets-platform-stub-router.mts'
import { createStubState, createVersion } from './assets-platform-stub-state.mts'
import type {
  AssetsPlatformStub,
  AssetsPlatformStubConfig,
  RequestObservation,
  StubState,
} from './assets-platform-stub-types.mts'

export type { AssetsPlatformStub, AssetsPlatformStubConfig } from './assets-platform-stub-types.mts'

function activeHoldsOf(state: StubState, versionId: string): string[] {
  const version = state.versions.get(versionId)
  if (version === undefined) return []
  return [...version.holds.values()].filter((hold) => hold.state === 'active').map((hold) => hold.holderId)
}

function versionSummary(state: StubState, versionId: string): ReturnType<AssetsPlatformStub['version']> {
  const version = state.versions.get(versionId)
  if (version === undefined) return null
  return {
    versionId: version.versionId,
    status: version.status,
    sha256: version.sha256,
    byteSize: version.byteSize,
    contentType: version.contentType,
    fileName: version.fileName,
    deduplicated: version.deduplicated,
    retentionClass: version.retentionClass,
    ownerNamespace: version.scope.ownerNamespace,
    activeHolds: activeHoldsOf(state, versionId),
  }
}

function seedUnregistered(
  state: StubState,
  input: Parameters<AssetsPlatformStub['seedUnregisteredVersion']>[0],
): string {
  const version = createVersion(state, {
    scope: {
      ownerNamespace: input.ownerNamespace,
      clientId: state.config.clientId,
      environment: state.config.environment ?? null,
      tenantId: state.config.tenantId,
    },
    ...(input.versionId === undefined ? {} : { versionId: input.versionId }),
    bytes: input.bytes,
    contentType: input.contentType,
    fileName: input.fileName,
    retentionClass: input.retentionClass ?? 'original',
    status: input.status ?? 'ready',
  })
  return version.versionId
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise<void>((resolveClose) => server.close(() => resolveClose()))
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function pauseHold(state: StubState): { started: Promise<void>; release: () => void } {
  const started = deferred()
  const release = deferred()
  state.nextHoldGate = {
    started: started.promise,
    start: started.resolve,
    waitRelease: release.promise,
    release: release.resolve,
  }
  return { started: started.promise, release: release.resolve }
}

type PauseReadOptions = NonNullable<Parameters<AssetsPlatformStub['pauseNextRead']>[0]>

function pauseRead(state: StubState, options: PauseReadOptions = {}) {
  const started = deferred()
  const firstChunk = deferred()
  const release = deferred()
  const aborted = deferred()
  const finished = deferred()
  state.nextReadGate = {
    ...(options.chunkSize === undefined ? {} : { chunkSize: options.chunkSize }),
    started: started.promise,
    start: started.resolve,
    firstChunk: firstChunk.promise,
    first: firstChunk.resolve,
    waitRelease: release.promise,
    release: release.resolve,
    aborted: aborted.promise,
    abort: aborted.resolve,
    finished: finished.promise,
    finish: finished.resolve,
  }
  return {
    started: started.promise,
    firstChunk: firstChunk.promise,
    release: release.resolve,
    aborted: aborted.promise,
    finished: finished.promise,
  }
}

function stubControls(state: StubState, server: Server, url: string): AssetsPlatformStub {
  return {
    url,
    requests: state.requests,
    holdEvents: state.holdEvents,
    readGrants: state.readGrants,
    requestsFor: (versionId): RequestObservation[] =>
      state.requests.filter((entry) => entry.pathname.includes(versionId)),
    enableDeriveGrants: (versionId) => enableDeriveGrants(state, versionId),
    revokeGrant(grantId) {
      const grant = state.grants.get(grantId)
      if (!grant) throw new Error('授权不存在')
      grant.revoked = true
    },
    failNext(kind, fault = {}) {
      state.faults[kind] = {
        status: fault.status ?? 503,
        code: fault.code ?? 'PLATFORM_UNAVAILABLE',
        message: fault.message ?? '中台服务暂时不可用',
      }
    },
    pauseNextHold: () => pauseHold(state),
    pauseNextRead: (options = {}) => pauseRead(state, options),
    corruptNextRead(mode) {
      state.readCorruption = mode
    },
    activeHolds: (versionId) => activeHoldsOf(state, versionId),
    isHeld: (versionId, holderId) => state.versions.get(versionId)?.holds.get(holderId)?.state === 'active',
    version: (versionId) => versionSummary(state, versionId),
    markPendingDelete(versionId) {
      const version = state.versions.get(versionId)
      if (version === undefined) return false
      version.status = 'pending_delete'
      return true
    },
    ageVersion(versionId, ageMs) {
      const version = state.versions.get(versionId)
      if (version === undefined) return false
      version.createdAt = new Date(Date.now() - ageMs).toISOString()
      return true
    },
    seedHold(versionId, holderId) {
      const version = state.versions.get(versionId)
      if (version === undefined) return false
      version.holds.set(holderId, {
        versionId,
        holderId,
        state: 'active',
        createdAt: new Date().toISOString(),
      })
      return true
    },
    seedUnregisteredVersion: (input) => seedUnregistered(state, input),
    close: () => closeServer(server),
  }
}

export async function startAssetsPlatformStub(config: AssetsPlatformStubConfig): Promise<AssetsPlatformStub> {
  const state = createStubState(config)
  const server: Server = createServer((request, response) => {
    if (state.config.cors) {
      response.setHeader('Access-Control-Allow-Origin', '*')
      response.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS')
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Authorization')
      response.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, ETag')
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { 'Access-Control-Max-Age': '600' })
        response.end()
        return
      }
    }
    void dispatchStubRequest(state, request, response).catch(() => {
      if (!response.writableEnded) sendError(response, 500, 'INTERNAL_ERROR', '服务暂时无法处理请求')
    })
  })
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return stubControls(state, server, `http://127.0.0.1:${address.port}`)
}

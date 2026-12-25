import type { IncomingMessage, ServerResponse } from 'node:http'
import { consumeFault, verifyToken } from './assets-platform-stub-state.mts'
import { readJson, sendError, sendJson } from './assets-platform-stub-http.mts'
import type { StubState, StubVersion } from './assets-platform-stub-types.mts'

const GRACE_MS = 300_000
const RETENTION_MS = 86_400_000

type CleanupPhase = 'all' | 'mark' | 'delete'

function activeHolds(version: StubVersion): number {
  return [...version.holds.values()].filter((hold) => hold.state === 'active').length
}

function hasPendingUpload(state: StubState, version: StubVersion): boolean {
  for (const upload of state.uploads.values()) {
    if (upload.status === 'pending' && upload.scope.ownerNamespace === version.scope.ownerNamespace) {
      return true
    }
  }
  return false
}

function eligibleTemp(state: StubState, version: StubVersion, now: number): boolean {
  const created = Date.parse(version.createdAt)
  return (
    version.retentionClass === 'temp' &&
    created + GRACE_MS <= now &&
    created + RETENTION_MS <= now &&
    activeHolds(version) === 0 &&
    !hasPendingUpload(state, version)
  )
}

function phaseOf(body: Record<string, unknown>): CleanupPhase | null {
  const phase = body.phase
  if (phase === undefined) return 'all'
  return phase === 'all' || phase === 'mark' || phase === 'delete' ? phase : null
}

type CleanupCounts = {
  markedVersions: number
  deletedVersions: number
  deletedObjects: number
  retained: number
}

function markVersion(
  version: StubVersion,
  phase: CleanupPhase,
  now: number,
  state: StubState,
  counts: CleanupCounts,
): boolean {
  if (phase === 'delete' || version.status !== 'ready' || !eligibleTemp(state, version, now)) {
    return false
  }
  version.status = 'pending_delete'
  counts.markedVersions += 1
  return true
}

function deleteVersion(
  state: StubState,
  version: StubVersion,
  phase: CleanupPhase,
  now: number,
  counts: CleanupCounts,
): boolean {
  if (phase === 'mark' || version.status !== 'pending_delete' || !eligibleTemp(state, version, now)) {
    return false
  }
  version.status = 'deleted'
  if (version.bytes.length > 0) counts.deletedObjects += 1
  version.bytes = Buffer.alloc(0)
  counts.deletedVersions += 1
  state.storedContent.delete(`${version.scope.ownerNamespace}|${version.sha256}`)
  return true
}

function processVersion(
  state: StubState,
  version: StubVersion,
  phase: CleanupPhase,
  now: number,
  counts: CleanupCounts,
): void {
  if (version.status === 'deleted') {
    counts.retained += 1
    return
  }
  if (markVersion(version, phase, now, state, counts) && phase === 'mark') return
  if (deleteVersion(state, version, phase, now, counts)) return
  counts.retained += 1
}

export async function handleCleanupRun(
  state: StubState,
  request: IncomingMessage,
  response: ServerResponse,
  method: string,
): Promise<boolean> {
  if (method !== 'POST') {
    sendError(response, 405, 'METHOD_NOT_ALLOWED', '请求方法不支持')
    return true
  }
  if (verifyToken(state, request, response, 'storage.admin') === null) return true
  const body = await readJson(request)
  const phase = body === null ? null : phaseOf(body)
  if (body === null || phase === null) {
    sendError(response, 400, 'INVALID_INPUT', '请求参数不合法')
    return true
  }
  if (consumeFault(state, 'cleanup', response)) return true
  const counts: CleanupCounts = { markedVersions: 0, deletedVersions: 0, deletedObjects: 0, retained: 0 }
  const now = Date.now()
  for (const version of state.versions.values()) processVersion(state, version, phase, now, counts)
  sendJson(response, 200, {
    cleanup: { scanned: state.versions.size, ...counts, cleanedUploads: 0, cleanedWrites: 0 },
  })
  return true
}

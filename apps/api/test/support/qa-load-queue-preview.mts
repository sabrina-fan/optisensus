import assert from 'node:assert/strict'
import { readGrantBytes, requestReadGrant, sha256Hex } from './assets-http-flow.mts'
import { assertError } from './book-studio-http-assert.mts'
import { inspectPreviewCache } from './qa-load-cache.mts'
import { namespacePrefix } from './qa-load-inspect.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { QaLoadFixtures } from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'
import { ensurePreviewFor } from './qa-load-workloads.mts'
import { cleanupPreview, mapPreview, releaseLease, type PreviewRequest } from './preview-http-flow.mts'

type PreviewLease = { id: string; expiresAt: string }

async function lockAndReleaseLease(
  env: QaLoadEnvironment,
  request: PreviewRequest,
  lease: PreviewLease,
  metrics: LoadMetrics,
) {
  const locked = await metrics.timed('queue.preview.cleanup', () => cleanupPreview(env.ctx, request))
  assert.equal(locked.status, 200, locked.text.slice(0, 200))
  const lockedCleanup = (locked.body as { cleanup: Record<string, unknown> }).cleanup
  assert.equal(lockedCleanup.outcome, 'skipped')
  assert.equal(lockedCleanup.reason, 'in_use')
  assert.equal(lockedCleanup.leaseExpiresAt, lease.expiresAt)

  const mismatch = await releaseLease(env.ctx, request, { leaseId: 'pls_wrong_lease' })
  assertError(mismatch, 409, 'PREVIEW_LEASE_MISMATCH')

  const released = await metrics.timed('queue.preview.leaseRelease', () =>
    releaseLease(env.ctx, request, { leaseId: lease.id }),
  )
  assert.equal(released.status, 200, released.text.slice(0, 200))
  const releasedBody = released.body as {
    status: string
    released: boolean
    reason: string
    lease: unknown
    cache: { state: string; scopeHash: string; expiresAt?: string }
  }
  assert.equal(releasedBody.status, 'ok')
  assert.equal(releasedBody.released, true)
  assert.equal(releasedBody.reason, 'released')
  assert.equal(releasedBody.lease, null)
  assert.equal(releasedBody.cache.state, 'ready')
  assert.ok(releasedBody.cache.expiresAt)
  return { lockedCleanup, releasedBody }
}

async function removeLeasedEntry(
  env: QaLoadEnvironment,
  request: PreviewRequest,
  preview: { proxyVersionId: string },
  previewCacheBaseline: number,
  metrics: LoadMetrics,
) {
  const removedResponse = await metrics.timed('queue.preview.cleanup', () => cleanupPreview(env.ctx, request))
  assert.equal(removedResponse.status, 200, removedResponse.text.slice(0, 200))
  const removed = (removedResponse.body as { cleanup: Record<string, unknown> }).cleanup
  assert.equal(removed.outcome, 'removed')
  assert.equal(removed.proxyVersionId, preview.proxyVersionId)
  const cacheAfter = await inspectPreviewCache(env.dirs.previewCache)
  assert.equal(cacheAfter.invalid, 0)
  assert.equal(cacheAfter.files, previewCacheBaseline)
  assert.equal(cacheAfter.states.ready ?? 0, previewCacheBaseline)
  return { removed, cacheAfter }
}

async function assertOriginalReadable(env: QaLoadEnvironment, fixtures: QaLoadFixtures) {
  const grant = await requestReadGrant(
    env.ctx,
    env.groups.ic,
    fixtures.projectIc,
    fixtures.queuePreviewVideo.asset.id,
    fixtures.queuePreviewVideo.version.versionId,
    'transfer',
  )
  const original = await readGrantBytes(grant)
  assert.equal(original.status, 200)
  assert.equal(original.bytes.length, fixtures.queuePreviewVideo.version.byteSize)
  assert.equal(sha256Hex(original.bytes), fixtures.queuePreviewVideo.version.sha256)
  return {
    byteSize: original.bytes.length,
    sha256Matches: sha256Hex(original.bytes) === fixtures.queuePreviewVideo.version.sha256,
  }
}

export async function runPreviewLeaseScenario(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
  previewCacheBaseline: number,
): Promise<Record<string, unknown>> {
  const countsBefore = await env.runtimeDb.counts(namespacePrefix(env))
  const preview = await ensurePreviewFor({
    env,
    fixtures,
    video: fixtures.queuePreviewVideo,
    metrics,
    label: 'queue.preview.ensure',
    options: { withPlayback: true, expectedHit: false },
  })
  const lease = preview.preview.lease
  assert.ok(lease, '预览就绪应返回租约')
  assert.equal(preview.preview.cache.state, 'ready')
  const request = preview.request

  const locked = await lockAndReleaseLease(env, request, lease, metrics)
  const removed = await removeLeasedEntry(env, request, preview, previewCacheBaseline, metrics)
  const cacheAfter = removed.cacheAfter

  const countsAfter = await env.runtimeDb.counts(namespacePrefix(env))
  assert.equal(countsAfter.holdsActive, countsBefore.holdsActive)
  assert.equal(countsAfter.holdsReleased, countsBefore.holdsReleased + 1)

  const mappedAfter = await metrics.timed('queue.preview.mapAfterCleanup', () =>
    mapPreview(env.ctx, request, 1),
  )
  assert.equal(mappedAfter.status, 409, mappedAfter.text.slice(0, 200))
  assert.equal((mappedAfter.body as { code?: string }).code, 'PREVIEW_NOT_READY')
  const originalReadable = await assertOriginalReadable(env, fixtures)

  return {
    leaseIdPrefix: lease.id.slice(0, 4),
    leaseExpiresAt: lease.expiresAt,
    cleanupLocked: locked.lockedCleanup,
    cleanupRemoved: removed.removed,
    mismatchCode: 'PREVIEW_LEASE_MISMATCH',
    cacheBefore: previewCacheBaseline,
    cacheAfter,
    holdsDelta: {
      active: countsAfter.holdsActive - countsBefore.holdsActive,
      released: countsAfter.holdsReleased - countsBefore.holdsReleased,
    },
    originalReadable,
  }
}

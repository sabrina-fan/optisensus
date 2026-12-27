import assert from 'node:assert/strict'
import {
  prepareStorageCleanupFixture,
  releaseStorageCleanupFixture,
  storageCleanupFixture,
  storageCleanupResiduals,
} from '../../../../infrastructure/database/support/qa-storage-cleanup-runtime-db.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import {
  countOf,
  createStorageCleanupClient,
  platformErrorCode,
  platformJson,
} from './qa-shared-real-external-common.mts'

export type CleanupCounts = {
  scanned: number
  markedVersions: number
  deletedVersions: number
  deletedObjects: number
  cleanedUploads: number
  cleanedWrites: number
  retained: number
}

export type CleanupOutcome = {
  cleanup: CleanupCounts
  versions: number
  objects: number
  residualDisposals: number
  remainingLive: number
}

function cleanupCountsOf(response: { status: number; body: unknown }): CleanupCounts {
  assert.ok(
    typeof response.body === 'object' && response.body !== null && !Array.isArray(response.body),
    '清理响应应为对象',
  )
  const body = response.body as Record<string, unknown>
  assert.ok(
    typeof body.cleanup === 'object' && body.cleanup !== null && !Array.isArray(body.cleanup),
    '清理结果应为对象',
  )
  const cleanup = body.cleanup as Record<string, unknown>
  return {
    scanned: countOf(cleanup.scanned),
    markedVersions: countOf(cleanup.markedVersions),
    deletedVersions: countOf(cleanup.deletedVersions),
    deletedObjects: countOf(cleanup.deletedObjects),
    cleanedUploads: countOf(cleanup.cleanedUploads),
    cleanedWrites: countOf(cleanup.cleanedWrites),
    retained: countOf(cleanup.retained),
  }
}

function addCounts(left: CleanupCounts, right: CleanupCounts): CleanupCounts {
  return {
    scanned: left.scanned + right.scanned,
    markedVersions: left.markedVersions + right.markedVersions,
    deletedVersions: left.deletedVersions + right.deletedVersions,
    deletedObjects: left.deletedObjects + right.deletedObjects,
    cleanedUploads: left.cleanedUploads + right.cleanedUploads,
    cleanedWrites: left.cleanedWrites + right.cleanedWrites,
    retained: left.retained + right.retained,
  }
}

function emptyCleanupCounts(): CleanupCounts {
  return {
    scanned: 0,
    markedVersions: 0,
    deletedVersions: 0,
    deletedObjects: 0,
    cleanedUploads: 0,
    cleanedWrites: 0,
    retained: 0,
  }
}

async function runCleanup(
  env: QaLoadEnvironment,
  cleanupClient: ReturnType<typeof createStorageCleanupClient>,
  namespaces: readonly string[],
): Promise<CleanupCounts> {
  let cleanup = emptyCleanupCounts()
  for (const namespace of namespaces) {
    const response = await platformJson(`${env.urls.platformApi}/v1/storage/cleanup/run`, {
      method: 'POST',
      token: cleanupClient.token(env.context.manifest, namespace),
      body: { phase: 'all' },
    })
    assert.equal(
      response.status,
      200,
      `存储清理失败（${response.status} ${platformErrorCode(response.body) ?? ''}）`,
    )
    cleanup = addCounts(cleanup, cleanupCountsOf(response))
  }
  return cleanup
}

export async function cleanupRegisteredObjects(
  env: QaLoadEnvironment,
  cleanupClient: ReturnType<typeof createStorageCleanupClient>,
  namespaces: readonly string[],
  fileNames: readonly string[],
): Promise<CleanupOutcome> {
  if (namespaces.length === 0) {
    return { cleanup: emptyCleanupCounts(), versions: 0, objects: 0, residualDisposals: 0, remainingLive: 0 }
  }
  const { versions, uploads } = await storageCleanupFixture(env.runtimeDb, namespaces, fileNames)
  const uploadObjectKeys = await prepareStorageCleanupFixture(env.runtimeDb, uploads)
  const versionIds = versions.map((row) => row.id)
  if (versionIds.length > 0) await releaseStorageCleanupFixture(env.runtimeDb, versionIds, namespaces)
  const cleanup = await runCleanup(env, cleanupClient, namespaces)
  const objectKeys = [...new Set([...versions.map((row) => row.object_key), ...uploadObjectKeys])]
  const { residualDisposals, remainingLive } = await storageCleanupResiduals(
    env.runtimeDb,
    namespaces,
    versionIds,
    objectKeys,
  )
  return {
    cleanup,
    versions: versions.length,
    objects: new Set(versions.map((row) => row.object_key)).size,
    residualDisposals,
    remainingLive,
  }
}

export async function assertReadyRegisteredVersions(
  env: QaLoadEnvironment,
  namespaces: readonly string[],
  fileNames: readonly string[],
  expected: number,
): Promise<void> {
  const before = await storageCleanupFixture(env.runtimeDb, namespaces, fileNames)
  assert.equal(before.versions.length, expected)
  assert.ok(before.versions.every((row) => row.status === 'ready'))
}

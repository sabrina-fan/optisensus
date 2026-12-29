import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildZip } from './imports-zip-builder.mts'
import { mappedResult, requestOf } from './original-migration-unit-fixtures.mts'
import type { MigrationDeps, MigrationReport, MigrationRequest } from '../../src/original-migration/index.ts'
const { LocalObjectStorePlatform, runOriginalMigration } = (await import(
  new URL('../../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../../src/original-migration/index.ts')
const { sha256 } = (await import(
  new URL('../../dist/original-migration/util.js', import.meta.url).href
)) as typeof import('../../src/original-migration/util.ts')

type Platform = InstanceType<typeof LocalObjectStorePlatform>

function canvasState(id: string) {
  return {
    id,
    name: 'migrated-canvas',
    version: 1,
    status: 'active' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    document: {},
  }
}

export function editableCanvas(platform: Platform) {
  const deleted: string[] = []
  const states = new Map(['prj_unit_removed', 'prj_unit_modified'].map((id) => [id, canvasState(id)]))
  const deps = {
    platform,
    canvas: {
      open: async ({ projectId }: { projectId: string }) => {
        const state = states.get(projectId)
        if (state === undefined) throw new Error('CANVAS_NOT_FOUND')
        return state
      },
      softDelete: async ({ projectId, expectedVersion }: { projectId: string; expectedVersion: number }) => {
        const state = states.get(projectId)
        if (state === undefined || state.version !== expectedVersion)
          throw new Error('CANVAS_VERSION_CONFLICT')
        deleted.push(projectId)
        states.delete(projectId)
        return { version: 2 }
      },
    },
  } as unknown as MigrationDeps
  return { deps, states, deleted }
}

export function removableCanvas(platform: Platform) {
  const removed: string[] = []
  const canvas = canvasState('prj_unit_removable')
  const deps = {
    platform,
    canvas: {
      open: async () => canvas,
      softDelete: async ({ projectId }: { projectId: string }) => {
        removed.push(projectId)
        return { version: 2 }
      },
    },
  } as unknown as MigrationDeps
  return { deps, removed }
}

export async function rollbackSource(rootDir: string) {
  const source = join(rootDir, 'source')
  const cache = join(rootDir, 'cache')
  await mkdir(source, { recursive: true })
  const archive = buildZip([
    { name: 'projects.json', data: JSON.stringify({ app: 'infinite-canvas', version: 3, projects: [] }) },
  ])
  await writeFile(join(source, 'archive.zip'), archive)

  const platform = new LocalObjectStorePlatform(join(cache, 'object-store'))
  return { source, cache, archive, platform, request: requestOf(source, cache) }
}

export async function applyHeldTargets(
  platform: Platform,
  request: MigrationRequest,
  deps: MigrationDeps,
  { fileName, holder, canvasIds }: { fileName: string; holder: string; canvasIds: string[] },
) {
  const caller = { ownerNamespace: 'ns-original-unit', actorId: 'user-original-unit' }
  const upload = await platform.createUpload(caller, {
    fileName,
    contentType: 'video/mp4',
    byteSize: 4,
  })
  await platform.uploadPart(`${upload.uploadGrant!.url}?partNumber=1`, Buffer.from('held'), 'video/mp4')
  const completed = await platform.completeUpload(caller, upload.uploadId, {
    sha256: sha256('held'),
    byteSize: 4,
  })

  return runOriginalMigration('apply', request, deps, {
    adapters: {
      'ic-zip': async (context) => {
        await context.deps.platform.acquireHold(caller, completed.version.versionId, holder)
        return mappedResult(context, {
          status: 'created',
          targets: [
            ...canvasIds.map((id) => ({
              kind: 'canvas_project',
              id,
              status: 'created' as const,
              rollback: 'removed' as const,
            })),
            { kind: 'jm_task', id: 'jmt_unit_retained', status: 'created', rollback: 'retained' },
          ],
        })
      },
    },
  })
}

export function assertRetainedHolds(
  rolledBack: MigrationReport,
  platform: Platform,
  batchId: string,
  retained: number,
) {
  assert.equal(rolledBack.rollback?.removed, 1)
  assert.equal(rolledBack.rollback?.retained, retained)
  assert.equal(rolledBack.rollback?.releasedObjects, 0)
  assert.equal(rolledBack.rollback?.retainedHolds, 1)
  assert.equal(rolledBack.rollback?.targets.find((item) => item.kind === 'jm_task')?.status, 'retained')
  assert.equal(platform.holdCount(), 1)
  assert.equal(platform.batchHoldCount(batchId), 1)
}

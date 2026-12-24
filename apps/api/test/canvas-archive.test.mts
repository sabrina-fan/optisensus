import assert from 'node:assert/strict'
import test from 'node:test'
import type { AssetStore } from '../src/asset-store.ts'
import {
  importCanvasArchive,
  type CanvasArchiveImportDeps,
  type ImportCanvasArchiveParams,
} from '../src/canvas-archive-import.ts'
import { parseCanvasArchiveProjects } from '../src/canvas-archive-package.ts'
import {
  buildCanvasArchiveZip,
  CanvasArchiveZipError,
  MAX_CANVAS_ARCHIVE_BYTES,
} from '../src/canvas-archive-zip.ts'
import { CanvasProjectStore } from '../src/canvas/projects.ts'
import { parseImportArchive } from '../src/imports/index.ts'
import type { PlatformCaller, PlatformUpload } from '../src/platform-assets.client.ts'
import { canvasArchive, canvasArchiveDigests } from './support/canvas-archive-fixture.mts'

const scope = {
  workspaceId: 'ws-ic001b-unit',
  workbench: 'ic' as const,
  ownerNamespace: 'ns-ic001b-unit',
}

const caller: PlatformCaller = { ownerNamespace: scope.ownerNamespace, actorId: 'user-ic001b' }

type RegisterInput = Parameters<AssetStore['registerImportedAssets']>[0]
type DeleteInput = Parameters<AssetStore['deleteImportedAssets']>[0]
type OutboxInput = Parameters<AssetStore['enqueueReleaseOutbox']>[0]
type PlatformUploadInput = Parameters<CanvasArchiveImportDeps['platform']['createUpload']>[1]

function sequentialIds(): (prefix: string) => string {
  const counts = new Map<string, number>()
  return (prefix) => {
    const next = (counts.get(prefix) ?? 0) + 1
    counts.set(prefix, next)
    return `${prefix}_unit_${next}`
  }
}

function parsedFixture(options?: Parameters<typeof canvasArchive>[0]) {
  return parseImportArchive(canvasArchive(options), {
    workbench: 'ic',
    fileName: 'ic-001b-fixture.zip',
  })
}

function convertedProjects(options?: Parameters<typeof canvasArchive>[0]) {
  const conversion = parseCanvasArchiveProjects(parsedFixture(options))
  if (!conversion.ok) throw new Error(`fixture conversion failed: ${conversion.finding.code}`)
  return conversion.projects
}

function importParams(
  parsed: ReturnType<typeof parsedFixture>,
  projects: ReturnType<typeof convertedProjects>,
): ImportCanvasArchiveParams {
  return {
    scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace },
    parsed,
    projects,
    caller,
    idFactory: sequentialIds(),
    uploadPart: async () => true,
  }
}

function recordingAssetStore(options: {
  onRegister?: (input: RegisterInput) => void
  onDelete?: (input: DeleteInput) => void
  onOutbox?: (input: OutboxInput) => void
}): CanvasArchiveImportDeps['assetStore'] {
  return {
    findReusableImportVersion: async () => null,
    registerImportedAssets: async (input) => options.onRegister?.(input),
    deleteImportedAssets: async (input) => options.onDelete?.(input),
    enqueueReleaseOutbox: async (input) => {
      options.onOutbox?.(input)
      return {} as never
    },
  }
}

function throwsCanvasCode(action: () => unknown, code: string): void {
  assert.throws(action, (error: unknown) => (error as { code?: string }).code === code)
}

test('IC-001-B 归档 ZIP 写入器确定性输出并拒绝非法成员与超限', () => {
  const entries = [
    { name: 'projects.json', data: Buffer.from('{"app":"infinite-canvas","version":3}', 'utf8') },
    { name: 'files/a.bin', data: Buffer.from([0, 1, 2, 255]) },
  ]
  const first = buildCanvasArchiveZip(entries)
  const second = buildCanvasArchiveZip(entries)
  assert.deepEqual(first, second)
  // 标准 ZIP 魔数：local header、central directory、EOCD。
  assert.equal(first.subarray(0, 4).toString('hex'), '504b0304')
  assert.ok(first.includes(Buffer.from('504b0102', 'hex')))
  assert.equal(first.subarray(first.length - 22, first.length - 18).toString('hex'), '504b0506')

  for (const name of ['', '/abs.txt', 'a\\b.txt', 'a/../b.txt', '../a.txt', 'a//b.txt', 'bad\u0000.txt']) {
    assert.throws(
      () => buildCanvasArchiveZip([{ name, data: Buffer.from('x') }]),
      (error: unknown) => error instanceof CanvasArchiveZipError && error.code === 'invalid_entry',
    )
  }
  assert.throws(
    () =>
      buildCanvasArchiveZip([
        { name: 'same.txt', data: Buffer.from('a') },
        { name: 'same.txt', data: Buffer.from('b') },
      ]),
    (error: unknown) => error instanceof CanvasArchiveZipError && error.code === 'invalid_entry',
  )
  assert.throws(
    () => buildCanvasArchiveZip([]),
    (error: unknown) => error instanceof CanvasArchiveZipError && error.code === 'invalid_entry',
  )
  assert.throws(
    () => buildCanvasArchiveZip([{ name: 'huge.bin', data: Buffer.alloc(MAX_CANVAS_ARCHIVE_BYTES + 1) }]),
    (error: unknown) => error instanceof CanvasArchiveZipError && error.code === 'too_large',
  )
})

test('IC-001-B 归档转换保留媒体摘要，非法连线返回画布文档错误', () => {
  const parsed = parsedFixture()
  assert.equal(parsed.report.ready, true)
  const converted = parseCanvasArchiveProjects(parsed)
  assert.equal(converted.ok, true)
  if (!converted.ok) return
  assert.equal(converted.projects.length, 1)
  const project = converted.projects[0]
  assert.ok(project)
  assert.equal(project.document.nodes.length, 6)
  assert.equal(project.document.edges.length, 2)
  assert.deepEqual(
    project.document.media.map((media) => [media.storageKey, media.sha256]),
    Object.entries(canvasArchiveDigests).map(([key, sha]) => [key, sha]),
  )

  const invalid = parseImportArchive(canvasArchive({ invalidConnection: true }), {
    workbench: 'ic',
    fileName: 'ic-001b-invalid.zip',
  })
  const failed = parseCanvasArchiveProjects(invalid)
  assert.equal(failed.ok, false)
  if (failed.ok) return
  assert.equal(failed.finding.code, 'INVALID_CANVAS_PACKAGE')
  assert.equal(failed.finding.severity, 'error')
  assert.equal(failed.finding.location, 'projects.json')
})

test('IC-001-B 画布存储按显式 ID 批量导入', () => {
  const store = new CanvasProjectStore({ now: () => '2026-12-24T00:00:00.000Z' })
  const project = convertedProjects()[0]
  assert.ok(project)
  const imported = store.importArchive({
    scope,
    projects: [
      { id: 'prj_unit_a', project },
      { id: 'prj_unit_b', project: { ...project, name: '第二份工程' } },
    ],
  })
  assert.deepEqual(
    imported.map((item) => [item.id, item.name, item.version]),
    [
      ['prj_unit_a', project.name, 1],
      ['prj_unit_b', '第二份工程', 1],
    ],
  )
  assert.equal(imported[0]?.createdAt, project.createdAt)
  assert.equal(imported[0]?.document.nodes.length, 6)
  assert.deepEqual(
    store.list({ scope }).map((item) => item.id),
    ['prj_unit_a', 'prj_unit_b'],
  )
})

test('IC-001-B 画布存储冲突或校验失败时不写入', () => {
  const store = new CanvasProjectStore({ now: () => '2026-12-24T00:00:00.000Z' })
  const project = convertedProjects()[0]
  assert.ok(project)
  store.importArchive({ scope, projects: [{ id: 'prj_unit_a', project }] })
  throwsCanvasCode(
    () => store.importArchive({ scope, projects: [{ id: 'prj_unit_a', project }] }),
    'CANVAS_VERSION_CONFLICT',
  )
  throwsCanvasCode(
    () =>
      store.importArchive({
        scope,
        projects: [
          { id: 'prj_unit_c', project },
          { id: 'prj_unit_c', project },
        ],
      }),
    'INVALID_CANVAS_INPUT',
  )
  const invalidDocument = {
    ...project,
    document: { nodes: [] } as unknown as typeof project.document,
  }
  throwsCanvasCode(
    () =>
      store.importArchive({
        scope,
        projects: [
          { id: 'prj_unit_d', project },
          { id: 'prj_unit_e', project: invalidDocument },
        ],
      }),
    'INVALID_CANVAS_DOCUMENT',
  )
  // 整批准备完成后才写入：失败批次的 prj_unit_d 不应残留。
  assert.deepEqual(
    store.list({ scope }).map((item) => item.id),
    ['prj_unit_a'],
  )
})

function uploadResponse(uploadId: string, input: PlatformUploadInput): PlatformUpload {
  return {
    uploadId,
    status: 'open',
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
    retentionClass: input.retentionClass ?? 'original',
    partSizeBytes: 1_000_000,
    partCount: 1,
    uploadedParts: [],
    expiresAt: '2026-12-24T01:00:00.000Z',
    graceUntil: '2026-12-24T02:00:00.000Z',
    uploadGrant: {
      url: `https://platform.test/uploads/${uploadId}/grant`,
      method: 'PUT',
      expiresAt: '2026-12-24T01:00:00.000Z',
    },
  }
}

function fakePlatform(onRelease: (holderId: string) => void) {
  const created = new Map<string, { contentType: string; fileName: string; byteSize: number }>()
  const holds: { versionId: string; holderId: string }[] = []
  const released: { versionId: string; holderId: string }[] = []
  let seq = 0
  const platform: CanvasArchiveImportDeps['platform'] = {
    createUpload: async (_caller, input): Promise<PlatformUpload> => {
      seq += 1
      const uploadId = `upl_unit_${seq}`
      created.set(uploadId, {
        contentType: input.contentType,
        fileName: input.fileName,
        byteSize: input.byteSize,
      })
      return uploadResponse(uploadId, input)
    },
    completeUpload: async (_caller, uploadId, input) => {
      const source = created.get(uploadId)
      if (source === undefined) throw new Error('unknown upload')
      return {
        version: {
          versionId: `ver_unit_${uploadId}`,
          status: 'ready',
          sha256: input.sha256,
          byteSize: input.byteSize,
          contentType: source.contentType,
          fileName: source.fileName,
          retentionClass: 'original',
          createdAt: '2026-12-24T00:00:00.000Z',
          graceUntil: '2026-12-24T01:00:00.000Z',
          retentionUntil: '2026-12-25T00:00:00.000Z',
        },
        deduplicated: false,
      }
    },
    acquireHold: async (_caller, versionId, holderId) => {
      holds.push({ versionId, holderId })
    },
    releaseHold: async (_caller, versionId, holderId) => {
      released.push({ versionId, holderId })
      onRelease(holderId)
    },
  }
  return { platform, holds, released }
}

test('IC-001-B 画布写入失败回滚已登记资产与全部持有', async () => {
  const parsed = parsedFixture()
  const projects = convertedProjects()
  const deletions: DeleteInput[] = []
  const outbox: OutboxInput[] = []
  let registeredAssetCount = 0
  let registeredReferenceCount = 0
  const fake = fakePlatform(() => undefined)
  await assert.rejects(
    importCanvasArchive(importParams(parsed, projects), {
      canvasStore: {
        importArchive: async () => {
          throw new Error('canvas write failed')
        },
      },
      assetStore: recordingAssetStore({
        onRegister: (input) => {
          registeredAssetCount += input.assets.length
          registeredReferenceCount += input.reusedReferences.length
        },
        onDelete: (input) => {
          deletions.push(input)
        },
        onOutbox: (input) => {
          outbox.push(input)
        },
      }),
      platform: fake.platform,
    }),
    (error: unknown) => error instanceof Error && error.message === 'canvas write failed',
  )
  assert.equal(registeredAssetCount, 4)
  assert.equal(registeredReferenceCount, 0)
  assert.equal(fake.holds.length, 8)
  assert.equal(deletions.length, 1)
  assert.equal(deletions[0]?.workspaceId, scope.workspaceId)
  assert.equal(deletions[0]?.ownerNamespace, scope.ownerNamespace)
  assert.equal(deletions[0]?.assetIds.length, 4)
  assert.equal(deletions[0]?.linkIds.length, 4)
  assert.equal(deletions[0]?.referenceIds.length, 4)
  assert.equal(fake.released.length, 8)
  // 逆序释放：最后一次持有最先释放。
  assert.deepEqual(
    fake.released.map((item) => item.holderId),
    [...fake.holds].reverse().map((item) => item.holderId),
  )
  assert.equal(outbox.length, 0)
})

test('IC-001-B 持有释放失败进入补偿 outbox', async () => {
  const parsed = parsedFixture()
  const projects = convertedProjects()
  const outbox: OutboxInput[] = []
  let releaseAttempts = 0
  const fake = fakePlatform(() => {
    releaseAttempts += 1
    if (releaseAttempts === 1) throw new Error('release hold failed')
  })
  await assert.rejects(
    importCanvasArchive(importParams(parsed, projects), {
      canvasStore: {
        importArchive: async () => {
          throw new Error('canvas write failed')
        },
      },
      assetStore: recordingAssetStore({
        onOutbox: (input) => {
          outbox.push(input)
        },
      }),
      platform: fake.platform,
    }),
    (error: unknown) => error instanceof Error && error.message === 'canvas write failed',
  )
  assert.equal(outbox.length, 1)
  assert.equal(outbox[0]?.holderId, fake.holds[fake.holds.length - 1]?.holderId)
  assert.equal(outbox[0]?.platformVersionId, fake.holds[fake.holds.length - 1]?.versionId)
})

test('IC-001-B 归档导入按计划显式 ID 写入画布并保留媒体持有', async () => {
  const parsed = parsedFixture()
  const projects = convertedProjects()
  const store = new CanvasProjectStore({ now: () => '2026-12-24T00:00:00.000Z' })
  const fake = fakePlatform(() => undefined)
  const registrations: RegisterInput[] = []
  let deleted = false
  const result = await importCanvasArchive(importParams(parsed, projects), {
    canvasStore: { importArchive: async (input) => store.importArchive(input) },
    assetStore: recordingAssetStore({
      onRegister: (input) => {
        registrations.push(input)
      },
      onDelete: () => {
        deleted = true
      },
    }),
    platform: fake.platform,
  })
  assert.equal(deleted, false)
  assert.equal(fake.released.length, 0)
  assert.equal(fake.holds.length, 8)
  assert.equal(registrations.length, 1)
  assert.equal(result.length, 1)
  assert.equal(result[0]?.id, registrations[0]?.assets[0]?.projectId)
  assert.equal(result[0]?.version, 1)
  assert.equal(result[0]?.document.nodes.length, 6)
  assert.equal(result[0]?.document.edges.length, 2)
  assert.equal(result[0]?.document.media.length, 4)
  assert.equal(store.open({ scope, projectId: result[0]?.id ?? '' }).document.media.length, 4)
})

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import type { CanvasMediaSummary } from '../src/canvas/index.ts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import { buildZip, type ZipEntrySpec } from './support/imports-zip-builder.mts'

const { connectAssetStore } = (await import(
  new URL('../dist/asset-store.js', import.meta.url).href
)) as typeof import('../src/asset-store.ts')
const { connectCanvasStore } = (await import(
  new URL('../dist/canvas-store.js', import.meta.url).href
)) as typeof import('../src/canvas-store.ts')
const { ArtifactStore, catalogSources, LocalObjectStorePlatform, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')
const { runIcLargeAdapter } = (await import(
  new URL('../dist/original-migration/ic-large-adapter.js', import.meta.url).href
)) as typeof import('../src/original-migration/ic-large-adapter.ts')
const options = { adapters: { 'ic-zip': runIcLargeAdapter } }
const now = '2026-01-01T00:00:00.000Z'

function sample(partial = false) {
  const entries: ZipEntrySpec[] = []
  const projects = [2, 2, 3, 11, 9, 11].map((count, i) => {
    const files = Array.from({ length: count }, (_, j) => {
      const path = 'files/' + i + '-' + j + '.jpg'
      const data = Buffer.alloc(
        i < 2 && !j ? 34 * 1024 * 1024 : 128,
        (partial ? 128 : 0) + (i === 5 && !j ? 48 : 16 * i + j),
      )
      entries.push({ name: path, data })
      return { storageKey: 'key-' + i + '-' + j, path, mimeType: 'image/jpeg', bytes: data.length }
    })
    const nodes = Array.from({ length: [2, 2, 5, 12, 10, 12][i]! }, (_, j) => ({
      id: 'n' + j,
      type: files[j] ? 'image' : i === 3 ? 'video' : 'text',
      title: 'Example',
      width: 320,
      height: 180,
      position: { x: j * 360, y: 0 },
      metadata: files[j] ? { storageKey: files[j].storageKey, status: 'success' } : {},
    }))
    const connections = nodes
      .slice(1)
      .map((n, j) => ({ id: 'e' + j, fromNodeId: nodes[j]!.id, toNodeId: n.id, referenceOrder: j }))
    return {
      project: {
        id: 'board' + i,
        title: 'Board ' + i,
        createdAt: now,
        updatedAt: now,
        viewport: { x: 0, y: 0, k: 1 },
        backgroundMode: 'lines',
        nodes,
        connections,
        chatSessions: [],
        agentConfig: { mode: 'api', autoGenerateMedia: false },
        sidePanel: { open: true, width: 280 },
      },
      files,
    }
  })
  if (partial) {
    projects[0]!.files.push(projects[1]!.files[0]!)
    entries.splice(
      entries.findIndex((e) => e.name === projects[4]!.files[0]!.path),
      1,
    )
    entries[3]!.method = 8
    const tooLarge = projects[4]!.files[1]!
    tooLarge.bytes = 64 * 1024 * 1024 + 1
    const member = entries.find((e) => e.name === tooLarge.path)!
    member.method = 8
    member.data = Buffer.alloc(tooLarge.bytes)
  }
  const manifest = { app: 'infinite-canvas', version: 3, exportedAt: now, projects }
  return buildZip([{ name: 'projects.json', data: JSON.stringify(manifest) }, ...entries])
}

async function setup(root: string, env: Record<string, string | undefined>) {
  const canvas = await connectCanvasStore(env.OPTISENSUS_CANVAS_DATABASE_URL!)
  const asset = await connectAssetStore(env.OPTISENSUS_ASSETS_DATABASE_URL!)
  const paths = {
    ledgerFile: join(root, 'ledger.sqlite'),
    artifactsDir: join(root, 'artifacts'),
    objectStoreDir: join(root, 'objects'),
  }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  const source = join(root, 'large.zip')
  const scope = { workspaceId: 'ws-large', ownerNamespace: 'ns-large', userId: 'user-large' }
  const request = { sources: [source], scope, paths }
  const deps = { canvas, asset, platform }
  return {
    source,
    request,
    deps,
    scope: { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'ic' as const },
    async close() {
      platform.close()
      await Promise.all([asset.disconnect(), canvas.disconnect()])
    },
  }
}

type Setup = Awaited<ReturnType<typeof setup>>
async function checkMedia(
  media: readonly CanvasMediaSummary[],
  request: Setup['request'],
  deps: Setup['deps'],
  scope: Setup['scope'],
) {
  assert.equal(media.length, 38)
  assert.equal(new Set(media.map((m) => m.sha256)).size, 37)
  assert.equal(deps.platform.versionCount(), 37)
  assert.equal(
    await deps.asset.findReusableImportVersion(
      media[0]!.sha256!,
      media[0]!.mimeType,
      scope.workspaceId,
      'ns-other',
    ),
    null,
  )
  for (const m of media) {
    const digest = m.sha256!
    const bytes = await readFile(join(request.paths.objectStoreDir, 'objects', digest.slice(0, 2), digest))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest)
    const stored = await deps.asset.findReusableImportVersion(
      m.sha256!,
      m.mimeType,
      scope.workspaceId,
      scope.ownerNamespace,
    )
    assert.equal(stored?.link.byteSize, m.bytes)
  }
}
async function verifyLarge({ request, deps, scope }: Setup) {
  const apply = () => runOriginalMigration('apply', request, deps, options)
  const first = await apply()
  const unit = first.units[0]!
  console.log(unit.status, unit.metrics, unit.reasonCodes)
  assert.equal(first.thisRun.targetsCreated, 6)
  assert.equal(unit.status, 'mapped')
  assert.deepEqual(
    first.mappings.flatMap((m) => m.reasonCodes.filter((code) => code.startsWith('IC_PROJECT_'))).sort(),
    Array.from({ length: 6 }, (_, i) => 'IC_PROJECT_' + i),
  )
  const ids = first.mappings.map((m) => m.targetId)
  assert.equal(new Set(ids).size, 6)
  const opened = await Promise.all(ids.map((projectId) => deps.canvas.open({ scope, projectId })))
  assert.ok(
    first.mappings.every(
      (m) => m.sourceDigest === first.files[0]!.digest && m.sourceKey === first.files[0]!.sourceKey,
    ),
  )
  assert.equal(first.files[0]!.artifactKind, 'raw')
  const docs = opened.map((row) => row.document)
  assert.equal(docs.flatMap((d) => d.nodes).length, 43)
  assert.equal(docs.flatMap((d) => d.edges).length, 37)
  assert.equal(
    docs.flatMap((d) => d.nodes).filter((n) => n.type === 'video' && !n.metadata.storageKey).length,
    1,
  )
  await checkMedia(
    docs.flatMap((d) => d.media),
    request,
    deps,
    scope,
  )
  await assert.rejects(
    deps.canvas.open({ scope: { ...scope, ownerNamespace: 'ns-other' }, projectId: ids[0]! }),
  )
  const holds = deps.platform.holdCount()
  assert.equal(holds, 75)
  assert.equal(unit.metrics.retained_media, 0)
  assert.deepEqual(unit.missingReferenceDigests, [])
  const next = await apply()
  assert.equal(next.thisRun.targetsCreated, 0)
  assert.equal(next.thisRun.targetsReused, 6)
  assert.equal(deps.platform.holdCount(), holds)
  const check = await runOriginalMigration('verify', request, deps, options)
  assert.deepEqual(
    check.checks.filter((c) => c.status === 'failed'),
    [],
  )
  const result = await runOriginalMigration('rollback', request, deps, options)
  assert.equal(result.rollback?.removed, 6)
  assert.equal(deps.platform.holdCount(), 0)
  for (const projectId of ids) await assert.rejects(deps.canvas.open({ scope, projectId }))
}

async function verifyPartial({ request, deps, scope }: Setup) {
  const { canvas, platform, asset } = deps
  let failedDigest = ''
  const failing = {
    ...canvas,
    importArchive: async (input: Parameters<typeof canvas.importArchive>[0]) => {
      const project = input.projects[0]!.project
      if (project.name === 'Board 2') {
        failedDigest = project.document.media[0]!.sha256!
        throw new Error('simulated failure')
      }
      return canvas.importArchive(input)
    },
  }
  const report = await runOriginalMigration('apply', request, { ...deps, canvas: failing }, options)
  const unit = report.units[0]!
  console.log('partial', unit.metrics, unit.reasonCodes)
  assert.equal(report.thisRun.targetsCreated, 3)
  assert.equal(unit.status, 'rejected')
  assert.equal(unit.metrics.retained_projects, 3)
  assert.equal(unit.metrics.source_media, 39)
  assert.equal(unit.metrics.media, 24)
  assert.equal(unit.metrics.retained_media, 15)
  assert.equal(unit.missingReferenceDigests.length, 1)
  assert.ok(unit.reasonCodes.includes('IC_0_PROJECT_TOO_LARGE'))
  assert.ok(unit.reasonCodes.includes('IC_4_MISSING_MEDIA'))
  assert.ok(unit.reasonCodes.includes('IC_4_MEMBER_TOO_LARGE'))
  assert.equal(report.retainedOriginals[0]?.digest, report.files[0]?.digest)
  assert.match(failedDigest, /^[0-9a-f]{64}$/u)
  assert.equal(
    await asset.findReusableImportVersion(
      failedDigest,
      'image/jpeg',
      scope.workspaceId,
      scope.ownerNamespace,
    ),
    null,
  )
  assert.equal(platform.holdCount(), 47)
  const retry = await runOriginalMigration('apply', request, deps, options)
  assert.equal(retry.thisRun.targetsCreated, 1)
  assert.equal(retry.thisRun.targetsReused, 3)
  assert.equal(retry.units[0]?.metrics.retained_projects, 2)
  const result = await runOriginalMigration('rollback', request, deps, options)
  assert.equal(result.rollback?.removed, 4)
  assert.deepEqual(
    (await readdir(request.paths.objectStoreDir)).filter((n) => n.startsWith('ic-large-')),
    [],
  )
  assert.equal(platform.holdCount(), 0)
}

test('MIG-001 大包按画布导入、共享媒体、隔离回读、重跑和回滚', { timeout: 185000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'ic-large-'))
  const db = await startTestPostgres()
  try {
    const space = await provisionTestSpace({
      adminUrl: db.adminUrl,
      database: syntheticDatabaseName(),
      passwords: createRolePasswords(),
      batch: syntheticBatch('iclarge'),
    })
    const h = await setup(root, space.runtimeEnv)
    try {
      await writeFile(h.source, sample())
      await verifyLarge(h)
      const scope = { ...h.scope, ownerNamespace: 'ns-partial' }
      await writeFile(h.source, sample(true))
      await verifyPartial({
        ...h,
        scope,
        request: { ...h.request, scope: { ...h.request.scope, ownerNamespace: scope.ownerNamespace } },
      })
    } finally {
      await h.close()
    }
  } finally {
    await db.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test('MIG-001 大包拒绝编目后同内容换件、符号链接与根目录替换', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ic-large-identity-'))
  const paths = {
    ledgerFile: join(root, 'ledger.sqlite'),
    artifactsDir: join(root, 'artifacts'),
    objectStoreDir: join(root, 'objects'),
  }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  try {
    const dir = join(root, 'input')
    await mkdir(dir)
    const source = join(dir, 'large.zip')
    await writeFile(source, sample(), { mode: 0o600 })
    const { units, files } = await catalogSources([source])
    const apply = () =>
      runIcLargeAdapter({
        unit: units[0]!,
        sourceFiles: files,
        batchId: 'identity',
        scope: { workspaceId: 'ws-large', ownerNamespace: 'ns-large', userId: 'user-large' },
        paths,
        projectMappings: [],
        deps: { platform },
        artifacts: new ArtifactStore(paths.artifactsDir),
        now: new Date(now),
      })
    const original = join(dir, 'original.zip')
    await rename(source, original)
    await copyFile(original, source)
    await assert.rejects(apply(), { message: 'SOURCE_FILE_CHANGED' })
    await rm(source)
    await symlink(original, source)
    await assert.rejects(apply(), { message: 'SOURCE_FILE_SYMLINK' })
    await rename(dir, join(root, 'previous'))
    await mkdir(dir)
    await assert.rejects(apply(), { message: 'SOURCE_ROOT_CHANGED' })
    assert.equal(platform.versionCount(), 0)
    assert.equal(platform.holdCount(), 0)
  } finally {
    platform.close()
    await rm(root, { recursive: true, force: true })
  }
})

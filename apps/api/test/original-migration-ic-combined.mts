import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dualSource } from './support/original-migration-ic-dual.mts'
import { test, type TestContext } from 'node:test'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import { buildZip } from './support/imports-zip-builder.mts'
import { requestOf } from './support/original-migration-unit-fixtures.mts'
import type { IcSourcePolicy } from '../src/original-migration/ic-source-identity.ts'
const load = (name: string) => import(new URL('../dist/' + name + '.js', import.meta.url).href)
const { connectCanvasStore } = (await load('canvas-store')) as typeof import('../src/canvas-store.ts')
const { connectPersonalAssetStore } = (await load(
  'personal-assets/store',
)) as typeof import('../src/personal-assets/store.ts')
const { runOriginalMigration, LocalObjectStorePlatform } = (await load(
  'original-migration/index',
)) as typeof import('../src/original-migration/index.ts')
const { icOwnerDigest } = (await load(
  'original-migration/ic-binding-file',
)) as typeof import('../src/original-migration/ic-binding-file.ts')
const { createIcSourceAdapters } = (await load(
  'original-migration/ic-source-adapters',
)) as typeof import('../src/original-migration/ic-source-adapters.ts')

async function setup(t: TestContext, wal = false) {
  const root = await mkdtemp(join(tmpdir(), 'ic-combined-'))
  const source = join(root, 'source.db')
  dualSource(source, wal)
  const request = requestOf(source, join(root, 'cache'))
  const platform = new LocalObjectStorePlatform(request.paths.objectStoreDir)
  t.after(() => platform.close())
  const { scope } = request
  const sourceDigest = createHash('sha256')
    .update(await readFile(source))
    .digest('hex')
  t.after(async () => {
    try {
      assert.equal(
        createHash('sha256')
          .update(await readFile(source))
          .digest('hex'),
        sourceDigest,
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
  const access: IcSourcePolicy['access'] = {
    async membershipFor(workspaceId, userId) {
      return { workspaceId, userId, id: 'id', grants: { ic: 'member' } }
    },
    async entitlementFor(workspaceId) {
      return { workspaceId, id: 'ic', ownerNamespace: scope.ownerNamespace, workbench: 'ic' }
    },
  }
  const policy = {
    bindings: [{ ...scope, sourceDigest, ownerDigest: icOwnerDigest(sourceDigest, 'chosen') }],
    access,
  }
  const pg = await startTestPostgres()
  const connections: { disconnect(): Promise<void> }[] = []
  t.after(async () => {
    try {
      await Promise.all(connections.map((c) => c.disconnect()))
    } finally {
      await pg.stop()
    }
  })
  const { runtimeEnv } = await provisionTestSpace({
    adminUrl: pg.adminUrl,
    database: syntheticDatabaseName(),
    passwords: createRolePasswords(),
    batch: syntheticBatch('iccombined'),
  })
  const canvas = await connectCanvasStore(runtimeEnv.OPTISENSUS_CANVAS_DATABASE_URL!)
  connections.push(canvas)
  const personalAssets = await connectPersonalAssetStore(runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  connections.push(personalAssets)
  return { root, request, policy, deps: { canvas, personalAssets, platform } }
}

test('MIG-003 同一 SQLite 的画布和个人资产只导入指定账号，保留同源缺件', async (t) => {
  const { request, policy, deps } = await setup(t)
  const adapters = createIcSourceAdapters(deps.personalAssets, policy)
  const result = await runOriginalMigration('apply', request, deps, { adapters })
  assert.equal(result.thisRun.targetsCreated, 2)
  assert.equal(result.files.length, 1)
  assert.equal(result.thisRun.rawPreserved, 1)
  const u = result.units[0]!
  assert.equal(u.metrics.ic_source_owners, 2)
  assert.equal(u.metrics.ic_owner_mapped, 1)
  assert.equal(u.metrics.ic_rows_retained, 2)
  assert.equal(u.metrics.ic_owner_not_selected, 2)
  assert.equal(u.metrics.asset_entries, 2)
  assert.equal(u.metrics.personal_items, 2)
  assert.equal(u.metrics.personal_created, 1)
  assert.equal(u.metrics.personal_missing, 1)
  assert.equal(u.missingReferenceDigests.length, 1)
  assert.equal(result.summary.missingReferences, 1)
  assert.equal(u.targets.length, 3)
  assert.equal(result.thisRun.targetsCandidate, 1)
  assert.deepEqual(result.files[0]!.reasonCodes, u.reasonCodes)
  assert.equal(new Set(u.reasonCodes).size, u.reasonCodes.length)
  assert.ok(u.reasonCodes.includes('PERSONAL_ITEM_2_MISSING'))
  assert.ok(u.reasonCodes.includes('CANVAS_CANDIDATES_PRESERVED'))
  assert.ok(u.reasonCodes.includes('IC_OWNER_NOT_SELECTED'))
  assert.doesNotMatch(JSON.stringify(result), /private-|chosen|absent/u)
  const scope = { ...request.scope, workbench: 'ic' as const }
  const canvasScope = {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
  const projectId = result.mappings.find((m) => m.targetKind === 'canvas_project')!.targetId
  const project = await deps.canvas.open({ scope: canvasScope, projectId })
  assert.equal(project.document.nodes[0]!.metadata.content, 'chosen')
  const snapshot = await deps.personalAssets.snapshot(scope)
  assert.deepEqual(
    snapshot.entries.map((e) => e.content),
    ['private-chosen'],
  )
  assert.equal((await deps.personalAssets.snapshot({ ...scope, userId: 'someone' })).entries.length, 0)
  const replay = await runOriginalMigration('apply', request, deps, { adapters })
  assert.equal(replay.thisRun.targetsCreated, 0)
  assert.equal(replay.thisRun.targetsReused, 2)
  assert.deepEqual(await deps.personalAssets.snapshot(scope), snapshot)
  assert.deepEqual(await deps.canvas.open({ scope: canvasScope, projectId }), project)
  assert.equal(deps.platform.holdCount(), 0)
})

test('未绑定或撤权保留整份来源，无候选、写入或持有', async (t) => {
  const { request, policy, deps } = await setup(t)
  const denied = {
    ...policy.access,
    async membershipFor() {
      return null
    },
  }
  for (const [p, reason] of [
    [{ ...policy, bindings: [] }, 'IC_OWNER_MAPPING_REQUIRED'],
    [{ ...policy, access: denied }, 'IC_OWNER_UNAUTHORIZED'],
  ] as const) {
    const adapters = createIcSourceAdapters(deps.personalAssets, p)
    const result = await runOriginalMigration('apply', request, deps, { adapters })
    assert.equal(result.thisRun.rawPreserved, 1)
    assert.equal(result.thisRun.targetsCreated, 0)
    assert.equal(result.mappings.length, 0)
    assert.equal(result.units[0]!.targets.length, 0)
    assert.ok(result.files[0]!.reasonCodes.includes(reason))
    assert.equal(result.files[0]!.artifactKind, 'raw')
    assert.equal(deps.platform.holdCount(), 0)
    assert.equal(
      (await deps.personalAssets.snapshot({ ...request.scope, workbench: 'ic' })).entries.length,
      0,
    )
  }
  const ok = await runOriginalMigration('apply', request, deps, {
    adapters: createIcSourceAdapters(deps.personalAssets, policy),
  })
  assert.equal(ok.thisRun.targetsCreated, 2)
})

function videoArchive() {
  const path = 'files/media.mp4'
  const manifest = {
    app: 'infinite-canvas',
    version: 1,
    assets: [{ kind: 'video', title: 'synthetic', data: { storageKey: 'clip' } }],
    files: [{ storageKey: 'clip', path, mimeType: 'video/mp4', bytes: 4096 }],
  }
  return buildZip([
    { name: 'assets.json', data: JSON.stringify(manifest) },
    { name: path, data: Buffer.alloc(4096, 7), method: 0 },
  ])
}

test('个人写入失败仍保留画布、独立 ZIP 和媒体持有；重入只补缺项', async (t) => {
  const { root, request, policy, deps } = await setup(t)
  const zip = join(root, 'personal.zip')
  await writeFile(zip, videoArchive())
  const both = { ...request, sources: [...request.sources, zip] }
  const { personalAssets, platform } = deps
  const adapters = createIcSourceAdapters(
    {
      entry: personalAssets.entry.bind(personalAssets),
      async createEntries(input) {
        if (input.entries[0]?.kind === 'text') throw new Error('private-write-error')
        return personalAssets.createEntries(input)
      },
    },
    policy,
  )
  const partial = await runOriginalMigration('apply', both, deps, { adapters })
  assert.equal(partial.thisRun.rejected, 1)
  assert.equal(partial.thisRun.mapped, 1)
  assert.equal(partial.thisRun.targetsCreated, 2)
  assert.equal(partial.files.length, 2)
  const db = partial.units.find((u) => u.kind === 'ic-sqlite')!
  assert.equal(db.status, 'rejected')
  assert.ok(db.targets.some((t) => t.kind === 'canvas_project' && t.status === 'created'))
  assert.ok(db.reasonCodes.includes('PERSONAL_ITEM_1_WRITE_FAILED'))
  const check = await runOriginalMigration('verify', both, deps)
  assert.ok(check.checks.some((c) => c.status === 'failed' && c.id === 'failed_items'))
  assert.equal(platform.holdCount(), 1)
  assert.equal(platform.versionCount(), 1)
  const options = { adapters: createIcSourceAdapters(personalAssets, policy) }
  const recovered = await runOriginalMigration('apply', both, deps, options)
  assert.equal(recovered.thisRun.rejected, 0)
  assert.equal(
    (await runOriginalMigration('verify', both, deps)).checks.find((c) => c.id === 'failed_items')?.status,
    'passed',
  )
  assert.equal(recovered.thisRun.targetsCreated, 1)
  assert.equal(recovered.thisRun.targetsReused, 2)
  const again = await runOriginalMigration('apply', both, deps, options)
  assert.equal(again.thisRun.targetsCreated, 0)
  assert.equal(again.thisRun.targetsReused, 3)
  assert.equal(platform.holdCount(), 1)
  assert.equal(platform.versionCount(), 1)
  assert.equal((await personalAssets.snapshot({ ...request.scope, workbench: 'ic' })).entries.length, 2)
})

test('画布故障保留个人回执，重试只创建画布', async (t) => {
  const { request, policy, deps } = await setup(t)
  const adapters = createIcSourceAdapters(deps.personalAssets, policy)
  const canvas = {
    ...deps.canvas,
    async importArchive(): Promise<never> {
      throw new Error('private-failure')
    },
  }
  const partial = await runOriginalMigration('apply', request, { ...deps, canvas }, { adapters })
  assert.equal(partial.thisRun.rejected, 1)
  assert.equal(partial.thisRun.targetsCreated, 1)
  assert.equal(partial.mappings[0]!.targetKind, 'personal_asset')
  assert.ok(partial.files[0]!.reasonCodes.includes('ORIGINAL_RETAINED'))
  assert.doesNotMatch(JSON.stringify(partial), /private-/u)
  const scope = { ...request.scope, workbench: 'ic' as const }
  const before = await deps.personalAssets.snapshot(scope)
  assert.equal(before.entries[0]!.content, 'private-chosen')
  const retry = await runOriginalMigration('apply', request, deps, { adapters })
  assert.equal(retry.thisRun.targetsCreated, 1)
  assert.equal(retry.thisRun.targetsReused, 1)
  assert.equal(retry.thisRun.rejected, 0)
  assert.deepEqual(await deps.personalAssets.snapshot(scope), before)
})

test('IC 以 WAL 保存并已关闭的单文件快照能同时迁移授权账号的画布与个人资料', async (t) => {
  const { request, policy, deps } = await setup(t, true)
  const original = await readFile(request.sources[0]!)
  assert.deepEqual([...original.subarray(18, 20)], [2, 2])
  const adapters = createIcSourceAdapters(deps.personalAssets, policy)
  const applied = await runOriginalMigration('apply', request, deps, { adapters })
  const unit = applied.units[0]!
  assert.ok(!unit.reasonCodes.includes('IC_OWNER_UNVERIFIED'))
  assert.equal(unit.metrics.personal_items, 2)
  assert.equal(unit.metrics.personal_created, 1)
  assert.equal(unit.metrics.personal_missing, 1)
  assert.equal(applied.thisRun.targetsCreated, 2)
  const verified = await runOriginalMigration('verify', request, deps)
  assert.equal(verified.checks.find((c) => c.id === 'target_personal_assets')?.actual, 1)
  assert.deepEqual(
    (await deps.personalAssets.snapshot({ ...request.scope, workbench: 'ic' })).entries.map((e) => e.content),
    ['private-chosen'],
  )
  assert.deepEqual(await readFile(request.sources[0]!), original)
})

test('IC 仅选择数据库文件时仍拒绝旁存的未归并日志，保留原件且不写半份快照', async (t) => {
  const { request, policy, deps } = await setup(t, true)
  const journal = request.sources[0]! + '-wal'
  await writeFile(journal, 'pending')
  const adapters = createIcSourceAdapters(deps.personalAssets, policy)
  const stopped = await runOriginalMigration('apply', request, deps, { adapters })
  assert.equal(stopped.thisRun.targetsCreated, 0)
  assert.equal(stopped.thisRun.rejected, 1)
  assert.ok(stopped.units[0]!.reasonCodes.includes('IC_CHECKPOINT_REQUIRED'))
  assert.ok((await runOriginalMigration('verify', request, deps)).failures.length > 0)
  assert.equal(await readFile(journal, 'utf8'), 'pending')
  await rm(journal)
  const retry = await runOriginalMigration('apply', request, deps, { adapters })
  assert.equal(retry.thisRun.targetsCreated, 2)
  assert.equal(retry.failures.length, 0)
})

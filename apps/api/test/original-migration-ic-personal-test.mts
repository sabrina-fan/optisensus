import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { MigrationReport } from '../src/original-migration/index.ts'
import { test, type TestContext } from 'node:test'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { buildZip } from './support/imports-zip-builder.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
const { connectPersonalAssetStore } = (await import(
  new URL('../dist/personal-assets/store.js', import.meta.url).href
)) as typeof import('../src/personal-assets/store.ts')
const { LocalObjectStorePlatform, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')

const { createIcPersonalAdapter } = (await import(
  new URL('../dist/original-migration/ic-personal-adapter.js', import.meta.url).href
)) as typeof import('../src/original-migration/ic-personal-adapter.ts')
const scope = { workspaceId: 'ws-test', ownerNamespace: 'ns-test', userId: 'owner', workbench: 'ic' as const }
const texts = (n: number, group: number) =>
  Array.from({ length: n }, (_, i) => ({
    kind: 'text',
    title: '合成',
    data: { content: 'private-synthetic-' + group + '-' + i },
  }))
const video = (storageKey: string) => ({ kind: 'video', title: '合成视频', data: { storageKey } })
function fixtureZip(group: number, count: number, sizes: number[]) {
  const files = sizes.map((bytes, i) => ({
    storageKey: bytes === 136132 ? 'clip' : 'clip-' + i,
    path: 'files/item' + i + '.mp4',
    mimeType: 'video/mp4',
    bytes,
  }))
  const assets = [...texts(count, group), ...files.map((file) => video(file.storageKey))]
  return buildZip([
    { name: 'assets.json', data: JSON.stringify({ app: 'infinite-canvas', version: 1, assets, files }) },
    ...files.map((f) => ({ name: f.path, method: 0 as const, data: Buffer.alloc(f.bytes, 7) })),
  ])
}
async function samples(dir: string) {
  await mkdir(dir)
  const small = 136132
  const sizes = [[], [small], ...[2, 3, 4, 5].map(() => [small, 1007427]), [], [small, small], [small]]
  for (const [i, files] of sizes.entries()) {
    const n = i === 0 ? 1 : i === 6 || i === 8 ? 3 : 6
    await writeFile(join(dir, i + '.zip'), fixtureZip(i, n, files))
  }
  const db = new DatabaseSync(join(dir, 'source.db'))
  try {
    db.exec(
      'CREATE TABLE [canvas_projects](id);CREATE TABLE [creative_workflows](id);CREATE TABLE [user_configs](user_id TEXT,asset_data TEXT)',
    )
    const put = db.prepare('INSERT INTO [user_configs] VALUES(?,?)')
    put.run('another', JSON.stringify({ assets: texts(2, 99) }))
    put.run('owner', JSON.stringify({ assets: [...texts(6, 9), video('missing1'), video('missing2')] }))
  } finally {
    db.close()
  }
}

function checkCounts(first: MigrationReport) {
  assert.equal(first.units.length, 10)
  assert.ok(first.files.every((file) => file.artifactKind === 'raw'))
  const totals: Record<string, number> = {}
  for (const unit of first.units) {
    const m = unit.metrics
    const dispositions = ['created', 'reused', 'duplicate', 'missing', 'oversize', 'invalid', 'failed']
    assert.equal(
      dispositions.reduce((n, k) => n + (m['personal_' + k] ?? 0), 0),
      m.personal_items,
    )
    for (const [key, n] of Object.entries(m)) totals[key] = (totals[key] ?? 0) + n
  }
  assert.deepEqual(totals, {
    personal_items: 63,
    personal_split: 5,
    personal_unmatched_files: 0,
    personal_created: 50,
    personal_reused: 6,
    personal_duplicate: 1,
    personal_missing: 2,
    personal_oversize: 4,
    personal_invalid: 0,
    personal_failed: 0,
  })
  assert.equal(first.units.filter((u) => u.metrics.personal_oversize === 1).length, 4)
  assert.equal(
    first.units.flatMap((u) => u.missingReferenceDigests).filter((v) => /^ref_[a-f0-9]{24}$/u.test(v)).length,
    2,
  )
  assert.ok(
    first.mappings.some(
      (m) => m.reasonCodes.includes('PERSONAL_ITEM_8_DUPLICATE') && m.reasonCodes.includes('PERSONAL_ITEM_7'),
    ),
  )
  assert.ok(
    first.mappings.every((m) =>
      first.files.some((f) => f.sourceKey === m.sourceKey && f.digest === m.sourceDigest),
    ),
  )
}

async function environment(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'personal-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const pg = await startTestPostgres()
  t.after(() => pg.stop())
  const space = await provisionTestSpace({
    adminUrl: pg.adminUrl,
    database: syntheticDatabaseName(),
    passwords: createRolePasswords(),
    batch: syntheticBatch('personaltest'),
  })
  const store = await connectPersonalAssetStore(space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  t.after(() => store.disconnect())
  const paths = {
    ledgerFile: join(root, 'ledger.sqlite'),
    artifactsDir: join(root, 'archive'),
    objectStoreDir: join(root, 'objects'),
  }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(() => platform.close())
  return { root, store, platform, paths }
}
function injected(adapter: ReturnType<typeof createIcPersonalAdapter>) {
  return { adapters: { 'ic-sqlite': adapter, 'ic-personal-zip': adapter } }
}

test('MIG-003 九包与 SQLite 逐项守恒、回读、重跑及用户隔离', { timeout: 180000 }, async (t) => {
  const { root, store, platform, paths } = await environment(t)
  const source = join(root, 'source')
  await samples(source)
  const request = { scope, paths, sources: [source] }
  const adapter = createIcPersonalAdapter(store)
  const options = injected(adapter)
  const deps = { platform, personalAssets: store }
  const apply = () => runOriginalMigration('apply', request, deps, options)
  const first = await apply()
  const snapshot = await store.snapshot(scope)
  assert.equal(snapshot.entries.length, 50)
  assert.equal(first.thisRun.targetsCreated, 50)
  assert.equal(first.thisRun.targetsCandidate, 0)
  assert.equal(first.summary.missingReferences, 2)
  checkCounts(first)
  const verified = await runOriginalMigration('verify', request, deps, options)
  assert.equal(verified.thisRun.targetsCreated, 0)
  assert.ok(verified.checks.every((check) => check.status !== 'failed'))
  assert.equal(verified.checks.find((check) => check.id === 'target_personal_assets')?.actual, 50)
  assert.equal(platform.holdCount(), 1)
  assert.equal(platform.versionCount(), 1)
  const file = snapshot.entries.find((e) => e.kind === 'video')?.file
  assert.equal(file?.sha256, createHash('sha256').update(Buffer.alloc(136132, 7)).digest('hex'))
  assert.equal(snapshot.entries.filter((e) => e.kind === 'text').length, 49)
  assert.ok(snapshot.entries.some((e) => e.content === 'private-synthetic-9-5'))
  assert.ok(!snapshot.entries.some((e) => e.content?.startsWith('private-synthetic-99')))
  assert.equal((await store.snapshot({ ...scope, userId: 'another' })).entries.length, 0)
  assert.doesNotMatch(JSON.stringify(first), /private-synthetic|missing1|missing2/)
  const again = await apply()
  assert.equal(again.thisRun.targetsCreated, 0)
  assert.equal(again.thisRun.targetsReused, 50)
  assert.deepEqual(await store.snapshot(scope), snapshot)
  t.diagnostic(
    JSON.stringify({
      first: first.thisRun,
      repeat: again.thisRun,
      holds: platform.holdCount(),
      versions: platform.versionCount(),
      missing: first.summary.missingReferences,
      entries: snapshot.entries.length,
    }),
  )
  assert.equal(platform.holdCount(), 1)
})

test('可拆大包逐件写入，失败释放本次持有，重试与跨用户互不复用', { timeout: 180000 }, async (t) => {
  const { root, store, platform, paths } = await environment(t)
  const source = join(root, 'many.zip')
  await writeFile(source, fixtureZip(10, 0, [300000, 300001]))
  let fail = true
  const adapter = createIcPersonalAdapter({
    entry: (s, id) => store.entry(s, id),
    async createEntries(input) {
      if (fail) {
        fail = false
        throw new Error('synthetic write failure')
      }
      return store.createEntries(input)
    },
  })
  const apply = (userId: string) =>
    runOriginalMigration(
      'apply',
      { scope: { ...scope, userId }, paths, sources: [source], batchId: 'mig_' + userId },
      { platform },
      injected(adapter),
    )
  const partial = await apply('owner')
  assert.equal(partial.units[0]?.metrics.personal_failed, 1)
  assert.equal(partial.thisRun.targetsCreated, 1)
  assert.equal(platform.holdCount(), 1)
  const retry = await apply('owner')
  assert.equal(retry.thisRun.targetsCreated, 1)
  assert.equal(retry.thisRun.targetsReused, 1)
  assert.equal(platform.holdCount(), 2)
  const current = await store.snapshot(scope)
  assert.deepEqual(
    current.entries.map((e) => e.file?.byteSize ?? 0).sort((a, b) => a - b),
    [300000, 300001],
  )
  const other = await apply('second')
  assert.equal(other.thisRun.targetsCreated, 2)
  assert.equal(platform.holdCount(), 4)
  for (const e of current.entries) assert.equal(await store.entry({ ...scope, userId: 'second' }, e.id), null)
  assert.deepEqual(await store.snapshot(scope), current)
  const entryId = current.entries[0]!.id
  const changed = await store.updateEntry({
    scope,
    entryId,
    patch: { title: '用户手改' },
    now: new Date(),
    receiptId: 'prc_edited',
  })
  await apply('owner')
  assert.equal((await store.entry(scope, entryId))?.title, '用户手改')
  assert.deepEqual((await store.snapshot(scope)).receipt, changed?.receipt)
})

test('单件边界、缺件、同键异内容和伪造摘要不会形成空引用', async () => {
  const { personalZip } = (await import(
    new URL('../dist/original-migration/ic-personal-source.js', import.meta.url).href
  )) as typeof import('../src/original-migration/ic-personal-source.ts')
  const files = [
    { storageKey: 'collision', path: 'files/a.mp4', mimeType: 'video/mp4', bytes: 10 },
    { storageKey: 'collision', path: 'files/b.mp4', mimeType: 'video/mp4', bytes: 10 },
    { storageKey: 'gone', path: 'files/c.mp4', mimeType: 'video/mp4', bytes: 10 },
    { storageKey: 'tampered', path: 'files/d.mp4', mimeType: 'video/mp4', bytes: 10, sha256: '0'.repeat(64) },
  ]
  const assets = ['collision', 'gone', 'tampered'].map(video)
  const zip = buildZip([
    { name: 'assets.json', data: JSON.stringify({ app: 'infinite-canvas', version: 1, files, assets }) },
    ...files
      .filter((f) => f.storageKey !== 'gone')
      .map((f, i) => ({ name: f.path, data: Buffer.alloc(f.bytes, i) })),
  ])
  const outcomes = personalZip(zip).items
  assert.deepEqual(
    outcomes.map((i) => ('reason' in i ? i.reason : 'unexpected')),
    ['CONFLICT', 'MISSING', 'INVALID'],
  )
  const limits = personalZip(fixtureZip(11, 0, [524288, 524289]))
  assert.ok(limits.items[0] && 'entry' in limits.items[0])
  assert.ok(limits.items[1] && 'reason' in limits.items[1] && limits.items[1].reason === 'OVERSIZE')
  assert.throws(() =>
    personalZip(
      buildZip([{ name: 'assets.json', data: JSON.stringify({ app: 'other', version: 1, assets, files }) }]),
    ),
  )
  assert.throws(() => personalZip(buildZip([{ name: '../assets.json', data: '{}' }])))
})

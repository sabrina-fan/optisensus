import type { IcSourcePolicy } from '../src/original-migration/ic-source-identity.ts'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const { ArtifactStore, LocalObjectStorePlatform, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')
const scope = { workspaceId: 'synthetic-workspace', ownerNamespace: 'synthetic-ic', userId: 'destination' }
const owners = ['source-alpha', 'source-beta']
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
async function fixture(t: TestContext, alter?: (db: DatabaseSync) => void) {
  const root = await mkdtemp(join(tmpdir(), 'ic-owners-'))
  const source = join(root, 'ic.db')
  const db = new DatabaseSync(source)
  try {
    db.exec(`
 CREATE TABLE [users](id TEXT);
 CREATE TABLE [canvas_projects](id TEXT,user_id TEXT COLLATE NOCASE,project_data TEXT,created_at TEXT,updated_at TEXT,deleted_at TEXT);
 CREATE TABLE [creative_workflows](id TEXT,owner_user_id TEXT,name TEXT,category TEXT,description TEXT,data TEXT,created_at TEXT,updated_at TEXT);
 CREATE TABLE [prompts](id TEXT,user_id TEXT,title TEXT,cover_url TEXT,prompt TEXT,tags TEXT,category TEXT,created_at TEXT,updated_at TEXT);
 CREATE TABLE [user_configs](user_id TEXT,asset_data TEXT);
 `)
    for (const [i, owner] of owners.entries()) {
      db.prepare('INSERT INTO [users] VALUES (?)').run(owner)
      const nodes = Array.from({ length: i + 1 }, (_, j) => ({
        id: 'node-' + j,
        type: 'text',
        title: 'node',
        position: { x: j * 300, y: 0 },
        width: 280,
        height: 160,
        metadata: { content: 'synthetic' },
      }))
      db.prepare("INSERT INTO [canvas_projects] VALUES ('same',?,?,NULL,NULL,NULL)").run(
        owner,
        JSON.stringify({ nodes }),
      )
      db.prepare("INSERT INTO [creative_workflows] VALUES ('same',?,'wf',NULL,NULL,?,NULL,NULL)").run(
        owner,
        JSON.stringify({ i }),
      )
      db.prepare("INSERT INTO [prompts] VALUES ('same',?,'title',NULL,?,NULL,'category',NULL,NULL)").run(
        owner,
        'private-' + i,
      )
      const assets = Array.from({ length: i + 1 }, (_, j) => ({
        kind: 'text',
        title: 'text',
        data: { content: 'private-' + i + j },
      }))
      db.prepare('INSERT INTO [user_configs] VALUES(?,?)').run(owner, JSON.stringify({ assets }))
    }
    alter?.(db)
  } finally {
    db.close()
  }
  const sourceDigest = hash(await readFile(source))
  t.after(async () => assert.equal(hash(await readFile(source)), sourceDigest))
  t.after(() => rm(root, { recursive: true, force: true }))
  const paths = {
    artifactsDir: join(root, 'artifacts'),
    ledgerFile: join(root, 'ledger'),
    objectStoreDir: join(root, 'objects'),
  }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(() => platform.close())
  return { request: { scope, paths, sources: [source] }, platform, sourceDigest }
}
test('未指定来源账号时，多人 SQLite 不产生任何候选或业务写入', async (t) => {
  const { request, platform } = await fixture(t)
  const result = await runOriginalMigration('apply', request, { platform })
  assert.equal(result.thisRun.targetsCandidate, 0)
  assert.equal(result.thisRun.targetsCreated, 0)
  assert.ok(result.units[0]?.reasonCodes.includes('IC_OWNER_MAPPING_REQUIRED'))
})
const load = (name: string) => import(new URL('../dist/' + name + '.js', import.meta.url).href)
const { createIcSqliteAdapter } = (await load(
  'original-migration/ic-adapter',
)) as typeof import('../src/original-migration/ic-adapter.ts')
const { createIcPersonalAdapter } = (await load(
  'original-migration/ic-personal-adapter',
)) as typeof import('../src/original-migration/ic-personal-adapter.ts')
const { icOwnerDigest } = (await load(
  'original-migration/ic-binding-file',
)) as typeof import('../src/original-migration/ic-binding-file.ts')
function binding(sourceDigest: string, owner = owners[1]!, target = scope) {
  return { ...target, sourceDigest, ownerDigest: icOwnerDigest(sourceDigest, owner) }
}
const access: IcSourcePolicy['access'] = {
  async membershipFor(workspaceId, userId) {
    return { workspaceId, userId, id: 'id', grants: { ic: 'member' } }
  },
  async entitlementFor(workspaceId) {
    return { workspaceId, id: 'ic', ownerNamespace: scope.ownerNamespace, workbench: 'ic' }
  },
}
test('未授权、未知、重复绑定和错归属分别保留，报告不含账号及正文', async (t) => {
  const { request, platform, sourceDigest } = await fixture(t)
  const b = binding(sourceDigest)
  async function retained(policy: IcSourcePolicy, reason: string) {
    const result = await runOriginalMigration(
      'apply',
      request,
      { platform },
      { adapters: { 'ic-sqlite': createIcSqliteAdapter(policy) } },
    )
    assert.equal(result.thisRun.targetsCandidate, 0)
    assert.equal(result.thisRun.targetsCreated, 0)
    assert.ok(result.units[0]?.reasonCodes.includes(reason), reason)
    assert.doesNotMatch(JSON.stringify(result), /source-alpha|source-beta|destination|private-/)
  }
  await retained(
    {
      access: {
        ...access,
        async membershipFor(workspaceId, userId) {
          return { workspaceId, userId, id: 'viewer', grants: { ic: 'viewer' } }
        },
      },
      bindings: [b],
    },
    'IC_OWNER_UNAUTHORIZED',
  )
  await retained(
    {
      access: {
        ...access,
        async entitlementFor() {
          return null
        },
      },
      bindings: [b],
    },
    'IC_OWNER_UNAUTHORIZED',
  )
  await retained({ access, bindings: [binding(sourceDigest, 'absent')] }, 'IC_OWNER_UNKNOWN')
  await retained({ access, bindings: [b, binding(sourceDigest, owners[0])] }, 'IC_OWNER_AMBIGUOUS')
  await retained({ access, bindings: [b, { ...b, userId: 'other' }] }, 'IC_OWNER_AMBIGUOUS')
  await retained({ access, bindings: [{ ...b, workspaceId: 'other' }] }, 'IC_OWNER_UNAUTHORIZED')
  await retained({ access, bindings: [{ ...b, ownerNamespace: 'other' }] }, 'IC_OWNER_UNAUTHORIZED')
  await retained({ access, bindings: [{ ...b, sourceDigest: 'different' }] }, 'IC_OWNER_MAPPING_REQUIRED')
  await retained(
    {
      access: {
        ...access,
        async membershipFor() {
          return null
        },
      },
      bindings: [b],
    },
    'IC_OWNER_UNAUTHORIZED',
  )
})
test('来源账号精确匹配，空归属、异户、无列及重复配置单列保留', async (t) => {
  const { request, platform, sourceDigest } = await fixture(t, (db) => {
    db.exec(`ALTER TABLE [prompts] DROP COLUMN user_id;
INSERT INTO [canvas_projects] SELECT id,upper(user_id),project_data,NULL,NULL,NULL FROM [canvas_projects];
INSERT INTO [user_configs] SELECT * FROM [user_configs];
INSERT INTO [creative_workflows] VALUES('n',NULL,'n',NULL,NULL,'{}',NULL,NULL);`)
  })
  const adapter = createIcSqliteAdapter({ access, bindings: [binding(sourceDigest)] })
  const result = await runOriginalMigration(
    'apply',
    request,
    { platform },
    { adapters: { 'ic-sqlite': adapter } },
  )
  const u = result.units[0]!
  assert.equal(u.metrics.nodes, 2)
  assert.equal(u.metrics.asset_entries, 0)
  assert.equal(u.metrics.ic_owner_unattributed, 2)
  assert.equal(u.metrics.ic_owner_unknown, 2)
  assert.equal(u.metrics.ic_owner_unresolved, 1)
  assert.equal(u.metrics.ic_owner_config_ambiguous, 2)
  assert.equal(u.metrics.ic_owner_not_selected, 4)
  assert.ok(u.reasonCodes.includes('IC_PASSWORD_RESET_PENDING'))
  assert.ok(u.reasonCodes.includes('IC_REBIND_PENDING'))
})
async function stores(t: TestContext) {
  const pg = await startTestPostgres()
  const { runtimeEnv: e } = await provisionTestSpace({
    adminUrl: pg.adminUrl,
    database: syntheticDatabaseName(),
    passwords: createRolePasswords(),
    batch: syntheticBatch('icowners'),
  }).catch(async (err) => {
    await pg.stop()
    throw err
  })
  const { connectCanvasStore } = (await load('canvas-store')) as typeof import('../src/canvas-store.ts')
  const { connectPromptStore } = (await load('prompt-store')) as typeof import('../src/prompt-store.ts')
  const { connectPersonalAssetStore } = (await load(
    'personal-assets/store',
  )) as typeof import('../src/personal-assets/store.ts')
  const connections: { disconnect(): Promise<void> }[] = []
  t.after(async () => {
    try {
      await Promise.all(connections.map((s) => s.disconnect()))
    } finally {
      await pg.stop()
    }
  })
  const canvas = await connectCanvasStore(e.OPTISENSUS_CANVAS_DATABASE_URL!)
  connections.push(canvas)
  const prompts = await connectPromptStore(e.OPTISENSUS_CANVAS_DATABASE_URL!)
  connections.push(prompts)
  const personalAssets = await connectPersonalAssetStore(e.OPTISENSUS_ASSETS_DATABASE_URL!)
  connections.push(personalAssets)
  return { canvas, prompts, personalAssets }
}
async function verifyRows(
  db: Awaited<ReturnType<typeof stores>>,
  result: Awaited<ReturnType<typeof runOriginalMigration>>,
  i: number,
) {
  const id = (kind: string) => result.mappings.find((m) => m.targetKind === kind)!.targetId
  const s = { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: 'ic' as const }
  const project = await db.canvas.open({ scope: s, projectId: id('canvas_project') })
  assert.equal(project?.document.nodes.length, i + 1)
  const prompt = await db.prompts.getPrompt({ scope: { ...s, canManage: false }, promptId: id('prompt') })
  assert.equal(prompt.promptText, 'private-' + i)
}
async function verifyHistory(
  result: Awaited<ReturnType<typeof runOriginalMigration>>,
  dir: string,
  targets: (typeof scope)[],
  i: number,
  sourceDigest: string,
) {
  const u = result.units[0]!
  const s = targets[i]!
  const { readIcWorkflowHistory } = (await load(
    'original-migration/ic-workflow-history',
  )) as typeof import('../src/original-migration/ic-workflow-history.ts')
  const artifacts = new ArtifactStore(dir)
  assert.equal(result.thisRun.targetsCreated, 2, JSON.stringify(u.metrics))
  const retained = u.targets.filter((t) => t.status === 'retained' && t.kind === 'ic_workflow_history')
  assert.equal(retained.length, 1)
  assert.equal(result.thisRun.targetsCreated + retained.length, 3)
  assert.equal(u.metrics.workflows_retained, 1)
  assert.equal(u.metrics.workflows_mapped, 0)
  const read = (owner: typeof scope) => readIcWorkflowHistory(artifacts, owner, result, retained[0]!.id)
  const entry = await read(s)
  assert.equal(entry.sourceDigest, sourceDigest)
  assert.deepEqual(entry.definition, { i })
  await assert.rejects(read(targets[1 - i]!), /SCOPE_INVALID/)
}
test('双户同源同项目号分别落库、回读、重入零新增，撤权后不写入', async (t) => {
  const { request, platform, sourceDigest } = await fixture(t)
  t.diagnostic('synthetic sha256 ' + sourceDigest)
  const db = await stores(t)
  const deps = { ...db, platform }
  const targets = [{ ...scope, userId: 'another' }, scope]
  const bindings = targets.map((s, i) => binding(sourceDigest, owners[i], s))
  const policy = { bindings, access }
  const ids = new Set<string>()
  for (const i of [1, 0]) {
    const s = targets[i]!
    const apply = () =>
      runOriginalMigration('apply', { ...request, scope: s }, deps, {
        adapters: { 'ic-sqlite': createIcSqliteAdapter(policy) },
      })
    const result = await apply()
    const u = result.units[0]!
    assert.equal(u.metrics.asset_entries, i + 1)
    assert.equal(u.metrics.ic_rows_retained, 4)
    await verifyHistory(result, request.paths.artifactsDir, targets, i, sourceDigest)
    assert.doesNotMatch(JSON.stringify(result), /source-alpha|source-beta|destination|private-/)
    for (const m of result.mappings) {
      assert.ok(!ids.has(m.targetId))
      ids.add(m.targetId)
    }
    await verifyRows(db, result, i)
    assert.equal((await apply()).thisRun.targetsCreated, 0)
    const personal = (p: IcSourcePolicy) =>
      runOriginalMigration('apply', { ...request, scope: s, batchId: 'personal-' + i }, deps, {
        adapters: { 'ic-sqlite': createIcPersonalAdapter(db.personalAssets, p) },
      })
    const snapshot = () => db.personalAssets.snapshot({ ...s, workbench: 'ic' })
    assert.equal((await snapshot()).entries.length, 0)
    assert.equal((await personal(policy)).thisRun.targetsCreated, i + 1)
    const before = await snapshot()
    assert.deepEqual(
      before.entries.map((e) => e.content).sort((a, b) => String(a).localeCompare(String(b))),
      Array.from({ length: i + 1 }, (_, j) => 'private-' + i + j),
    )
    assert.equal((await personal(policy)).thisRun.targetsCreated, 0)
    const revoked = await personal({
      bindings,
      access: {
        ...access,
        async membershipFor() {
          return null
        },
      },
    })
    assert.equal(revoked.thisRun.targetsCreated, 0)
    assert.ok(revoked.units[0]?.reasonCodes.includes('IC_OWNER_UNAUTHORIZED'))
    assert.deepEqual(await snapshot(), before)
  }
})
test('同一行多列归属冲突或内容明示异户时，整行保留', async (t) => {
  const { request, platform, sourceDigest } = await fixture(t, (db) =>
    db.exec(`
 ALTER TABLE [prompts] ADD COLUMN owner_id TEXT;
 UPDATE [prompts] SET owner_id='source-alpha';
 UPDATE [canvas_projects] SET project_data=json_set(project_data,'$.userId','source-alpha');
 UPDATE [creative_workflows] SET data=json_set(data,'$.owner_user_id','source-alpha');
 UPDATE [user_configs] SET asset_data=json_set(asset_data,'$.assets[0].ownerId','source-alpha');
`),
  )
  const adapter = createIcSqliteAdapter({ access, bindings: [binding(sourceDigest)] })
  const result = await runOriginalMigration(
    'apply',
    request,
    { platform },
    { adapters: { 'ic-sqlite': adapter } },
  )
  assert.equal(result.thisRun.targetsCandidate, 0)
  assert.equal(result.units[0]!.metrics.ic_owner_conflict, 4)
  assert.equal(result.units[0]!.metrics.ic_rows_retained, 8)
  assert.equal(result.units[0]!.metrics.asset_entries, 0)
})
test('单人按同号、无归属列按授权旧入口兼容', async (t) => {
  for (const anonymous of [false, true]) {
    const { request, platform } = await fixture(t, (db) => {
      db.exec(`DELETE FROM [users] WHERE id='source-alpha';
 DELETE FROM [canvas_projects] WHERE user_id='source-alpha';
 DELETE FROM [creative_workflows] WHERE owner_user_id='source-alpha';
 DELETE FROM [prompts] WHERE user_id='source-alpha';
 DELETE FROM [user_configs] WHERE user_id='source-alpha';`)
      if (anonymous)
        db.exec(`DROP TABLE [users]; ALTER TABLE [canvas_projects] DROP COLUMN user_id;
 ALTER TABLE [creative_workflows] DROP COLUMN owner_user_id; ALTER TABLE [prompts] DROP COLUMN user_id;
 ALTER TABLE [user_configs] DROP COLUMN user_id;`)
    })
    const result = await runOriginalMigration(
      'apply',
      { ...request, scope: { ...scope, userId: anonymous ? scope.userId : owners[1]! } },
      { platform },
    )
    assert.equal(result.thisRun.targetsCandidate, 1)
    assert.equal(result.units[0]!.metrics.asset_entries, 2)
  }
})
test('整数主键作为 SQLite 内部行号时仍严格分户', async (t) => {
  const { request, platform, sourceDigest } = await fixture(t, (db) =>
    db.exec(`
 ALTER TABLE [canvas_projects] RENAME TO [old];
 CREATE TABLE [canvas_projects](id INTEGER PRIMARY KEY,user_id TEXT,project_data TEXT,created_at TEXT,updated_at TEXT,deleted_at TEXT);
 INSERT INTO [canvas_projects] SELECT rowid,user_id,project_data,NULL,NULL,NULL FROM [old]; DROP TABLE [old];
`),
  )
  const adapter = createIcSqliteAdapter({ access, bindings: [binding(sourceDigest)] })
  const result = await runOriginalMigration(
    'apply',
    request,
    { platform },
    { adapters: { 'ic-sqlite': adapter } },
  )
  assert.equal(result.units[0]!.metrics.nodes, 2)
})

test('来源账号重复或由视图冒充时拒绝回退', async (t) => {
  for (const [sql, reason] of [
    ["INSERT INTO [users] VALUES ('source-alpha')", 'IC_OWNER_AMBIGUOUS'],
    [
      'DROP TABLE [users]; CREATE VIEW [users] AS SELECT user_id AS id FROM [canvas_projects]',
      'IC_OWNER_UNVERIFIED',
    ],
  ] as const) {
    const { request, platform, sourceDigest } = await fixture(t, (db) => db.exec(sql))
    const adapter = createIcSqliteAdapter({ access, bindings: [binding(sourceDigest)] })
    const result = await runOriginalMigration(
      'apply',
      request,
      { platform },
      { adapters: { 'ic-sqlite': adapter } },
    )
    assert.equal(result.thisRun.targetsCandidate, 0)
    assert.ok(result.units[0]?.reasonCodes.includes(reason))
  }
})

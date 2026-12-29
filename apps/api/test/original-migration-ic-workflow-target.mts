import { createHash } from 'node:crypto'
import { dualSource } from './support/original-migration-ic-dual.mts'
import { requestOf } from './support/original-migration-unit-fixtures.mts'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { startWorkflowHarness, workflowListOf, runListOf } from './support/workflows-http-harness.mts'
const load = (name: string) => import(new URL('../dist/' + name + '.js', import.meta.url).href)
const { connectAccessStore } = (await load('access-store')) as typeof import('../src/access-store.ts')
const { connectWorkflowStore } = (await load('workflow-store')) as typeof import('../src/workflow-store.ts')
const { ArtifactStore, LocalObjectStorePlatform, runOriginalMigration, createIcSourceAdapters } = (await load(
  'original-migration/index',
)) as typeof import('../src/original-migration/index.ts')
const { connectCanvasStore } = (await load('canvas-store')) as typeof import('../src/canvas-store.ts')
const { connectPersonalAssetStore } = (await load(
  'personal-assets/store',
)) as typeof import('../src/personal-assets/store.ts')
const { icOwnerDigest } = (await load(
  'original-migration/ic-binding-file',
)) as typeof import('../src/original-migration/ic-binding-file.ts')
const { connectPromptStore } = (await load('prompt-store')) as typeof import('../src/prompt-store.ts')
function seed(path: string) {
  dualSource(path)
  const db = new DatabaseSync(path)
  try {
    db.exec(`CREATE TABLE [prompts](id TEXT,user_id TEXT,title TEXT,cover_url TEXT,prompt TEXT,tags TEXT,category TEXT,created_at TEXT,updated_at TEXT);
 INSERT INTO [prompts] VALUES('p','chosen','title',NULL,'private-prompt',NULL,'tag',NULL,NULL);
 ALTER TABLE [creative_workflows] ADD COLUMN name TEXT;
 ALTER TABLE [creative_workflows] ADD COLUMN category TEXT;
 ALTER TABLE [creative_workflows] ADD COLUMN description TEXT;
 ALTER TABLE [creative_workflows] ADD COLUMN data TEXT;
 ALTER TABLE [creative_workflows] ADD COLUMN created_at TEXT;
 ALTER TABLE [creative_workflows] ADD COLUMN updated_at TEXT;
 INSERT INTO [creative_workflows] VALUES('other','other','foreign',NULL,NULL,'{}',NULL,NULL);`)
    for (const i of [1, 2, 3])
      db.prepare('INSERT INTO [creative_workflows] VALUES(?,?,?,NULL,NULL,?,NULL,NULL)').run(
        'old-' + i,
        'chosen',
        '归档-' + i,
        JSON.stringify({ ordinal: i, apiKey: 'synthetic-secret' }),
      )
  } finally {
    db.close()
  }
}
async function connectStores(t: TestContext, h: Awaited<ReturnType<typeof startWorkflowHarness>>) {
  const e = h.space.runtimeEnv
  const access = await connectAccessStore(
    e.OPTISENSUS_IDENTITY_DATABASE_URL!,
    e.OPTISENSUS_PROJECT_DATABASE_URL!,
  )
  t.after(() => access.disconnect())
  const workflows = await connectWorkflowStore(e.OPTISENSUS_WORKFLOWS_DATABASE_URL!)
  t.after(() => workflows.disconnect())
  const canvas = await connectCanvasStore(e.OPTISENSUS_CANVAS_DATABASE_URL!)
  t.after(() => canvas.disconnect())
  const personalAssets = await connectPersonalAssetStore(e.OPTISENSUS_ASSETS_DATABASE_URL!)
  t.after(() => personalAssets.disconnect())
  const prompts = await connectPromptStore(e.OPTISENSUS_CANVAS_DATABASE_URL!)
  t.after(() => prompts.disconnect())
  return { access, workflows, canvas, personalAssets, prompts }
}
async function fixture(t: TestContext) {
  const h = await startWorkflowHarness()
  t.after(() => h.close())
  const sc = await h.scenario('ic')
  const { group, project } = sc
  const stores = await connectStores(t, h)
  const { access, workflows, personalAssets, canvas, prompts } = stores
  const root = await mkdtemp(join(tmpdir(), 'mig-ic-workflows-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  const source = join(root, 'ic.db')
  seed(source)
  const paths = requestOf(source, join(root, 'cache')).paths
  const sourceDigest = createHash('sha256')
    .update(await readFile(source))
    .digest('hex')
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(() => platform.close())
  const deps = { ...stores, platform }
  const scope = {
    workspaceId: group.workspaceId,
    ownerNamespace: group.namespace,
    userId: group.account.userId,
  }
  const request = { sources: [source], scope, paths }
  const plan = await runOriginalMigration('plan', request, deps)
  const unit = plan.units.find((u) => u.kind === 'ic-sqlite')!
  const mapping = {
    workbench: 'ic' as const,
    sourceKind: unit.kind,
    sourceProjectId: unit.id,
    projectId: project.id,
  }

  function adapters(userId: string) {
    const bindings = [{ ...scope, userId, sourceDigest, ownerDigest: icOwnerDigest(sourceDigest, 'chosen') }]
    return createIcSourceAdapters(personalAssets, { access, bindings })
  }
  function applyFor(userId: string, ...projectMappings: (typeof mapping)[]) {
    return runOriginalMigration('apply', { ...request, scope: { ...scope, userId }, projectMappings }, deps, {
      adapters: adapters(userId),
    })
  }
  const apply = (...mappings: (typeof mapping)[]) => applyFor(scope.userId, ...mappings)
  const low = () =>
    runOriginalMigration(
      'apply',
      { ...request, batchId: 'low-level' },
      { platform, workflows },
      { adapters: adapters(scope.userId) },
    )
  return { h, sc, apply, applyFor, mapping, scope, personalAssets, canvas, prompts, sourceDigest, paths, low }
}
type Setup = Awaited<ReturnType<typeof fixture>>
async function missing({ h, sc, apply, mapping, scope, personalAssets, canvas, prompts }: Setup) {
  for (const result of [await apply(), await apply({ ...mapping, sourceProjectId: 'other-unit' })]) {
    const unit = result.units[0]!
    assert.equal(unit.metrics.workflows_mapped, 0)
    assert.equal(unit.originalPreserved, true)
    assert.ok(unit.reasonCodes.includes('WORKFLOW_PROJECT_MAPPING_MISSING'))
    assert.ok(result.files[0]!.reasonCodes.includes('WORKFLOW_PROJECT_MAPPING_MISSING'))
    assert.ok(!result.mappings.some((m) => m.targetKind === 'workflow'))
    const projectId = result.mappings.find((m) => m.targetKind === 'canvas_project')!.targetId
    const canvasScope = {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: 'ic' as const,
    }
    const promptId = result.mappings.find((m) => m.targetKind === 'prompt')!.targetId
    assert.equal(
      (await prompts.getPrompt({ scope: { ...canvasScope, canManage: false }, promptId })).promptText,
      'private-prompt',
    )
    assert.equal(
      (await canvas.open({ scope: canvasScope, projectId })).document.nodes[0]!.metadata.content,
      'chosen',
    )
    assert.deepEqual(
      (await personalAssets.snapshot({ ...canvasScope, userId: scope.userId })).entries.map((e) => e.content),
      ['private-chosen'],
    )
  }
  assert.deepEqual(workflowListOf(await h.listWorkflows(sc)), [])
}
async function forbidden({ h, sc, applyFor, apply, mapping }: Setup) {
  const other = await h.newScenario('ic')
  await assert.rejects(apply({ ...mapping, projectId: other.project.id }), /MIGRATION_PROJECT_NOT_AUTHORIZED/)
  const viewer = await h.addViewer(sc)
  const denied = await applyFor(viewer.userId, mapping)
  assert.ok(denied.units[0]!.reasonCodes.includes('IC_OWNER_UNAUTHORIZED'))
  assert.equal(denied.thisRun.targetsCreated, 0)
  assert.deepEqual(workflowListOf(await h.listWorkflows(sc)), [])
}
test('MIG-011 映射与无映射均只归档旧定义，画布及个人素材独立导入，跨空间及只读拒绝', async (t) => {
  const setup = await fixture(t)
  await forbidden(setup)
  await retained(setup)
  await missing(setup)
  const { h, sc } = setup
  assert.deepEqual(runListOf(await h.listRuns(sc)), [])
  assert.deepEqual(await h.listTasks(sc), [])
})
async function retained({ apply, mapping, scope, h, sc, sourceDigest, paths, low }: Setup) {
  const report = await apply(mapping)
  assert.equal(report.thisRun.targetsCreated, 3)
  assert.ok(!report.units[0]!.reasonCodes.includes('WORKFLOW_PROJECT_MAPPING_MISSING'))
  assert.equal(report.units[0]!.metrics.workflows_mapped, 0)
  assert.deepEqual(workflowListOf(await h.listWorkflows(sc)), [])
  const { readIcWorkflowHistory, verifyIcWorkflowHistory } = (await load(
    'original-migration/ic-workflow-history',
  )) as typeof import('../src/original-migration/ic-workflow-history.ts')
  const store = new ArtifactStore(paths.artifactsDir)
  for (const r of [report, await apply(mapping), await low()]) {
    const u = r.units[0]!
    assert.equal(u.metrics.workflows_source, 3)
    assert.equal(u.metrics.workflows_retained, 3)
    assert.equal(u.metrics.workflows_mapped, 0)
    assert.ok(u.reasonCodes.includes('WORKFLOW_LEGACY_DEFINITION_RETAINED'))
    assert.ok(!r.mappings.some((m) => m.targetKind === 'workflow'))
    assert.doesNotMatch(JSON.stringify(r), /private-|ordinal|chosen|foreign|synthetic-secret|归档-/u)
    const histories = u.targets.filter((t) => t.kind === 'ic_workflow_history')
    assert.equal(histories.length, 3)
    const seen = []
    for (const target of histories) {
      assert.equal(target.status, 'retained')
      const item = await readIcWorkflowHistory(store, scope, r, target.id)
      assert.equal(item.sourceDigest, sourceDigest)
      seen.push(item.definition)
    }
    assert.deepEqual(seen, [{ ordinal: 1 }, { ordinal: 2 }, { ordinal: 3 }])
  }
  assert.equal((await apply(mapping)).thisRun.targetsCreated, 0)
  const id = report.units[0]!.targets.find((t) => t.kind === 'ic_workflow_history')!.id
  const read = () => readIcWorkflowHistory(store, scope, report, id)
  await assert.rejects(
    readIcWorkflowHistory(store, { ...scope, userId: 'different' }, report, id),
    /SCOPE_INVALID/,
  )
  const verify = async () =>
    (await verifyIcWorkflowHistory(store, scope, report)).checks.find((c) => c.id === 'ic_workflow_history')
  assert.equal((await verify())?.status, 'passed')
  await writeFile(join(paths.artifactsDir, 'sanitized', id.slice(0, 2), id), 'damaged')
  await assert.rejects(read(), /DIGEST_INVALID/)
  assert.equal((await verify())?.actual, 2)
  await writeFile(join(paths.artifactsDir, 'raw', sourceDigest.slice(0, 2), sourceDigest), 'damaged')
  assert.equal((await verify())?.actual, 0)
}

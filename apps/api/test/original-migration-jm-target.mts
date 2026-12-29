import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  getTask,
  updateTask,
  renameLibrary,
  libraryOf,
  listTasks,
  tasksOf,
  taskOf,
  jmSend,
  jmTaskPath,
} from './support/jm-http-flow.mts'
import { draftViewOf } from './support/jm-015-flow.mts'
import { grantEntitlement, revokeEntitlement } from './support/permissions-http-flow.mts'
import { writeJson, writeBytes, syntheticBytes } from './support/original-migration-files.mts'
import { requestOf } from './support/original-migration-unit-fixtures.mts'

type Modules = {
  'access-store': typeof import('../src/access-store.ts')
  'jm-store': typeof import('../src/jm-store.ts')
  'original-migration/index': typeof import('../src/original-migration/index.ts')
}
function load<K extends keyof Modules>(name: K): Promise<Modules[K]> {
  return import(new URL('../dist/' + name + '.js', import.meta.url).href)
}
const { connectAccessStore } = await load('access-store')
const { connectJmStore } = await load('jm-store')
const { LocalObjectStorePlatform, validateMigrationAccessScope, runOriginalMigration } =
  await load('original-migration/index')

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'jm-target-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const env = await startApiHttpTestEnvironment({
    batch: 'jmmap',
    label: 'MIG-006/007 JM',
    models: true,
    media: true,
  })
  t.after(() => env.stop())
  const urls = env.space.runtimeEnv
  const access = await connectAccessStore(
    urls.OPTISENSUS_IDENTITY_DATABASE_URL!,
    urls.OPTISENSUS_PROJECT_DATABASE_URL!,
  )
  t.after(() => access.disconnect())
  const jm = await connectJmStore(urls.OPTISENSUS_JM_DATABASE_URL!, urls.OPTISENSUS_ASSETS_DATABASE_URL!)
  t.after(() => jm.disconnect())
  const ctx = createTestFlowContext(env)
  const group = await createSyntheticGroup(ctx, 'jm-map', 'jm')
  for (const wb of ['ic', 'cy']) await grantEntitlement(ctx, group.account.cookie, group.workspaceId, wb)
  const project = await createNamedProject(ctx, group, '目标')
  const other = await createNamedProject(ctx, group, '目标')
  const source = join(root, 'source')
  const scope = await validateMigrationAccessScope({
    access,
    scope: { workspaceId: group.workspaceId, userId: group.account.userId, ownerNamespace: group.namespace },
  })
  const request = { ...requestOf(source, join(root, 'cache')), scope }
  const platform = new LocalObjectStorePlatform(request.paths.objectStoreDir)
  t.after(() => platform.close())
  const deps = { access, jm, platform }
  await writeJson(source, 'task/task.json', {
    id: 'legacy',
    name: '合成稿',
    script: '公园试读',
    segments: [],
    status: 'complete',
    spent: 321,
    budget: 999,
  })
  await writeJson(source, 'task/编辑草稿.json', {
    task: 'legacy',
    checkpoint: 'edit',
    pending: true,
    snapshot: {
      script: '待恢复',
      form: { projectId: 'foreign', spent: 300, budget: 500, scene: '公园' },
      segments: [{ text: '旧稿', cost: 80, record_key: 'outdated' }],
    },
  })
  const mapping = await planTarget(request, deps, project.id)
  return { ctx, group, project, other, request, deps, mapping, env, source }
}

type Fixture = Awaited<ReturnType<typeof fixture>>

async function planTarget(
  request: ReturnType<typeof requestOf>,
  deps: Parameters<typeof runOriginalMigration>[2],
  projectId: string,
) {
  const plan = await runOriginalMigration('plan', request, deps)
  const unit = plan.units.find((u) => u.kind === 'jm-task')
  assert.ok(unit)
  return {
    sourceKind: 'jm-task',
    workbench: 'jm',
    sourceProjectId: unit.id,
    sourceDigest: unit.sourceDigest,
    projectId,
  } as const
}

test('MIG-006/007 授权项目正式入口可读任务与草稿，错项目不可读', async (t) => {
  const { ctx, group, project, other, request, deps, mapping } = await fixture(t)
  const mapped = { ...request, projectMappings: [mapping] }
  const report = await runOriginalMigration('apply', mapped, deps)
  assert.deepEqual(report.failures, [])
  const id = report.mappings.find((m) => m.targetKind === 'jm_task')?.targetId
  assert.ok(id)
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, project)).map((task) => task.id),
    [id],
  )
  const task = taskOf(await getTask(ctx, group, project, id), 200)
  assert.equal(task.projectId, project.id)
  assert.equal(task.script, '公园试读')
  assert.equal(task.spent, 0)
  assert.equal(task.budget, 0)
  const draft = draftViewOf(
    await jmSend(ctx, group, 'GET', jmTaskPath(group, project.id) + '/' + id + '/draft'),
  )
  assert.equal(draft?.task, id)
  assert.deepEqual(draft?.snapshot, {
    script: '待恢复',
    form: { scene: '公园' },
    segments: [{ text: '旧稿' }],
  })
  assert.equal((await getTask(ctx, group, other, id)).status, 404)
  const repeat = await runOriginalMigration('apply', mapped, deps)
  assert.equal(repeat.thisRun.targetsCreated, 0)
  const verified = await runOriginalMigration('verify', mapped, deps)
  assert.deepEqual(verified.failures, [])
  const rollback = await runOriginalMigration('rollback', mapped, deps)
  assert.equal(rollback.batchId, report.batchId)
  assert.deepEqual(taskOf(await getTask(ctx, group, project, id), 200), task)
  assert.deepEqual(
    draftViewOf(await jmSend(ctx, group, 'GET', jmTaskPath(group, project.id) + '/' + id + '/draft')),
    draft,
  )
})

test('MIG-006 无映射只保留，冲突与越界拒绝，换目标独立，撤权后禁止回读', async (t) => {
  const { ctx, group, project, other, request, deps, mapping } = await fixture(t)
  const missing = await runOriginalMigration('apply', request, deps)
  assert.ok(
    missing.units.some((u) => u.reasonCodes.includes('PROJECT_MAPPING_MISSING') && u.originalPreserved),
  )
  assert.equal(missing.mappings.length, 0)
  const second = { ...mapping, projectId: other.id }
  const apply = (...projectMappings: (typeof mapping)[]) =>
    runOriginalMigration('apply', { ...request, projectMappings }, deps)
  await assert.rejects(apply(mapping, second), /MIGRATION_PROJECT_MAPPING_CONFLICT/u)
  const foreign = await createSyntheticGroup(ctx, 'jm-foreign', 'jm')
  const elsewhere = await createNamedProject(ctx, foreign, '目标')
  await assert.rejects(apply({ ...mapping, projectId: elsewhere.id }), /MIGRATION_PROJECT_NOT_AUTHORIZED/u)
  await assert.rejects(
    apply({ ...mapping, sourceDigest: 'a'.repeat(64) }),
    /MIGRATION_PROJECT_SOURCE_MISMATCH/u,
  )
  const { sourceDigest: _, ...unbound } = mapping
  const unmatched = await runOriginalMigration(
    'apply',
    { ...request, projectMappings: [{ ...unbound, sourceProjectId: 'unrelated' }] },
    deps,
  )
  assert.ok(unmatched.units.some((u) => u.reasonCodes.includes('PROJECT_MAPPING_MISSING')))
  assert.equal(unmatched.mappings.length, 0)
  const first = await apply(mapping)
  const next = await apply(second)
  const id = first.mappings.find((m) => m.targetKind === 'jm_task')?.targetId
  assert.ok(id)
  const otherId = next.mappings.find((m) => m.targetKind === 'jm_task')?.targetId
  assert.ok(otherId)
  assert.notEqual(id, otherId)
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, project)).map((row) => row.id),
    [id],
  )
  assert.deepEqual(
    tasksOf(await listTasks(ctx, group, other)).map((row) => row.id),
    [otherId],
  )
  assert.equal(
    (await jmSend(ctx, group, 'GET', jmTaskPath(group, other.id) + '/' + id + '/draft')).status,
    403,
  )
  await revokeEntitlement(ctx, group.account.cookie, group.workspaceId, 'jm')
  assert.equal((await getTask(ctx, group, project, id)).status, 403)
  await assert.rejects(
    validateMigrationAccessScope({ access: deps.access, scope: request.scope }),
    /MIGRATION_SCOPE_ENTITLEMENT_MISSING/u,
  )
})

async function addMedia(f: Fixture, script: string, asset: string) {
  await writeJson(f.source, 'library/template.json', {
    id: 'lib',
    name: '人物',
    assets: { person: '人.mp4', voice: '声.wav' },
  })
  await writeBytes(f.source, 'library/人.mp4', syntheticBytes(asset))
  await writeBytes(f.source, 'library/声.wav', syntheticBytes('voice'))
  await writeJson(f.source, 'task/task.json', {
    id: 'legacy',
    name: '合成稿',
    script,
    segments: [],
    library_id: 'lib',
  })
  const mapping = await planTarget(f.request, f.deps, f.project.id)
  return { ...f.request, projectMappings: [mapping] }
}

test('MIG-007 引用随目标项目，重跑不重套素材，不覆盖修改，同名异内容独立', async (t) => {
  const f = await fixture(t)
  const { ctx, group, project, deps, env } = f
  const request = await addMedia(f, '甲稿', 'first')
  const run = () => runOriginalMigration('apply', request, deps)
  const first = await run()
  assert.deepEqual(first.failures, [])
  const id = first.mappings.find((m) => m.targetKind === 'jm_task')?.targetId
  assert.ok(id)
  const read = async () => taskOf(await getTask(ctx, group, project, id), 200)
  const task = await read()
  assert.ok(task.libraryId && task.media.person && task.media.voice)
  const edited = taskOf(
    await updateTask(ctx, group, project, id, {
      name: '保留编辑',
      script: '用户新稿',
      scene: '',
      speed: 1,
      budget: 100,
      expectedVersion: task.version,
    }),
    200,
  )
  assert.equal(
    libraryOf(await renameLibrary(ctx, group, task.libraryId, { name: '用户改名' })).name,
    '用户改名',
  )
  const holds = deps.platform.holdCount()
  const rerun = await run()
  assert.equal(rerun.thisRun.targetsCreated, 0)
  assert.equal(deps.platform.holdCount(), holds)
  assert.deepEqual(await read(), edited)
  const changed = await addMedia(f, '乙稿', 'second')
  const next = await runOriginalMigration('apply', changed, deps)
  const nextId = next.mappings.find((m) => m.targetKind === 'jm_task')?.targetId
  assert.ok(nextId && nextId !== id)
  const second = taskOf(await getTask(ctx, group, project, nextId), 200)
  assert.equal(second.script, '乙稿')
  assert.ok(second.media.person)
  assert.notEqual(second.media.person.sha256, task.media.person.sha256)
  assert.notEqual(second.libraryId, task.libraryId)
  assert.deepEqual(await read(), edited)
  assert.equal(env.modelsSimulator?.requests.length, 0)
  assert.equal(env.simulator?.requests.length, 0)
})

test('MIG-006 历史派单、片段开支和异任务草稿仅保留原件，当前稿可重新编辑', async (t) => {
  const { ctx, group, project, deps, source, request } = await fixture(t)
  await writeJson(source, 'task/task.json', {
    id: 'legacy',
    script: '合成稿',
    status: 'submitted',
    output: 'missing.mp4',
    segments: [
      {
        index: 1,
        text: '合成稿',
        duration: 5,
        status: 'submitted',
        cost: 17,
        record_key: 'old-order',
        file: 'old.mp4',
        submitted_at: 123,
      },
    ],
  })
  await writeJson(source, 'task/编辑草稿.json', {
    task: 'foreign',
    checkpoint: 'edit',
    pending: true,
    snapshot: { script: '其他任务' },
  })
  const mapping = await planTarget(request, deps, project.id)
  const result = await runOriginalMigration('apply', { ...request, projectMappings: [mapping] }, deps)
  assert.equal(result.units.find((u) => u.kind === 'jm-task')?.missingReferenceDigests.length, 1)
  const id = result.mappings.find((m) => m.targetKind === 'jm_task')?.targetId
  assert.ok(id)
  const task = taskOf(await getTask(ctx, group, project, id), 200)
  assert.deepEqual(task.segments, [{ index: 1, text: '合成稿', duration: 5, status: 'draft' }])
  assert.equal(
    draftViewOf(await jmSend(ctx, group, 'GET', jmTaskPath(group, project.id) + '/' + id + '/draft')),
    null,
  )
  assert.ok(
    result.units.some(
      (u) =>
        u.originalPreserved &&
        u.reasonCodes.includes('NO_AUTOMATIC_RESUME') &&
        u.unmappedFields.includes('editor_draft_task_mismatch'),
    ),
  )
})

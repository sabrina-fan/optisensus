import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import {
  getTask,
  libraryOf,
  listLibraries,
  listOf,
  listTasks,
  renameLibrary,
  setDefaultLibrary,
  taskOf,
  tasksOf,
} from './support/jm-http-flow.mts'
import { grantEntitlement } from './support/permissions-http-flow.mts'
import { writeJmLibraries, writeJmTasks } from './support/original-migration-jm.mts'
import type { MigrationReport, MigrationRollbackTarget } from '../src/original-migration/index.ts'
import { cleanEnv, cliArgs, runCli } from './original-migration-cli-support.mts'
import { holdRows } from './support/original-migration-report.mts'
import { requestOf } from './support/original-migration-unit-fixtures.mts'

const { connectAccessStore } = (await import(
  new URL('../dist/access-store.js', import.meta.url).href
)) as typeof import('../src/access-store.ts')
const { connectJmStore } = (await import(
  new URL('../dist/jm-store.js', import.meta.url).href
)) as typeof import('../src/jm-store.ts')
const { LocalObjectStorePlatform, validateMigrationAccessScope, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')

async function workspace(t: TestContext) {
  const env = await startApiHttpTestEnvironment({ batch: 'jmundo', label: 'MIG-006/007 回滚保护' })
  t.after(() => env.stop())
  const ctx = createTestFlowContext(env)
  const group = await createSyntheticGroup(ctx, 'jmundo', 'jm')
  const { workspaceId, account } = group
  for (const wb of ['ic', 'cy']) await grantEntitlement(ctx, account.cookie, workspaceId, wb)
  const root = await mkdtemp(join(tmpdir(), 'jm-rollback-'))
  const source = join(root, 'source')
  const cache = join(root, 'cache')
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeJmLibraries(source)
  const owner = { workspaceId, userId: account.userId, ownerNamespace: group.namespace }
  return { ctx, group, source, cache, owner, urls: env.space.runtimeEnv }
}

async function fixture(t: TestContext) {
  const { ctx, group, source, cache, owner, urls } = await workspace(t)
  const project = await createNamedProject(ctx, group, '回滚保护')
  const access = await connectAccessStore(
    urls.OPTISENSUS_IDENTITY_DATABASE_URL!,
    urls.OPTISENSUS_PROJECT_DATABASE_URL!,
  )
  t.after(() => access.disconnect())
  const jm = await connectJmStore(urls.OPTISENSUS_JM_DATABASE_URL!, urls.OPTISENSUS_ASSETS_DATABASE_URL!)
  t.after(() => jm.disconnect())
  const base = requestOf(source, cache)
  const platform = new LocalObjectStorePlatform(base.paths.objectStoreDir)
  t.after(() => platform.close())
  const deps = { access, jm, platform }
  const scope = await validateMigrationAccessScope({ access, scope: owner })
  await writeJmTasks(source)
  const plan = await runOriginalMigration('plan', { ...base, scope }, deps)
  const projectMappings = plan.units
    .filter((unit) => unit.kind === 'jm-task')
    .map((unit) => ({
      workbench: 'jm' as const,
      sourceKind: unit.kind,
      sourceProjectId: unit.id,
      sourceDigest: unit.sourceDigest,
      projectId: project.id,
    }))
  const run = (command: 'apply' | 'rollback') =>
    runOriginalMigration(command, { ...base, scope, projectMappings }, deps)
  const first = await run('apply')
  assert.deepEqual(first.failures, [])
  return { ctx, group, project, run, platform, batchId: first.batchId }
}

type Fixture = Awaited<ReturnType<typeof fixture>>

async function readBack({ ctx, group, project, platform, batchId }: Fixture) {
  const { libraries, defaultLibraryId } = listOf(await listLibraries(ctx, group))
  const tasks = tasksOf(await listTasks(ctx, group, project))
  const linked = []
  for (const task of tasks) {
    const full = taskOf(await getTask(ctx, group, project, task.id), 200)
    if (full.libraryId) linked.push(full)
  }
  const ids = new Set(libraries.map((l) => l.id))
  return {
    defaultLibraryId,
    libraries: libraries.sort((a, b) => a.id.localeCompare(b.id)),
    taskCount: tasks.length,
    linked: linked.sort((a, b) => a.id.localeCompare(b.id)),
    broken: linked.filter((task) => !ids.has(task.libraryId!)).length,
    holds: platform.holdCount(),
    batchHolds: platform.batchHoldCount(batchId),
  }
}

test('MIG-006/007 用户设默认和改名后重入，两次回滚均保留三库、四条任务引用和全部持有', async (t) => {
  const f = await fixture(t)
  const { ctx, group, run } = f
  const initial = await readBack(f)
  const referenced = new Set(initial.linked.map((task) => task.libraryId))
  assert.equal(referenced.size, 2)
  const selected = initial.libraries.find((library) => !referenced.has(library.id))
  const [edited, linked] = initial.libraries.filter((library) => referenced.has(library.id))
  assert.ok(selected && edited && linked)
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: selected.id })).status, 200)
  assert.equal(
    libraryOf(await renameLibrary(ctx, group, edited.id, { name: '用户保留名称' })).name,
    '用户保留名称',
  )
  const before = await readBack(f)
  assert.equal(before.defaultLibraryId, selected.id)
  assert.equal(before.taskCount, 17)
  assert.equal(before.linked.length, 4)
  assert.equal(before.broken, 0)
  assert.equal(before.holds, 14)
  assert.equal(before.batchHolds, 14)
  assert.equal((await run('apply')).thisRun.targetsCreated, 0)
  assert.deepEqual(await readBack(f), before)
  const first = await run('rollback')
  const after = await readBack(f)
  assert.deepEqual(
    { default: after.defaultLibraryId, count: after.libraries.length, broken: after.broken },
    { default: selected.id, count: 3, broken: 0 },
  )
  assert.deepEqual(after, before)
  assert.ok(first.rollback)
  assert.equal(first.rollback.removed, 0)
  assert.equal(first.rollback.releasedObjects, 0)
  for (const [id, reason] of [
    [selected.id, 'JM_LIBRARY_IS_DEFAULT'],
    [edited.id, 'TARGET_MODIFIED_AFTER_MIGRATION'],
    [linked.id, 'JM_LIBRARY_HAS_TASK_REFERENCES'],
  ] as const) {
    const target: MigrationRollbackTarget | undefined = first.rollback.targets.find(
      (row) => row.kind === 'jm_library' && row.id === id,
    )
    assert.equal(target?.status, 'retained')
    assert.ok(target.reasonCodes.includes(reason))
  }
  assert.deepEqual((await run('rollback')).rollback, first.rollback)
  assert.deepEqual(await readBack(f), before)
})

test('MIG-007 CLI 独立素材批次没有任务证据时也不能删除库或释放持有', async (t) => {
  const { ctx, group, source, cache, owner, urls } = await workspace(t)
  const run = (command: 'apply' | 'rollback') => {
    const result = runCli(cliArgs(command, source, cache, owner, ['--json']), cleanEnv(urls))
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout) as MigrationReport
  }
  const first = run('apply')
  assert.deepEqual(first.failures, [])
  const read = async () => listOf(await listLibraries(ctx, group))
  const libraries = (await read()).libraries
  assert.equal(libraries.length, 3)
  const id = libraries[0]!.id
  assert.equal((await setDefaultLibrary(ctx, group, { libraryId: id })).status, 200)
  const before = await read()
  assert.equal(before.defaultLibraryId, id)
  const holds = () => holdRows(join(cache, 'object-store'))
  const original = holds()
  assert.equal(original.length, 6)
  const rollback = run('rollback').rollback
  assert.ok(rollback)
  assert.equal(rollback.removed, 0)
  assert.equal(rollback.releasedObjects, 0)
  const targets = rollback.targets.filter((target) => target.kind === 'jm_library')
  assert.equal(targets.length, 3)
  for (const target of targets) {
    assert.equal(target.status, 'retained')
    assert.ok(target.reasonCodes.includes('JM_LIBRARY_NO_ATOMIC_DELETE'))
    assert.equal(target.reasonCodes.includes('JM_LIBRARY_IS_DEFAULT'), target.id === id)
  }
  assert.deepEqual(await read(), before)
  assert.deepEqual(holds(), original)
  assert.deepEqual(run('rollback').rollback, rollback)
  assert.deepEqual(await read(), before)
  assert.deepEqual(holds(), original)
})

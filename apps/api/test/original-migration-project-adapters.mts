import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import {
  readbackImportPreflightsInScope,
  readbackProjectImportsInScope,
} from '../../../infrastructure/database/support/imports-http-readback.mts'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import type { MigrationProjectMapping, MigrationReport } from '../src/original-migration/index.ts'

type Modules = {
  'access-store': typeof import('../src/access-store.ts')
  'imports-store': typeof import('../src/imports-store.ts')
  'popost/store': typeof import('../src/popost/store.ts')
  'original-migration/index': typeof import('../src/original-migration/index.ts')
  'original-migration/cy-studio-adapter': typeof import('../src/original-migration/cy-studio-adapter.ts')
  'original-migration/project-adapters': typeof import('../src/original-migration/project-adapters.ts')
}

function load<K extends keyof Modules>(name: K): Promise<Modules[K]> {
  return import(new URL('../dist/' + name + '.js', import.meta.url).href)
}
const { LocalObjectStorePlatform, runOriginalMigration } = await load('original-migration/index')
const { readCyStudioImport } = await load('original-migration/cy-studio-adapter')
const { createProjectAdapters } = await load('original-migration/project-adapters')

const scope = {
  workspaceId: 'ws_mapping',
  ownerNamespace: 'ns_ic',
  ownerNamespaces: { cy: 'ns_cy' },
  userId: 'actor',
}
const target = { workspaceId: scope.workspaceId, ownerNamespace: 'ns_cy', workbench: 'cy' as const }

async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'project-mappings-'))
  const source = join(root, 'input')
  const paths = {
    ledgerFile: join(root, 'ledger'),
    artifactsDir: join(root, 'artifacts'),
    objectStoreDir: join(root, 'objects'),
  }
  const platform = new LocalObjectStorePlatform(paths.objectStoreDir)
  t.after(async () => {
    platform.close()
    await rm(root, { recursive: true, force: true })
  })
  const { access, imports, popost, rows } = await connect(t)
  const deps = { access, imports, popost, platform }
  const adapters = createProjectAdapters(deps)
  const request = { sources: [source], paths, scope }
  const apply = (projectMappings: MigrationProjectMapping[]) =>
    runOriginalMigration('apply', { ...request, projectMappings }, deps, { adapters })
  const plan = () => runOriginalMigration('plan', request, deps)
  return { source, apply, plan, access, imports, rows }
}

async function connect(t: TestContext) {
  const pg = await startTestPostgres()
  const connections: { disconnect(): Promise<void> }[] = []
  t.after(async () => {
    await Promise.allSettled(connections.map((c) => c.disconnect()))
    await pg.stop()
  })
  const space = await provisionTestSpace({
    database: syntheticDatabaseName(),
    adminUrl: pg.adminUrl,
    batch: syntheticBatch('projectmapping'),
    passwords: createRolePasswords(),
  })
  const [{ connectAccessStore }, { connectImportsStore }, { connectPopostStore }] = await Promise.all([
    load('access-store'),
    load('imports-store'),
    load('popost/store'),
  ])
  const env = space.runtimeEnv
  const access = await connectAccessStore(
    env.OPTISENSUS_IDENTITY_DATABASE_URL!,
    env.OPTISENSUS_PROJECT_DATABASE_URL!,
  )
  connections.push(access)
  const imports = await connectImportsStore(env.OPTISENSUS_IMPORTS_DATABASE_URL!)
  connections.push(imports)
  const popost = await connectPopostStore(env.OPTISENSUS_PROJECT_DATABASE_URL!)
  connections.push(popost)
  await access.createScopedWorkspace(scope.workspaceId, '合成空间')
  await access.createEntitlement({ ...target, id: 'cy-grant' })
  await access.createMembership({
    workspaceId: scope.workspaceId,
    userId: scope.userId,
    id: 'member',
    grants: { 'cy-grant': 'member' },
  })
  const url = env.OPTISENSUS_IMPORTS_DATABASE_URL!
  const rows = async () => ({
    preflights: await readbackImportPreflightsInScope(url, target),
    imports: await readbackProjectImportsInScope(url, target),
  })
  return { access, imports, popost, rows }
}

type Fixture = Awaited<ReturnType<typeof setup>>
async function prepare(f: Fixture) {
  for (const name of ['a', 'b']) {
    const dir = join(f.source, name)
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, 'project.json'),
      JSON.stringify({ id: 'same', module: 'book', captions: [{ text: name, from: 0, to: 2 }] }),
    )
  }
  const jobs = join(f.source, 'jobs')
  await mkdir(jobs)
  await writeFile(join(jobs, 'job.json'), JSON.stringify({ id: 'job', status: 'codex-ready' }))
  await writeFile(join(jobs, 'transcript.md'), '合成文稿')
  const plan = await f.plan()
  assert.equal(plan.units.length, 3)
  const mappings: MigrationProjectMapping[] = []
  for (const unit of plan.units) {
    const projectId = 'prj_' + unit.id
    await f.access.createProject({ ...target, id: projectId, name: '授权项目' })
    mappings.push({ workbench: 'cy', sourceKind: unit.kind, sourceProjectId: unit.id, projectId })
  }
  return mappings
}

async function readTargets(f: Fixture, report: MigrationReport, mappings: MigrationProjectMapping[]) {
  const logicalIds = new Set<string>()
  const versions = new Set<string>()
  const targets: string[] = []
  for (const unit of report.units) {
    const project = mappings.find((m) => m.sourceProjectId === unit.id)?.projectId
    const id = unit.targets.find((t) => t.kind === 'cy_studio_import')?.id
    assert.ok(project && id)
    const row = await f.imports.importById(id, target)
    assert.equal(row?.projectId, project)
    const view = await readCyStudioImport(f, scope, project, id)
    assert.equal(view?.kind, unit.kind)
    assert.equal(view?.executable, false)
    assert.equal(await readCyStudioImport(f, scope, 'wrong', id), null)
    if (unit.kind === 'cy-job') assert.match(JSON.stringify(view?.content), /合成文稿/u)
    else {
      logicalIds.add(row.sourceProjectId)
      versions.add(row.sourceVersion)
    }
    targets.push(id)
  }
  assert.equal(logicalIds.size, 1)
  assert.equal(versions.size, 2)
  return targets.sort()
}

test('MIG-005 只按计划单元映射，旧工程异版本独立回读，重跑复用', { timeout: 150000 }, async (t) => {
  const f = await setup(t)
  const mappings = await prepare(f)
  const first = await f.apply(mappings)
  assert.equal(first.thisRun.targetsCreated, 3)
  const ids = await readTargets(f, first, mappings)
  const rows = await f.rows()
  assert.equal(rows.imports.length, 3)
  assert.equal(rows.preflights.length, 3)
  const repeated = await f.apply(mappings)
  assert.deepEqual(await f.rows(), rows)
  assert.equal(repeated.thisRun.targetsCreated, 0)
  assert.equal(repeated.thisRun.targetsReused, 3)
  assert.deepEqual(await readTargets(f, repeated, mappings), ids)
})

test('MIG-005 缺映射保留候选，错误目标和撤权不写入', { timeout: 150000 }, async (t) => {
  const f = await setup(t)
  const mappings = await prepare(f)
  const first = mappings[0]!
  await assert.rejects(f.apply([{ ...first, workbench: 'ic' }]), /MIGRATION_PROJECT_MAPPING_INVALID/u)
  const wrongKind = first.sourceKind === 'cy-job' ? 'cy-studio-project' : 'cy-job'
  const unmatched: MigrationProjectMapping[][] = [
    [],
    [{ ...first, sourceProjectId: 'same' }],
    [{ ...first, sourceKind: wrongKind }],
  ]
  for (const list of unmatched) {
    const report = await f.apply(list)
    assert.equal(report.thisRun.targetsCandidate, 3)
    assert.equal(report.thisRun.targetsCreated, 0)
    assert.ok(
      report.units.every((u) => u.originalPreserved && u.reasonCodes.includes('PROJECT_MAPPING_MISSING')),
    )
  }
  await assert.rejects(f.apply([{ ...first, projectId: 'absent' }]), /MIGRATION_PROJECT_NOT_AUTHORIZED/u)
  await assert.rejects(
    f.apply([first, { ...first, projectId: mappings[1]!.projectId }]),
    /MIGRATION_PROJECT_MAPPING_CONFLICT/u,
  )
  await f.access.setGrants(scope.workspaceId, scope.userId, { 'cy-grant': 'viewer' })
  const denied = await f.apply(mappings)
  assert.equal(denied.thisRun.targetsCreated, 0)
  assert.ok(denied.units.every((u) => u.originalPreserved && u.reasonCodes.includes('CY_WRITE_DENIED')))
  assert.deepEqual(await f.rows(), { preflights: [], imports: [] })
  await f.access.setGrants(scope.workspaceId, scope.userId, { 'cy-grant': 'member' })
  const partial = await f.apply([first])
  assert.equal(partial.thisRun.targetsCreated, 1)
  assert.equal(partial.thisRun.targetsCandidate, 2)
  const stored = await f.rows()
  assert.equal(stored.preflights.length, 1)
  assert.deepEqual(
    stored.imports.map((row) => row.projectId),
    [first.projectId],
  )
  assert.equal(partial.units.find((u) => u.id === first.sourceProjectId)?.status, 'mapped')
})

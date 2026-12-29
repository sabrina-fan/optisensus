import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { provisionTestSpace, syntheticBatch } from '@optisensus/database'
import { startTestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import type { MigrationReport, MigrationUnitReport } from '../src/original-migration/index.ts'
import { cleanEnv, cliArgs, runCli } from './original-migration-cli-support.mts'
import { syntheticDatabaseName } from './support/identity-http-fixtures.mts'
import { writeScriptVideo } from './original-migration-fixtures.mts'
import { writeJson } from './support/original-migration-files.mts'
import { dualSource } from './support/original-migration-ic-dual.mts'

const { connectAccessStore } = (await import(
  new URL('../dist/access-store.js', import.meta.url).href
)) as typeof import('../src/access-store.ts')
const { icOwnerDigest } = (await import(
  new URL('../dist/original-migration/ic-binding-file.js', import.meta.url).href
)) as typeof import('../src/original-migration/ic-binding-file.ts')
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

function icSource(path: string) {
  dualSource(path, true)
  const db = new DatabaseSync(path)
  try {
    for (const user of ['other', 'chosen']) {
      db.prepare("INSERT INTO [creative_workflows] (id, owner_user_id, data) VALUES ('same',?,?)").run(
        user,
        JSON.stringify({ title: 'private-wf-' + user }),
      )
    }
  } finally {
    db.close()
  }
}

async function setup(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'p0-joined-cli-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { batch, runtimeEnv, access } = await database(t)
  const { entitlements, workspace, membership } = batch.business
  const ns = (w: string) => String(entitlements.find((e) => e.workbench === w)!.ownerNamespace)
  const scope = {
    workspaceId: String(workspace.id),
    userId: String(membership.userId),
    ownerNamespace: ns('ic'),
  }
  const source = join(root, 'source')
  const targets = ['destcy01', 'destcy02']
  for (const name of targets) {
    const dir = join(source, name)
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, 'project.json'),
      JSON.stringify({ id: 'same', module: 'book', captions: [{ text: 'secret-' + name, from: 0, to: 1 }] }),
    )
    await writeFile(join(dir, 'original.mp4'), Buffer.from('synthetic-media-' + name))
    await access.createProject({
      workspaceId: scope.workspaceId,
      workbench: 'cy',
      ownerNamespace: ns('cy'),
      id: name,
      name: '授权的历史目标',
    })
  }
  const path = join(source, 'example.db')
  icSource(path)
  const sourceDigest = sha(await readFile(path))
  const map = join(root, 'owners.json')
  await writeFile(
    map,
    JSON.stringify([{ ...scope, sourceDigest, ownerDigest: icOwnerDigest(sourceDigest, 'chosen') }]),
  )
  const cache = join(root, 'cache')
  const namespaces = ['ic', 'cy', 'jm'].flatMap((w) => ['--workbench-namespace', w + '=' + ns(w)])
  const bindings = ['--ic-owner-map', map]
  function invoke(command: string, options: string[], rawScope = scope) {
    const env = command === 'plan' || command === 'report' ? cleanEnv() : cleanEnv(runtimeEnv)
    const result = runCli(
      cliArgs(command, source, cache, rawScope, [...namespaces, ...options, '--json']),
      env,
    )
    assert.doesNotMatch(result.stdout + result.stderr, /private-|chosen|secret-|postgresql:|owners\.json/u)
    assert.ok(!result.stdout.includes(root))
    return result
  }
  return { invoke, path, sourceDigest, scope, cache, bindings, targets }
}

type Fixture = Awaited<ReturnType<typeof setup>>
function read(f: Pick<Fixture, 'invoke'>, command: string, options: string[], status = 0) {
  const result = f.invoke(command, options)
  assert.equal(result.status, status, result.stderr)
  return JSON.parse(result.stdout) as MigrationReport
}
function binding(unit: MigrationUnitReport, project: string) {
  return ['--project-target', [unit.kind, unit.id, unit.sourceDigest].join(':') + '=' + project]
}
function prepare(f: Fixture) {
  const unbound = read(f, 'plan', [])
  const cy = unbound.units.filter((u) => u.kind === 'cy-studio-project')
  assert.equal(cy.length, 2)
  const conflict = cy.flatMap((u) => binding(u, f.targets[0]!))
  assert.equal(f.invoke('apply', conflict).stderr.trim(), 'MIGRATION_PROJECT_TARGET_CONFLICT')
  const unmapped = read(f, 'apply', [])
  assert.equal(unmapped.thisRun.targetsCreated, 0)
  assert.ok(unmapped.units.some((u) => u.reasonCodes.includes('IC_OWNER_MAPPING_REQUIRED')))
  const unverified = read(f, 'verify', [], 1)
  const ownership = unverified.checks.find((check) => check.id === 'ic_owner_bindings')
  assert.equal(ownership?.expected, 1)
  assert.equal(ownership?.actual, 0)
  assert.equal(ownership?.status, 'failed')
  const options = [...f.bindings, ...cy.flatMap((u, i) => binding(u, f.targets[i]!))]
  const mapped = read(f, 'plan', options)
  assert.notEqual(mapped.batchId, unbound.batchId)
  assert.equal(f.invoke('verify', options).stderr.trim(), 'MIGRATION_BATCH_NOT_APPLIED')
  const batch = [...options, '--batch-id', mapped.batchId]
  assert.equal(
    f.invoke('report', batch, { ...f.scope, userId: 'another' }).stderr.trim(),
    'MIGRATION_BATCH_SCOPE_CONFLICT',
  )
  return { options, id: mapped.batchId }
}
async function historyCorruption(f: Fixture, options: string[], report: MigrationReport) {
  const records = report.mappings.filter((m) => m.targetKind === 'ic_workflow_history')
  assert.equal(records.length, 1)
  assert.equal(records[0]!.status, 'retained')
  assert.ok(!JSON.stringify(report).includes('private-wf-'))
  const id = records[0]!.targetId
  const path = join(f.cache, 'artifacts', 'sanitized', id.slice(0, 2), id)
  const bytes = await readFile(path)
  assert.equal(sha(bytes), id)
  const content: unknown = JSON.parse(bytes.toString())
  assert.ok(content && typeof content === 'object' && 'definition' in content)
  assert.deepEqual(content.definition, { title: 'private-wf-chosen' })
  await writeFile(path, 'changed')
  const failed = read(f, 'verify', options, 1)
  assert.equal(failed.checks.find((c) => c.id === 'ic_workflow_history')?.status, 'failed')
  assert.equal(failed.checks.find((c) => c.id === 'artifact_hashes')?.status, 'passed')
  await writeFile(path, bytes)
}

async function corruption(f: Fixture, options: string[]) {
  const original = await readFile(f.path)
  assert.equal(sha(original), f.sourceDigest)
  const archived = join(f.cache, 'artifacts', 'raw', f.sourceDigest.slice(0, 2), f.sourceDigest)
  assert.deepEqual(await readFile(archived), original)
  await writeFile(archived, 'changed')
  const bad = read(f, 'verify', options, 1)
  assert.ok(bad.checks.some((c) => c.id === 'artifact_hashes' && c.status === 'failed'))
  await writeFile(archived, original)
  const repaired = read(f, 'verify', options)
  assert.ok(repaired.checks.every((c) => c.status === 'passed'))
}
test(
  '正式 CLI 同批绑定多账号画布和两个历史版本，拒绝串批，验证损坏后恢复、幂等与按批回滚',
  { timeout: 180000 },
  async (t) => {
    const f = await setup(t)
    const { options, id } = prepare(f)
    const applied = read(f, 'apply', options)
    assert.equal(applied.batchId, id)
    assert.deepEqual(applied.failures, [], JSON.stringify(applied.units.map((u) => [u.kind, u.reasonCodes])))
    assert.equal(applied.thisRun.targetsCreated, 4)
    assert.equal(applied.summary.missingReferences, 1)
    const verified = read(f, 'verify', options)
    for (const [name, count] of [
      ['ic_owner_bindings', 1],
      ['ic_workflow_history', 1],
      ['target_personal_assets', 1],
      ['target_canvas_projects', 1],
      ['target_cy_studio_imports', 2],
      ['target_cy_studio_media', 2],
    ] as const) {
      const check = verified.checks.find((item) => item.id === name)
      assert.equal(check?.actual, count)
      assert.equal(check?.status, 'passed')
    }
    const report = read(f, 'report', options)
    assert.equal(report.checks.find((c) => c.id === 'target_canvas_projects')?.status, 'skipped')
    assert.ok(!report.checks.some((c) => c.status === 'failed'))
    assert.deepEqual(report.mappings, applied.mappings)
    assert.deepEqual(report.units, applied.units)
    assert.deepEqual(read(f, 'plan', options).units, applied.units)
    const again = read(f, 'apply', options)
    assert.equal(again.thisRun.targetsCreated, 0)
    assert.equal(again.thisRun.targetsReused, 4)
    await historyCorruption(f, options, verified)
    await corruption(f, options)
    const rolled = read(f, 'rollback', options)
    assert.equal(rolled.rollback?.removed, 1)
    assert.equal(rolled.rollback.retained, 3)
    assert.ok(!rolled.checks.some((c) => c.status === 'failed'))
    assert.equal(rolled.checks.find((c) => c.id === 'target_personal_assets')?.actual, 1)
    assert.equal(f.invoke('apply', options).stderr.trim(), 'MIGRATION_BATCH_ROLLED_BACK')
    assert.equal(sha(await readFile(f.path)), f.sourceDigest)
  },
)

async function database(t: TestContext) {
  const pg = await startTestPostgres()
  const { batch, runtimeEnv } = await provisionTestSpace({
    adminUrl: pg.adminUrl,
    database: syntheticDatabaseName(),
    passwords: createRolePasswords(),
    batch: syntheticBatch('joinedcli'),
  }).catch(async (error) => {
    await pg.stop()
    throw error
  })
  const access = await connectAccessStore(
    runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL!,
  ).catch(async (error) => {
    await pg.stop()
    throw error
  })
  t.after(async () => {
    try {
      await access.disconnect()
    } finally {
      await pg.stop()
    }
  })
  return { batch, runtimeEnv, access }
}

async function projectRoute(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'p0-route-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { access, batch, runtimeEnv } = await database(t)
  const { entitlements, workspace, membership } = batch.business
  const grant = (workbench: string) => entitlements.find((e) => e.workbench === workbench)!
  const ns = (workbench: string) => String(grant(workbench).ownerNamespace)
  const scope = {
    workspaceId: String(workspace.id),
    userId: String(membership.userId),
    ownerNamespace: ns('ic'),
  }
  const source = join(root, 'source')
  const cache = join(root, 'cache')
  await writeScriptVideo(source)
  await writeJson(source, 'jm/task.json', {
    id: 'historical',
    name: '授权任务',
    script: '旧稿不能回传到报告',
    segments: [],
    status: 'draft',
  })
  for (const workbench of ['ic', 'jm']) {
    await access.createProject({
      id: 'mapped-' + workbench,
      workspaceId: scope.workspaceId,
      workbench,
      ownerNamespace: ns(workbench),
      name: '同名目标',
    })
  }
  const namespaces = ['ic', 'cy', 'jm'].flatMap((w) => ['--workbench-namespace', w + '=' + ns(w)])
  const env = cleanEnv(runtimeEnv)
  delete env.OPTISENSUS_IMPORTS_DATABASE_URL
  function invoke(command: string, options: string[], rawScope = scope) {
    const result = runCli(
      cliArgs(command, source, cache, rawScope, [...namespaces, ...options, '--json']),
      env,
    )
    assert.doesNotMatch(result.stdout + result.stderr, /旧稿不能回传|postgresql:|Synthetic row/u)
    return result
  }
  const user = await access.membershipFor(scope.workspaceId, scope.userId)
  assert.ok(user)
  async function role(view: boolean) {
    const grants = view ? { ...user!.grants, [String(grant('jm').id)]: 'viewer' as const } : user!.grants
    assert.ok(await access.setGrants(scope.workspaceId, scope.userId, grants))
  }
  return { invoke, role }
}

test(
  'CLI 显式绑定即梦与脚本视频项目，核对业务目标、授权、重入与回滚后可读性',
  { timeout: 180000 },
  async (t) => {
    const route = await projectRoute(t)
    const plan = read(route, 'plan', [])
    const task = plan.units.find((u) => u.kind === 'jm-task')!
    const script = plan.units.find((u) => u.kind === 'script-video')!
    assert.ok(task && script)
    const options = [...binding(task, 'mapped-jm'), ...binding(script, 'mapped-ic')]
    assert.equal(
      route.invoke('apply', binding(task, 'mapped-ic')).stderr.trim(),
      'MIGRATION_PROJECT_NOT_AUTHORIZED',
    )
    const different = { ...script, sourceDigest: '0'.repeat(64) }
    assert.equal(
      route.invoke('apply', binding(different, 'mapped-ic')).stderr.trim(),
      'MIGRATION_PROJECT_SOURCE_MISMATCH',
    )
    const unbound = read(route, 'apply', [])
    assert.equal(unbound.thisRun.targetsCreated, 0)
    assert.equal(unbound.units.filter((u) => u.reasonCodes.includes('PROJECT_MAPPING_MISSING')).length, 2)
    const unverified = read(route, 'verify', [], 1)
    assert.equal(unverified.checks.filter((c) => c.status === 'failed').length, 2)
    const applied = read(route, 'apply', options)
    assert.equal(applied.thisRun.targetsCreated, 2)
    assert.deepEqual(applied.failures, [])
    const first = read(route, 'verify', options)
    const repeat = read(route, 'apply', options)
    assert.equal(repeat.thisRun.targetsCreated, 0)
    assert.equal(repeat.thisRun.targetsReused, 2)
    await route.role(true)
    for (const action of ['apply', 'verify', 'rollback'])
      assert.equal(route.invoke(action, options).stderr.trim(), 'MIGRATION_SCOPE_GRANT_INVALID')
    await route.role(false)
    const rolled = read(route, 'rollback', options)
    assert.equal(rolled.rollback?.removed, 0)
    const rechecked = read(route, 'verify', options)
    const offline = read(route, 'report', options)
    for (const id of ['target_jm_tasks', 'target_script_video_copies']) {
      for (const report of [applied, first, repeat, rolled, rechecked]) {
        const result = report.checks.find((c) => c.id === id)
        assert.equal(result?.expected, 1)
        assert.equal(result?.actual, 1)
        assert.equal(result?.status, 'passed')
      }
      assert.equal(offline.checks.find((c) => c.id === id)?.status, 'skipped')
    }
  },
)

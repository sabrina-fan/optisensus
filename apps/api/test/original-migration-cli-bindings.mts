import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dualSource } from './support/original-migration-ic-dual.mts'
import { test, type TestContext } from 'node:test'
import type { MigrationReport } from '../src/original-migration/index.ts'
import { cleanEnv, cliArgs, runCli } from './original-migration-cli-support.mts'

const scope = { workspaceId: 'ws-local', ownerNamespace: 'ns-local', userId: 'chosen' }
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'original-scope-'))
  t.after(() => rm(root, { force: true, recursive: true }))
  const source = join(root, 'source')
  const cache = join(root, 'cache')
  const map = join(root, 'owners.json')
  const dir = join(source, '.studio-projects', 'book')
  await mkdir(dir, { recursive: true })
  const manifest = join(dir, 'project.json')
  await writeFile(manifest, JSON.stringify({ id: 'book', module: 'book', revision: 1 }))
  const path = join(source, 'baseline.db')
  dualSource(path)
  const sourceDigest = sha(await readFile(path))
  const owner = { ...scope, sourceDigest, ownerDigest: sha('redacted-original-owner') }
  await writeFile(map, JSON.stringify([owner]))
  function run(command: string, args: string[]) {
    return runCli(cliArgs(command, source, cache, scope, [...args, '--json']), cleanEnv())
  }
  function read(command: string, args: string[]) {
    const response = run(command, args)
    assert.equal(response.status, 0, response.stderr)
    assert.ok(!response.stdout.includes(root))
    assert.ok(!response.stdout.includes(owner.ownerDigest))
    return JSON.parse(response.stdout) as MigrationReport
  }
  return { run, read, map, owner, manifest, source }
}

test('CLI 账号映射和各台命名空间绑定同单，换人不能拿原报告', async (t) => {
  const { read, run, owner, map } = await fixture(t)
  const options = ['--ic-owner-map', map, '--workbench-namespace', 'cy=cy-one']
  const first = read('plan', options)
  const fixed = [...options, '--batch-id', first.batchId]
  assert.equal(read('report', fixed).batchId, first.batchId)
  assert.notEqual(read('plan', ['--ic-owner-map', map]).batchId, first.batchId)
  await writeFile(map, JSON.stringify([{ ...owner, ownerDigest: sha('different-owner') }]))
  const different = run('report', fixed)
  assert.equal(different.status, 1)
  assert.equal(different.stderr.trim(), 'MIGRATION_BATCH_SCOPE_CONFLICT')
  assert.equal(different.stdout, '')
  assert.notEqual(read('plan', options).batchId, first.batchId)
})

test('CLI 不允许映射文件覆盖自身、混入原件或反复指定身份', async (t) => {
  const { run, map, owner, source } = await fixture(t)
  const before = await readFile(map)
  const inside = join(source, 'mapping.json')
  await writeFile(inside, before)
  const opt = ['--ic-owner-map', map]
  for (const args of [
    [...opt, '--output', map],
    [...opt, '--markdown', map],
    [...opt, ...opt],
    ['--ic-owner-map', inside],
    ['--user-id', 'shadow'],
    ['--workbench-namespace', 'cy=one', '--workbench-namespace', 'cy=two'],
  ]) {
    const result = run('plan', args)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.ok(!result.stderr.includes(owner.ownerDigest))
    assert.deepEqual(await readFile(map), before)
  }
})

test('CLI 计划精确绑定项目种类、条目及版本，来源改变不能串用', async (t) => {
  const { read, run, manifest } = await fixture(t)
  const plan = read('plan', [])
  const unit = plan.units.find((entry) => entry.kind === 'cy-studio-project')
  assert.ok(unit)
  const key = [unit.kind, unit.id, unit.sourceDigest].join(':')
  const args = ['--project-target', key + '=project-a']
  const mapped = read('plan', args)
  assert.notEqual(mapped.batchId, plan.batchId)
  assert.equal(read('report', args).batchId, mapped.batchId)
  for (const bad of [
    [...args, ...args],
    ['--project-target', key.replace(unit.kind, 'remake-zip') + '=project-a'],
    ['--project-target', key.replace(unit.sourceDigest, sha('other')) + '=project-a'],
    ['--project-target', key + '=../../private'],
  ])
    assert.equal(run('plan', bad).status, 1)
  await writeFile(manifest, JSON.stringify({ id: 'book', module: 'book', revision: 2 }))
  const stale = run('plan', args)
  assert.equal(stale.status, 1)
  assert.equal(stale.stderr.trim(), 'MIGRATION_PROJECT_SOURCE_MISMATCH')
})

test('CLI 缺批次不能取空报告冒充验收', async (t) => {
  const { run } = await fixture(t)
  const result = run('report', ['--batch-id', 'not-applied'])
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr.trim(), 'MIGRATION_BATCH_NOT_FOUND')
})

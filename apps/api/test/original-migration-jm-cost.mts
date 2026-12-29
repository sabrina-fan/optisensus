import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { MigrationReport } from '../src/original-migration/index.ts'
import { requestOf } from './support/original-migration-unit-fixtures.mts'

const { ArtifactStore, LocalObjectStorePlatform, runOriginalMigration } = (await import(
  new URL('../dist/original-migration/index.js', import.meta.url).href
)) as typeof import('../src/original-migration/index.ts')

const { readJmHistoryCost } = (await import(
  new URL('../dist/original-migration/jm-history-cost.js', import.meta.url).href
)) as typeof import('../src/original-migration/jm-history-cost.ts')

function costs(report: MigrationReport) {
  return report.units.flatMap((unit) => unit.targets.filter((target) => target.kind === 'jm_history_cost'))
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'jm-cost-'))
  const request = requestOf(join(root, 'source'), join(root, 'cache'))
  const platform = new LocalObjectStorePlatform(request.paths.objectStoreDir)
  async function add(name: string, data: unknown) {
    const path = join(root, 'source', name)
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, JSON.stringify(data))
  }
  const run = (command: 'apply' | 'report' | 'verify' | 'rollback') =>
    runOriginalMigration(command, request, { platform })
  return {
    add,
    run,
    request,
    platform,
    artifacts: new ArtifactStore(request.paths.artifactsDir),
    async close() {
      platform.close()
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('MIG-012 19 份快照、17 个任务和归档按源独立留存，不创建业务目标', async () => {
  const f = await fixture()
  try {
    for (let i = 0; i < 19; i++) {
      await f.add(i + '/task.json', {
        id: 'private-task-' + (i % 17),
        script: 'private-script',
        round_number: i + 1,
        budget: [300, 1200][i] ?? 600,
        spent: 0,
        segments: Array.from({ length: i < 9 ? 2 : 1 }, () => ({ cost: 0 })),
      })
    }
    await f.add('0/archive.json', { spent: 0, segments: [{}, {}] })
    const report = await f.run('apply')
    assert.equal(report.failures.length, 0)
    assert.equal(costs(report).length, 20)
    assert.equal(report.units.filter((u) => u.kind === 'jm-task').length, 17)
    assert.equal(report.mappings.length, 0)
    assert.equal(f.platform.holdCount(), 0)
    assert.equal(report.thisRun.targetsCandidate, 0)
    const rows = await Promise.all(
      costs(report).map((t) => readJmHistoryCost(f.artifacts, f.request.scope, report, t.id)),
    )
    const tasks = rows.filter((r) => r.origin === 'task')
    assert.equal(new Set(tasks.map((r) => r.taskDigest)).size, 17)
    assert.equal(new Set(tasks.map((r) => r.roundNumber)).size, 19)
    assert.equal(new Set(rows.map((r) => r.sourceDigest)).size, 20)
    assert.equal(tasks.filter((t) => t.budget.original === '600').length, 17)
    assert.equal(rows.filter((t) => t.spent.state === 'zero').length, 20)
    assert.equal(rows.flatMap((r) => r.segments).filter((s) => s.cost.state === 'zero').length, 28)
    assert.equal(rows.filter((r) => r.budget.state === 'missing').length, 1)
    assert.ok(rows.every((r) => r.budget.currency === 'unknown' && r.budget.unit === 'unknown'))
    assert.doesNotMatch(JSON.stringify([rows, report]), /private-script|private-task-/u)
    for (const command of ['apply', 'verify', 'rollback', 'report'] as const) {
      const replay = await f.run(command)
      assert.deepEqual(costs(replay), costs(report))
      for (const t of costs(replay)) await readJmHistoryCost(f.artifacts, f.request.scope, replay, t.id)
    }
  } finally {
    await f.close()
  }
})

test('跨批、切号、换空间或命名域拒绝，摘要损坏可从原件重入恢复', async () => {
  const f = await fixture()
  try {
    await f.add('task.json', { id: 't', segments: [], spent: 0 })
    const report = await f.run('apply')
    const { id } = costs(report)[0]!
    const { scope, paths } = f.request
    const read = (r: MigrationReport) => readJmHistoryCost(f.artifacts, scope, r, id)
    for (const changes of [
      { userId: 'b' },
      { workspaceId: 'b' },
      { ownerNamespace: 'b' },
      { ownerNamespaces: { jm: 'b' } },
    ]) {
      const other = { ...scope, ...changes }
      await assert.rejects(readJmHistoryCost(f.artifacts, other, report, id), /SCOPE_INVALID/u)
      await assert.rejects(
        runOriginalMigration(
          'report',
          { ...f.request, scope: other, batchId: report.batchId },
          { platform: f.platform },
        ),
        /SCOPE_CONFLICT/u,
      )
    }
    await assert.rejects(read({ ...report, batchId: 'other' }), /SCOPE_INVALID/u)
    await assert.rejects(read({ ...report, files: [] }), /SOURCE_INVALID/u)
    await assert.rejects(read({ ...report, units: [] }), /TARGET_INVALID/u)
    const digest = report.files[0]!.digest
    for (const [storage, key, error] of [
      ['sanitized', id, /DIGEST_INVALID/u],
      ['raw', digest, /SOURCE_INVALID/u],
    ] as const) {
      await writeFile(join(paths.artifactsDir, storage, key.slice(0, 2), key), '{}')
      await assert.rejects(read(report), error)
      const damaged = await f.run('verify')
      assert.equal(
        damaged.checks.some((c) => c.status === 'failed'),
        true,
        `verify must reject the corrupted ${storage} archive`,
      )
      const restored = await f.run('apply')
      assert.deepEqual(costs(restored), costs(report))
      assert.equal((await read(restored)).spent.state, 'zero')
      const checked = await f.run('verify')
      assert.equal(
        checked.checks.some((c) => c.status === 'failed'),
        false,
      )
      assert.equal(checked.checks.find((c) => c.id === 'jm_history_cost')?.actual, 1)
    }
  } finally {
    await f.close()
  }
})

test('独立归档不猜单位，异常、缺失、零逐项披露，失败重入', async () => {
  const f = await fixture()
  try {
    await f.add('archive.json', {
      budget: -1,
      budget_unit: '积分',
      spent: null,
      cost: 'private-text',
      currency: 'private-unit',
      segments: [{ cost: 0 }, { cost: 1.25, currency: 'USD', unit: 'points' }, null, {}],
    })
    const dir = join(f.request.paths.artifactsDir, 'sanitized')
    await mkdir(f.request.paths.artifactsDir, { recursive: true })
    await writeFile(dir, 'blocked')
    const failed = await f.run('apply')
    assert.equal(failed.failures.length, 1)
    assert.equal(costs(failed).length, 0)
    await rm(dir)
    const report = await f.run('apply')
    assert.equal(report.failures.length, 0)
    const detail = await readJmHistoryCost(f.artifacts, f.request.scope, report, costs(report)[0]!.id)
    assert.deepEqual(detail.budget, { original: '-1', unit: '积分', currency: 'unknown', state: 'negative' })
    assert.equal(detail.spent.state, 'missing')
    assert.equal(detail.cost.state, 'invalid')
    assert.equal(detail.segments[1]!.cost.original, '1.25')
    assert.equal(detail.segments[1]!.cost.currency, 'USD')
    const { metrics } = report.units[0]!
    assert.equal(metrics.history_cost_segment_cost_missing, 2)
    assert.equal(metrics.history_cost_invalid_segments, 1)
    assert.equal(metrics.history_cost_cost_invalid, 1)
    assert.equal(metrics.history_cost_budget_negative, 1)
    assert.equal(metrics.history_cost_segment_cost_zero, 1)
    assert.doesNotMatch(JSON.stringify([detail, report]), /private-text|private-unit/u)
  } finally {
    await f.close()
  }
})

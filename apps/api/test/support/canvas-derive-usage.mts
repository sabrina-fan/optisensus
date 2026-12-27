import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type { SimulatedExecution } from './mp-003-simulator.mts'
import type { ApiResponse } from './identity-http-client.mts'
import { assertCanvasFailure } from './canvas-http-client.mts'
import { holdExtraction, type archiveSource } from './canvas-derive-evidence.mts'

type Totals = SimulatedExecution['usageTotals']

// MP-010 returns every unit, including unused ones. The inline worker measures two.
function inlineTotals(compute: number): Totals {
  const empty = { measured: null, estimated: null, unknownCount: 0 }
  return [
    { ...empty, unit: 'provider_fee_micros', measured: 0 },
    { ...empty, unit: 'compute_ms', measured: compute },
    ...['input_tokens', 'output_tokens', 'total_tokens', 'characters', 'audio_ms'].map((unit) => ({
      ...empty,
      unit,
    })),
  ]
}

async function deriveLedger(
  t: TestContext,
  env: ApiHttpTestEnvironment,
  group: SyntheticGroup,
  projectId: string,
) {
  const { connectTaskDatabase } = (await import(
    new URL('../../dist/task-store.js', import.meta.url).href
  )) as typeof import('../../src/task-store.ts')
  const store = await connectTaskDatabase(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  t.after(() => store.disconnect())
  const { workspaceId, namespace: ownerNamespace, workbench, account } = group
  const scope = { workspaceId, ownerNamespace, workbench, projectId }
  const userId = account.userId
  const model = 'synthetic-derive'
  const unit = 'compute_ms'
  const now = new Date()
  await store.setBudgetAccount({ ...scope, userId, model, unit, now, limitAmount: 50000 })
  await store.createPricingRule({
    ...scope,
    model,
    now,
    operation: 'canvas.derive',
    taskKind: 'canvas_derive',
    terms: [{ unit, estimateAmount: 5000, multiplierNumerator: 1, multiplierDenominator: 1 }],
  })
  return async (execution: SimulatedExecution, measured: number | null, review = false) => {
    const taskId = execution.idempotencyKey
    const rows = await store.listReservations(taskId)
    assert.equal(rows.length, 1)
    const row = rows[0]!
    const settled = measured !== null
    const charge = measured ?? 0
    assert.equal(row.status, measured === null ? 'reserved' : 'settled')
    assert.equal(row.measuredQuantity, measured)
    assert.equal(row.settledAmount, charge)
    if (settled) {
      assert.equal(row.executionId, execution.executionId)
      assert.equal(row.usageId, execution.usageId)
    }
    const result = await store.budgetSummary({ ...scope, userId, taskId })
    assert.equal(result.accounts.length, 1)
    assert.equal(result.accounts[0]!.reservedAmount, settled ? 0 : 5000)
    assert.equal(result.accounts[0]!.settledAmount, charge)
    assert.equal(
      result.ledgerEntries.filter((entry) => entry.kind === 'settle').length,
      measured === null ? 0 : 1,
    )
    const events = await store.transaction((tx) => tx.listEvents(scope, taskId, 0))
    assert.equal(events.filter((e) => e.type === 'task.budget_review_required').length, review ? 1 : 0)
  }
}

function invalidTotals(): [string, Totals][] {
  const rows = inlineTotals(405)
  const compute = rows[1]!
  const unused = rows[2]!
  const change = (patch: Partial<Totals[number]>) => rows.with(1, { ...compute, ...patch })
  return [
    ['missing', rows.filter((row) => row.unit !== 'compute_ms')],
    ['unmeasured', change({ measured: null })],
    ['estimate', change({ measured: null, estimated: 405 })],
    ['unknown', change({ unknownCount: 1 })],
    ['duplicate', [...rows, compute]],
    ['duplicate-unused', [...rows, unused]],
    ['unknown-unit', [...rows, { ...compute, unit: 'unregistered' }]],
    ['fraction', change({ measured: 0.5 })],
    ['unrelated-estimate', rows.with(2, { ...unused, estimated: 3 })],
  ]
}

type DeriveHarness = {
  environment: () => ApiHttpTestEnvironment
  source: (label: string) => ReturnType<typeof archiveSource>
  request: () => Record<string, unknown>
  post: (id: string, body: Record<string, unknown>, actor: SyntheticGroup) => Promise<ApiResponse>
  restart: () => Promise<void>
}

export function registerDeriveUsageTests({ environment, source, request, post, restart }: DeriveHarness) {
  async function metered(t: TestContext, label: string) {
    const env = environment()
    const { actor, canvas, sim, versionId } = await source(label)
    const check = await deriveLedger(t, env, actor, canvas.id)
    t.after(env.platform.enableDeriveGrants(versionId))
    holdExtraction(sim, versionId, label)
    const body = request()
    const send = () => post(canvas.id, body, actor)
    assert.equal((await send()).status, 202)
    const execution = [...sim.executions.values()].find((item) => item.assetVersionId === versionId)
    assert.ok(execution)
    await check(execution, null)
    await sim.completeUploaded(execution.executionId)
    return { sim, execution, send, check }
  }

  for (const compute of [405, 0]) {
    test(`IC-003 七项用量保留实测 ${compute}，并发恢复与重启重放只结算一次`, async (t) => {
      const { sim, execution, send, check } = await metered(t, 'meters' + compute)
      sim.setUsageTotals(execution.executionId, inlineTotals(compute))
      const replies = await Promise.all([send(), send()])
      assert.ok(replies.every((r) => [200, 202].includes(r.status)))
      const done = replies.find((r) => r.status === 200)
      assert.ok(done)
      await check(execution, compute)
      await restart()
      assert.deepEqual((await send()).body, done.body)
      await check(execution, compute)
      assert.equal(sim.submissionsFor(execution.idempotencyKey).length, 1)
    })
  }

  for (const [label, totals] of invalidTotals()) {
    test(`IC-003 异常用量 ${label} 保留预留与待核事件，重放不清零`, async (t) => {
      const { sim, execution, send, check } = await metered(t, label)
      sim.setUsageTotals(execution.executionId, totals)
      const first = await send()
      assert.equal(first.status, 200)
      assert.deepEqual((await send()).body, first.body)
      await check(execution, null, true)
    })
  }

  test('IC-003 待结算或错单不可扣费，恢复原单后才结算', async (t) => {
    const { sim, execution, send, check } = await metered(t, 'mismatch')
    sim.setUsageTotals(execution.executionId, inlineTotals(405))
    execution.usageState = 'reserved'
    assert.equal((await send()).status, 202)
    await check(execution, null)
    execution.usageState = 'settled'
    const usageId = execution.usageId
    execution.usageId = 'wrong-order'
    assertCanvasFailure(await send(), 502, 'CANVAS_DERIVE_OUTPUT_INVALID')
    await check(execution, null)
    execution.usageId = usageId
    assert.equal((await send()).status, 200)
    await check(execution, 405)
  })
}

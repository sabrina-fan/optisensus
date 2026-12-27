import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { connectGeneratedClient } from '@optisensus/database'
import type { BudgetUnit, MediaOrder, Progress, Step } from '../src/canvas-assistant/hypit-ledger.ts'
import type { RunInput } from '../src/canvas-assistant/hypit-runtime.ts'
import { activeHarness, useBudgetHarness, FEE, COMPUTE } from './support/budgeted-call-http-fixtures.mts'
import { mediaSource, context, runOutput, syntheticLedger } from './support/ica-hypit-media.mts'

const { reserveHypitBudget, loadHypitUnits, applyHypitBudget } = (await import(
  new URL('../dist/budget-hypit.js', import.meta.url).href
)) as typeof import('../src/budget-hypit.ts')
const { connectTaskDatabase } = (await import(
  new URL('../dist/task-store.js', import.meta.url).href
)) as typeof import('../src/task-store.ts')

useBudgetHarness()
const now = new Date()
const empty: Progress = { jobs: [], pages: [] }
const units = [COMPUTE, FEE] as const

async function fixture(t: TestContext, maxJobs: number, limit = 10000) {
  const url = activeHarness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!
  const store = await connectTaskDatabase(url)
  t.after(() => store.disconnect())
  const connect = async () => {
    const db = await connectGeneratedClient('business', url)
    t.after(() => db.$disconnect())
    return db
  }
  const db = await connect()
  const { workspaceId, namespace, account } = (await activeHarness.newScenario('ic')).group
  const order: MediaOrder = {
    ...mediaSource,
    workspaceId,
    ownerNamespace: namespace,
    userId: account.userId,
    action: maxJobs === 1 ? 'cut' : 'tiles',
    fingerprint: workspaceId,
    maxJobs,
    maxPages: 20,
  }
  const { ownerNamespace, workbench, userId } = order
  const scope = { workspaceId, ownerNamespace, workbench, model: 'synthetic-media' }
  const accounts = async () => {
    for (const unit of units)
      await store.setBudgetAccount({ ...scope, userId, unit, limitAmount: unit === FEE ? limit : 10000, now })
  }
  const price = async (terms: readonly BudgetUnit[] = units, estimateAmount = 10) =>
    store.createPricingRule({
      ...scope,
      taskKind: 'hypit_media',
      operation: maxJobs === 1 ? 'media.trim' : 'media.frame',
      now,
      terms: terms.map((unit) => ({
        unit,
        estimateAmount,
        multiplierNumerator: 3,
        multiplierDenominator: 2,
      })),
    })
  const reserve = (id = workspaceId) => db.$transaction((tx) => reserveHypitBudget(tx, id, order, now))
  const apply = (next: Progress, terminal = true, previous = empty) =>
    db.$transaction((tx) => applyHypitBudget(tx, workspaceId, order, previous, next, terminal, now))
  const summary = () => store.budgetSummary({ ...scope, userId })
  const balances = async () =>
    (await summary()).accounts.map((row) => [row.reservedAmount, row.settledAmount])
  const rows = async () =>
    (await summary()).reservations.toSorted(
      (a, b) => a.taskId.localeCompare(b.taskId) || a.unit.localeCompare(b.unit),
    )
  const entries = async (kind: string) =>
    (await summary()).ledgerEntries.filter((row) => row.kind === kind).length
  return { accounts, price, reserve, apply, balances, rows, entries, connect, order }
}

test('400 次抽帧按双单位一次预留，空批次终止只释放一次，不按本地页收费', async (t) => {
  const f = await fixture(t, 400)
  await f.accounts()
  await f.price()
  const start = performance.now()
  assert.deepEqual(await f.reserve(), units)
  const reserved = performance.now()
  assert.deepEqual(await f.balances(), [
    [4000, 0],
    [4000, 0],
  ])
  assert.equal(new Set((await f.rows()).map((r) => r.taskId)).size, 400)
  assert.equal(await f.entries('reserve'), 800)
  const stop = performance.now()
  await f.apply(empty)
  t.diagnostic(
    '400 slots reserve/release ms ' +
      Math.round(reserved - start) +
      '/' +
      Math.round(performance.now() - stop),
  )
  await f.apply(empty)
  assert.equal(await f.entries('release'), 800)
  assert.equal(await f.entries('settle'), 0)
  assert.deepEqual(await f.balances(), [
    [0, 0],
    [0, 0],
  ])
})

function success(key: string, compute: number, fee: number): Step {
  return {
    key,
    status: 'succeeded',
    executionId: 'exec-' + key,
    usageId: 'use-' + key,
    usage: { state: 'settled', quantity: 1, measured: { [COMPUTE]: compute, [FEE]: fee } },
  }
}

test('批量逐单按倍率向上取整，零实耗照实登记，后续失败和终态重放不重复结算', async (t) => {
  const f = await fixture(t, 5)
  await f.accounts()
  await f.price()
  await f.reserve()
  const first = { jobs: [success('a', 3, 1)], pages: [] }
  await f.apply(first, false)
  assert.deepEqual(await f.balances(), [
    [40, 5],
    [40, 2],
  ])
  const failed: Step = {
    key: 'c',
    status: 'failed',
    executionId: 'exec-c',
    usageId: 'use-c',
    usage: { state: 'released', quantity: 0 },
  }
  const next = {
    jobs: [...first.jobs, success('b', 0, 0), failed],
    pages: [],
    failure: 'media_execution_failed',
  }
  await f.apply(next, true, first)
  await f.apply(next)
  await f.apply(next, true, next)
  assert.deepEqual(await f.balances(), [
    [0, 5],
    [0, 2],
  ])
  assert.equal(await f.entries('settle'), 4)
  assert.equal(await f.entries('release'), 6)
  const charged = (await f.rows()).filter((r) => r.status === 'settled')
  assert.deepEqual(
    charged.map((r) => [r.executionId, r.usageId, r.measuredQuantity]),
    [
      ['exec-a', 'use-a', 3],
      ['exec-a', 'use-a', 1],
      ['exec-b', 'use-b', 0],
      ['exec-b', 'use-b', 0],
    ],
  )
})

test('仅明确拒单的未取号末步可退，缺实耗、已取号和此前未知步骤仍保留', async (t) => {
  const f = await fixture(t, 5)
  await f.accounts()
  await f.price()
  await f.reserve()
  const partial = success('partial', 2, 2)
  delete partial.usage?.measured?.[FEE]
  const pending = {
    jobs: [
      { key: 'unknown' },
      partial,
      { key: 'accepted', executionId: 'exec' },
      { key: 'last', writeId: 'write' },
    ],
    pages: [],
  }
  const refused = { ...pending, failure: 'media_submit_rejected' }
  await f.apply(refused, false)
  assert.equal(await f.entries('release'), 0)
  await f.apply({ ...pending, failure: 'media_output_invalid' })
  assert.deepEqual(await f.balances(), [
    [40, 0],
    [40, 0],
  ])
  await f.apply({
    ...refused,
    jobs: [...pending.jobs.slice(0, -1), { key: 'last', executionId: 'accepted' }],
  })
  assert.equal(await f.entries('release'), 2)
  await f.apply(refused, true, pending)
  assert.deepEqual(await f.balances(), [
    [30, 0],
    [30, 0],
  ])
  assert.equal(await f.entries('settle'), 0)
  assert.equal(await f.entries('release'), 4)
})

test('并发两批仅容一批，另一批不能残留首账户占用或流水', async (t) => {
  const f = await fixture(t, 3, 30)
  await f.accounts()
  await f.price()
  const results = await Promise.allSettled([f.reserve('left'), f.reserve('right')])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const failure = results.find((r) => r.status === 'rejected')
  const reason: unknown = failure?.reason
  assert.ok(reason instanceof Error && reason.name === 'TaskError' && 'code' in reason)
  assert.equal(reason.code, 'BUDGET_EXCEEDED')
  assert.deepEqual(await f.balances(), [
    [30, 0],
    [30, 0],
  ])
  assert.equal((await f.rows()).length, 6)
  assert.equal(await f.entries('reserve'), 6)
})

test('单项可预留但乘以 400 超出安全整数时整笔拒绝', async (t) => {
  const f = await fixture(t, 400, Number.MAX_SAFE_INTEGER)
  await f.accounts()
  await f.price([FEE], Math.floor(Number.MAX_SAFE_INTEGER / 400) + 1)
  await assert.rejects(f.reserve(), { name: 'TaskError', code: 'BUDGET_EXCEEDED' })
  assert.deepEqual(await f.balances(), [
    [0, 0],
    [0, 0],
  ])
  assert.equal(await f.entries('reserve'), 0)
  assert.deepEqual(await f.rows(), [])
})

test('实耗超额回滚同事务的尾部释放、首单位扣费和结算流水', async (t) => {
  const f = await fixture(t, 2, 20)
  await f.accounts()
  await f.price()
  await f.reserve()
  await assert.rejects(f.apply({ jobs: [success('expensive', 1, 14)], pages: [] }), {
    name: 'TaskError',
    code: 'BUDGET_EXCEEDED',
  })
  assert.deepEqual(await f.balances(), [
    [20, 0],
    [20, 0],
  ])
  assert.equal(await f.entries('settle'), 0)
  assert.equal(await f.entries('release'), 0)
  assert.ok((await f.rows()).every((r) => r.status === 'reserved'))
})

test('未配置默认阻断，只有显式 allow 且无账户可跳过，已有账户缺报价仍拒绝', async (t) => {
  const f = await fixture(t, 1)
  const key = 'OPTISENSUS_BUDGET_UNCONFIGURED_MODE'
  const saved = process.env[key]
  try {
    delete process.env[key]
    await assert.rejects(f.reserve(), { code: 'BUDGET_ACCOUNT_MISSING' })
    process.env[key] = 'allow'
    assert.deepEqual(await f.reserve(), [])
    await f.accounts()
    await assert.rejects(f.reserve(), { code: 'PRICING_RULE_MISSING' })
  } finally {
    if (saved === undefined) delete process.env[key]
    else process.env[key] = saved
  }
})

function trimRuntime({ ownerNamespace, userId }: MediaOrder) {
  const ids = { executionId: 'trim-exec', usageId: 'trim-use', assetVersionId: 'original' }
  const usage = { ...ids, state: 'settled', quantity: 1 }
  const totals = [
    FEE,
    COMPUTE,
    'input_tokens',
    'output_tokens',
    'total_tokens',
    'characters',
    'audio_ms',
  ].map((unit, i) => ({
    unit,
    measured: [0, 7, 100, 50, 150, null, null][i],
    estimated: null,
    unknownCount: 0,
  }))
  const grant = {
    url: 'https://invalid.test/temporary',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  }
  return {
    caller: { ownerNamespace, actorId: userId },
    context: { ...context, namespace: ownerNamespace, actorId: userId },
    assets: {
      issueReadGrant: async () => ({ ...grant, method: 'GET', purpose: 'transfer', versionId: 'original' }),
      createWriteGrant: async (_: unknown, input: object) => ({
        ...grant,
        ...input,
        method: 'PUT',
        writeId: 'write',
      }),
    },
    media: {
      submitJob: async () => ({ kind: 'accepted', executionId: ids.executionId }),
      getExecutionV3: async () => ({ kind: 'found', execution: { ...ids, status: 'succeeded' } }),
      getUsageV3: async () => ({ kind: 'found', usage }),
      getUsageDetail: async () => ({ kind: 'found', detail: { ...usage, totals } }),
    },
  }
}

test('剪辑重连后按预留的旧双单位过滤七项实耗，输出损坏仍按原执行收费', async (t) => {
  const f = await fixture(t, 1)
  await f.accounts()
  await f.price()
  await f.reserve()
  await f.price([FEE])
  const db = await f.connect()
  const { order } = f
  const requiredUnits = await db.$transaction((tx) => loadHypitUnits(tx, order.workspaceId, order))
  assert.deepEqual(requiredUnits, units)
  await assert.rejects(
    db.$transaction((tx) => loadHypitUnits(tx, order.workspaceId, { ...order, userId: 'foreign' })),
    { code: 'RESERVATION_NOT_FOUND' },
  )
  const { ledger, progress } = syntheticLedger(order)
  const claim = ledger.claim.bind(ledger)
  ledger.claim = async (o) => ({ ...(await claim(o)), requiredUnits })
  const save = ledger.save.bind(ledger)
  ledger.save = async (lease, next, state) => {
    await db.$transaction((tx) =>
      applyHypitBudget(tx, order.workspaceId, order, progress(), next, state === 'failed', now),
    )
    await save(lease, next, state)
  }
  const result = await runOutput({
    order,
    ledger,
    authorize: async () => {},
    runtime: trimRuntime(order),
    plan: { action: 'cut', nodeId: 'n', startMs: 0, endMs: 500, maxJobs: 1, maxPages: 1 },
  } as unknown as RunInput)
  assert.equal(result.status, 'failed')
  assert.deepEqual(progress().jobs[0]?.usage?.measured, { compute_ms: 7, provider_fee_micros: 0 })
  assert.deepEqual(await f.balances(), [
    [0, 11],
    [0, 0],
  ])
  assert.equal(await f.entries('settle'), 2)
  assert.ok((await f.rows()).every((r) => r.executionId === 'trim-exec' && r.usageId === 'trim-use'))
})

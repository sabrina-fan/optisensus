import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { connectGeneratedClient } from '@optisensus/database'
import { activeHarness, useBudgetHarness, COMPUTE, FEE } from './support/budgeted-call-http-fixtures.mts'
import type { HypitLedger, MediaOrder, Progress, Step } from '../src/canvas-assistant/hypit-ledger.ts'

useBudgetHarness()

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
async function fixture(t: TestContext, action: 'cut' | 'tiles' = 'cut') {
  const { connectAssetStore } = (await import(
    new URL('../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../src/asset-store.ts')
  const url = activeHarness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!
  const open = async () => {
    const store = await connectAssetStore(url)
    t.after(() => store.disconnect())
    assert.ok(store.hypitMedia, '资产域必须提供助手媒体账本')
    return store.hypitMedia
  }
  const { workspaceId, namespace, account } = (await activeHarness.newScenario('ic')).group
  const key = {
    workspaceId,
    ownerNamespace: namespace,
    workbench: 'ic',
    userId: account.userId,
    canvasId: randomUUID(),
    jobId: 'media-' + digest(randomUUID()),
  } as const
  const order: MediaOrder = {
    ...key,
    action,
    projectId: randomUUID(),
    nodeId: 'video1',
    grantId: 'grant1',
    grantRevision: 1,
    profileKey: 'assistant',
    assetId: randomUUID(),
    versionId: randomUUID(),
    sha256: digest('video'),
    byteSize: 42,
    expectedVersion: 2,
    fingerprint: digest(randomUUID()),
    maxJobs: action === 'tiles' ? 4 : 1,
    maxPages: 1,
  }
  return { open, order, key, url }
}

function permit(t: TestContext, free = true) {
  const env = {
    OPTISENSUS_HYPIT_LICENSE: 'internal-synthetic',
    OPTISENSUS_HYPIT_PRICE: 'internal-no-charge',
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_API_HOST: '127.0.0.1',
    TC_PLATFORM_BASE_URL: 'http://127.0.0.1:32150',
    OPTISENSUS_BUDGET_UNCONFIGURED_MODE: free ? 'allow' : 'deny',
  }
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key]
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
    process.env[key] = value
  }
}
function step(order: MediaOrder, index = 0): Step {
  const point =
    order.action === 'tiles' ? { pts: index, timeBaseNumerator: 1, timeBaseDenominator: 25 } : undefined
  return {
    key: 'hypit-' + digest([order.jobId, order.fingerprint, index, point]),
    ...(point ? { point } : {}),
    writeId: randomUUID(),
  }
}
async function acquire(store: HypitLedger, order: MediaOrder) {
  const result = await store.claim(order)
  assert.equal(result.kind, 'leased')
  return result
}
function clip(j: Step): Progress {
  return {
    jobs: [
      {
        ...j,
        status: 'succeeded',
        executionId: randomUUID(),
        usageId: randomUUID(),
        usage: { state: 'settled', quantity: 1 },
      },
    ],
    duration: { durationPts: 25, timeBaseNumerator: 1, timeBaseDenominator: 25 },
    pages: [
      {
        versionId: randomUUID(),
        sha256: digest('clip'),
        byteSize: 100,
        contentType: 'video/mp4',
        width: 80,
        height: 48,
        indexes: [],
      },
    ],
  }
}

test('IC-013 助手决策双实例竞争只有一份租约，重开沿用执行，旧写入与异参无效', async (t) => {
  permit(t)
  const { open, key, order } = await fixture(t)
  const a = await open(),
    b = await open()
  const pair = await Promise.all([a.claim(order), b.claim(order)])
  assert.deepEqual(pair.map((x) => x.kind).sort(), ['busy', 'leased'])
  const first = pair.find((x) => x.kind === 'leased')!
  assert.equal((await a.claim({ ...order, versionId: randomUUID() })).kind, 'conflict')
  const pending = { jobs: [step(order)], pages: [] }
  await a.save(first.lease, pending, 'pending')
  const restart = await open()
  const next = await acquire(restart, order)
  assert.notEqual(next.lease.fence, first.lease.fence)
  assert.deepEqual(next.progress, pending)
  await assert.rejects(a.save(first.lease, pending, 'running'))
  const output = clip(pending.jobs[0]!)
  await restart.save(next.lease, output, 'succeeded')
  await assert.rejects(b.save(next.lease, pending, 'pending'))
  assert.deepEqual(await b.claim(order), {
    kind: 'done',
    run: { order, state: 'succeeded', progress: output },
  })
  for (const field of ['userId', 'ownerNamespace', 'canvasId', 'workspaceId', 'jobId']) {
    assert.equal(await b.read({ ...key, [field]: randomUUID() }), null)
  }
  assert.deepEqual(await b.read(key), { order, state: 'succeeded', progress: output })
})

test('IC-013 未核价、无许可、非本机目标都不能占用决策，未知字段及回执倒退全部回滚', async (t) => {
  permit(t)
  const { open, key, order } = await fixture(t)
  const a = await open()
  for (const k of [
    'OPTISENSUS_HYPIT_LICENSE',
    'OPTISENSUS_HYPIT_PRICE',
    'TC_PLATFORM_BASE_URL',
    'OPTISENSUS_SERVICE_JWT_ENVIRONMENT',
  ]) {
    const prev = process.env[k]
    process.env[k] = 'unknown'
    assert.equal((await a.claim(order)).kind, 'blocked')
    assert.equal(await a.read(key), null)
    process.env[k] = prev
  }
  const { lease } = await acquire(a, order)
  const job = step(order)
  const saved = { jobs: [{ ...job, executionId: randomUUID() }], pages: [] }
  await a.save(lease, saved, 'running')
  const nullUsage = structuredClone(saved)
  Reflect.set(nullUsage.jobs[0]!, 'usage', null)
  const nullDuration = structuredClone(saved)
  Reflect.set(nullDuration, 'duration', null)
  const illegal = [
    { jobs: [job], pages: [] },
    { jobs: [{ ...saved.jobs[0]!, executionId: randomUUID() }], pages: [] },
    { jobs: [{ ...saved.jobs[0]!, url: 'https://invalid.test/' }], pages: [] },
    { ...saved, prompt: 'synthetic' },
    nullUsage,
    nullDuration,
    { ...saved, pages: clip(job).pages },
    { jobs: [...saved.jobs, job], pages: [] },
  ]
  for (const data of illegal) await assert.rejects(a.save(lease, data, 'running'))
  await assert.rejects(a.save(lease, saved, 'succeeded'))
  assert.deepEqual((await a.read(key))?.progress, saved)
})

test('IC-013 数据库判定过期，旧持有者立即失效，过保留期后不发布且不得换单', async (t) => {
  permit(t)
  const { open, key, order, url } = await fixture(t)
  const a = await open()
  const db = await connectGeneratedClient('business', url)
  t.after(() => db.$disconnect())
  const first = await acquire(a, order)
  const live = { jobs: [{ ...step(order), executionId: randomUUID() }], pages: [] }
  await a.save(first.lease, live, 'running')
  const stale = new Date('2020-01-02T00:00:00Z')
  const expired = await db.hypitMediaRun.updateMany({ where: key, data: { leaseUntil: stale } })
  assert.equal(expired.count, 1)
  await assert.rejects(a.save(first.lease, live, 'pending'))
  const second = await acquire(await open(), order)
  assert.notEqual(first.lease.fence, second.lease.fence)
  assert.deepEqual(second.progress, live)
  await assert.rejects(a.save(first.lease, live, 'running'))
  await db.hypitMediaRun.updateMany({ where: key, data: { createdAt: new Date(0), expiresAt: stale } })
  assert.equal(await a.read(key), null)
  assert.equal((await a.claim(order)).kind, 'blocked')
  await assert.rejects(a.save(second.lease, live, 'pending'))
  assert.equal(await db.hypitMediaRun.count({ where: key }), 1)
})

test('IC-013 已有原单与用量不允许跨决策认领，失败回滚不能污染下一次查单', async (t) => {
  permit(t)
  const { open, key, order } = await fixture(t)
  const store = await open()
  const first = await acquire(store, order)
  const done = clip(step(order))
  await store.save(first.lease, done, 'succeeded')
  const other = { ...order, jobId: 'media-' + digest(randomUUID()) }
  const next = await acquire(store, other)
  const output = clip(step(other))
  const job = output.jobs[0]!
  for (const field of ['executionId', 'usageId'] as const) {
    const fake = { ...output, jobs: [{ ...job, [field]: done.jobs[0]![field] }] }
    await assert.rejects(store.save(next.lease, fake, 'succeeded'))
    const { order: held, progress } = (await store.read(next.lease.key))!
    assert.deepEqual(held, other)
    assert.deepEqual(progress, { jobs: [], pages: [] })
  }
  await store.save(next.lease, output, 'succeeded')
  assert.deepEqual((await store.read(key))?.progress, done)
})

function frame(order: MediaOrder, n: number): Step {
  return {
    ...step(order, n),
    status: 'succeeded',
    executionId: randomUUID(),
    usageId: randomUUID(),
    usage: { state: 'settled', quantity: 1, measured: { compute_ms: n + 1 } },
    hit: { frameNumber: n, pts: 100 + n, endPts: 101 + n },
    image: {
      versionId: randomUUID(),
      sha256: digest(n),
      byteSize: 90,
      contentType: 'image/jpeg',
      width: 120,
      height: 90,
    },
  }
}
test('IC-013 按原执行记录追加宫格，保留重复格，跨页或错序回执不能替换已确认结果', async (t) => {
  permit(t)
  const { open, key, order } = await fixture(t, 'tiles')
  const ledger = await open()
  const first = await acquire(ledger, order)
  const clock = {
    firstPts: 100,
    durationPts: 25,
    timeBaseNumerator: 1,
    timeBaseDenominator: 25,
    endConfirmed: true,
  }
  const pending: Progress = { jobs: [frame(order, 0)], clock, pages: [] }
  await ledger.save(first.lease, pending, 'pending')
  const second = await acquire(await open(), order)
  const next = { ...second.progress, jobs: [...second.progress.jobs, frame(order, 1)] }
  await ledger.save(second.lease, next, 'running')
  const page = {
    versionId: randomUUID(),
    sha256: digest('page'),
    byteSize: 128,
    contentType: 'image/jpeg' as const,
    width: 512,
    height: 120,
    indexes: [0, 0, 1],
  }
  const result = { ...next, pages: [page], truncated: false }
  for (const bad of [
    { ...result, jobs: result.jobs.toReversed() },
    { ...result, pages: [{ ...page, indexes: [3] }] },
    { ...result, pages: [{ ...page, transfer: 'synthetic' }] },
    { ...result, pages: [page, page] },
    { ...result, clock: { ...clock, firstPts: 0 } },
  ])
    await assert.rejects(ledger.save(second.lease, bad, 'succeeded'))
  await ledger.save(second.lease, result, 'succeeded')
  assert.deepEqual(await ledger.read(key), { state: 'succeeded', order, progress: result })
})

async function priced(t: TestContext) {
  permit(t, false)
  const { open, order, key, url } = await fixture(t)
  const ledger = await open()
  const { connectTaskDatabase } = (await import(
    new URL('../dist/task-store.js', import.meta.url).href
  )) as typeof import('../src/task-store.ts')
  const store = await connectTaskDatabase(url)
  t.after(() => store.disconnect())
  const { workspaceId, ownerNamespace, workbench, userId } = order
  const scope = { workspaceId, ownerNamespace, workbench, userId, model: 'synthetic-media' }
  const now = new Date()
  const balances = async () =>
    (await store.budgetSummary(scope)).accounts.map((row) => [row.reservedAmount, row.settledAmount])
  const units = [COMPUTE, FEE] as const
  assert.equal((await ledger.claim(order)).kind, 'blocked')
  for (const unit of units) await store.setBudgetAccount({ ...scope, unit, limitAmount: 10, now })
  assert.equal((await ledger.claim(order)).kind, 'blocked')
  assert.equal(await ledger.read(key), null)
  await store.createPricingRule({
    ...scope,
    taskKind: 'hypit_media',
    operation: 'media.trim',
    now,
    terms: units.map((unit) => ({
      unit,
      estimateAmount: 10,
      multiplierNumerator: 1,
      multiplierDenominator: 1,
    })),
  })
  const first = await acquire(ledger, order)
  assert.deepEqual(first.requiredUnits, units)
  assert.deepEqual(await balances(), [
    [10, 0],
    [10, 0],
  ])
  return { ledger, open, key, order, balances, first }
}

test('IC-013 实耗缺一单位保留全部预算，原决策重开后按实耗结算一次，零费用可确认', async (t) => {
  const { ledger, open, key, order, balances, first } = await priced(t)
  const completed = clip(step(order))
  const job = completed.jobs[0]!
  const { usage, ...known } = job
  const pending = { jobs: [known], pages: [] }
  await ledger.save(first.lease, pending, 'pending')
  const restart = await open()
  const resumed = await acquire(restart, order)
  assert.deepEqual(resumed.requiredUnits, [COMPUTE, FEE])
  assert.deepEqual(resumed.progress, pending)
  assert.ok(usage)
  for (const measured of [{}, { compute_ms: 3 }, { provider_fee_micros: 0 }]) {
    job.usage = { ...usage, measured }
    await assert.rejects(restart.save(resumed.lease, completed, 'succeeded'))
    assert.deepEqual((await ledger.read(key))?.progress, pending)
    assert.deepEqual(await balances(), [
      [10, 0],
      [10, 0],
    ])
  }
  job.usage = { ...usage, measured: { compute_ms: 3, provider_fee_micros: 0 } }
  await restart.save(resumed.lease, { jobs: [job], pages: [] }, 'running')
  await restart.save(resumed.lease, completed, 'succeeded')
  assert.equal((await ledger.claim(order)).kind, 'done')
  assert.deepEqual(await balances(), [
    [0, 3],
    [0, 0],
  ])
})

test('IC-013 仅明确拒单或原单取消且用量释放才解冻，未知受理不能伪装失败', async (t) => {
  const { ledger, order, balances, first } = await priced(t)
  const submitted = { jobs: [step(order)], pages: [] }
  await ledger.save(first.lease, submitted, 'running')
  await assert.rejects(
    ledger.save(first.lease, { ...submitted, failure: 'media_execution_failed' }, 'failed'),
  )
  assert.deepEqual(await balances(), [
    [10, 0],
    [10, 0],
  ])
  await ledger.save(first.lease, { ...submitted, failure: 'media_submit_rejected' }, 'failed')
  assert.deepEqual(await balances(), [
    [0, 0],
    [0, 0],
  ])
  const second = { ...order, jobId: 'media-' + digest(randomUUID()) }
  const { lease } = await acquire(ledger, second)
  const job = {
    ...step(second),
    executionId: randomUUID(),
    usageId: randomUUID(),
    status: 'cancelled' as const,
  }
  const cancelled = { jobs: [job], pages: [], failure: 'media_execution_cancelled' }
  await ledger.save(lease, { jobs: [job], pages: [] }, 'running')
  await assert.rejects(ledger.save(lease, cancelled, 'failed'))
  assert.deepEqual(await balances(), [
    [10, 0],
    [10, 0],
  ])
  const confirmed = { ...job, usage: { state: 'released', quantity: 0 } }
  await ledger.save(lease, { ...cancelled, jobs: [confirmed] }, 'failed')
  assert.equal((await ledger.claim(second)).kind, 'done')
  assert.deepEqual(await balances(), [
    [0, 0],
    [0, 0],
  ])
})

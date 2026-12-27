import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { activeHarness, useBudgetHarness, COMPUTE } from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

async function fixture(t: TestContext) {
  const { connectTaskDatabase } = (await import(
    new URL('../dist/task-store.js', import.meta.url).href
  )) as typeof import('../src/task-store.ts')
  const open = async () => {
    const store = await connectTaskDatabase(activeHarness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
    t.after(() => store.disconnect())
    return store
  }
  const store = await open()
  const { workspaceId, namespace, workbench, account } = (await activeHarness.newScenario('ic')).group
  const scope = { workspaceId, ownerNamespace: namespace, workbench, projectId: randomUUID() }
  const userId = account.userId
  assert.equal(typeof store.createCanvasDerive, 'function')
  const derive = (await import(
    new URL('../dist/task-store-derive.js', import.meta.url).href
  )) as typeof import('../src/task-store-derive.ts')
  const now = new Date()
  const model = 'synthetic-derive'
  const requestJson = {
    expectedVersion: 1,
    sourceNodeId: 'video',
    operation: 'video-trim',
    startMs: 500,
    endMs: 1500,
  }
  const identity = { scope, userId, requestJson }
  const input = {
    ...identity,
    now,
    taskId: randomUUID(),
    traceId: randomUUID(),
    intentKey: randomUUID(),
    digest: derive.canvasDeriveDigest(identity),
    source: {
      assetId: 'asset',
      versionId: 'version',
      sha256: 'a'.repeat(64),
      byteSize: 42,
      objectVersion: 'o1',
    },
  }
  const accountFor = async (limitAmount: number) =>
    store.setBudgetAccount({ ...scope, userId, model, now, unit: COMPUTE, limitAmount })
  await accountFor(10)
  const price = async () =>
    store.createPricingRule({
      ...scope,
      operation: 'canvas.derive',
      taskKind: 'canvas_derive',
      model,
      now,
      terms: [{ unit: COMPUTE, estimateAmount: 7, multiplierNumerator: 1, multiplierDenominator: 1 }],
    })
  return { store, scope, userId, open, input, price, accountFor, ...derive }
}

type Store = import('../src/task-store.ts').TaskStore
async function lease(store: Store, id: string) {
  const task = await store.claimTaskLease(id, randomUUID(), new Date(), new Date(Date.now() + 60000))
  assert.ok(task)
  return task
}

async function isolated(store: Store, scope: import('../src/task-records.ts').TaskScope, id: string) {
  const { requireTask } = (await import(
    new URL('../dist/task-service-shared.js', import.meta.url).href
  )) as typeof import('../src/task-service-shared.ts')
  const { isTaskActionable } = (await import(
    new URL('../dist/task-worker-policy.js', import.meta.url).href
  )) as typeof import('../src/task-worker-policy.ts')
  const record = await store.findTask(scope, id)
  assert.ok(record)
  assert.equal(isTaskActionable({ ...record, status: 'running' }, [], new Date()), false)
  assert.deepEqual(await store.listOutbox(id), [])
  assert.deepEqual(await store.listTasks(scope), [])
  await assert.rejects(requireTask(store, scope, id), { code: 'TASK_NOT_FOUND' })
  const rows = await store.listWorkerCandidates({ now: new Date(), limit: 100, eligible: () => true })
  assert.ok(!rows.some((r) => r.id === id))
}

test('IC-003 同意图竞争只受理预留一次，异用户、改参、改源不回放，禁止跨画布和通用派发', async (t) => {
  const { store, scope, price, input, canvasDeriveDigest } = await fixture(t)
  await assert.rejects(store.createCanvasDerive(input), { code: 'PRICING_RULE_MISSING' })
  assert.equal(await store.findIntent(scope, 'canvas.derive', input.intentKey), null)
  await price()
  const results = await Promise.all(
    Array.from({ length: 5 }, () => store.createCanvasDerive({ ...input, taskId: randomUUID() })),
  )
  assert.equal(results.filter((r) => r.kind === 'created').length, 1)
  assert.equal(results.filter((r) => r.kind === 'replayed').length, 4)
  const id = await store.findIntent(scope, 'canvas.derive', input.intentKey)
  assert.ok(id)
  assert.ok(results.every((r) => r.kind !== 'conflict' && r.task.id === id))
  const task = await store.findTask(scope, id)
  assert.equal(task?.operation, 'canvas.derive')
  assert.deepEqual(task?.requestJson, input.requestJson)
  for (const change of [
    { projectId: 'other' },
    { workspaceId: 'other' },
    { ownerNamespace: 'other' },
    { workbench: 'jm' },
  ]) {
    assert.equal(await store.findTask({ ...scope, ...change }, id), null)
  }
  for (const patch of [
    { source: { ...input.source, sha256: 'b'.repeat(64) } },
    { userId: 'other' },
    { requestJson: { ...input.requestJson, endMs: 2000 } },
  ]) {
    const next = { ...input, ...patch }
    assert.deepEqual(await store.createCanvasDerive({ ...next, digest: canvasDeriveDigest(next) }), {
      kind: 'conflict',
    })
  }
  const unsafe = { ...input.requestJson, grant: 'forbidden' }
  await assert.rejects(store.createCanvasDerive({ ...input, requestJson: unsafe }), { code: 'INVALID_INPUT' })
  await assert.rejects(store.createCanvasDerive({ ...input, digest: 'f'.repeat(64) }), {
    code: 'INVALID_INPUT',
  })
  await isolated(store, scope, id)
  assert.equal((await store.listReservations(id)).length, 1)
  const intentKey = randomUUID()
  await assert.rejects(store.createCanvasDerive({ ...input, intentKey }), { code: 'BUDGET_EXCEEDED' })
  assert.equal(await store.findIntent(scope, 'canvas.derive', intentKey), null)
  assert.equal(await store.findTask(scope, input.taskId), null)
})

test('IC-003 音视频不足 500 毫秒时不建任务、不预留，恰好 500 毫秒仍可受理', async (t) => {
  const { store, scope, input, price, canvasDeriveDigest } = await fixture(t)
  await price()
  const submit = (operation: string, endMs: number) => {
    const next = { ...input, requestJson: { ...input.requestJson, operation, endMs } }
    return store.createCanvasDerive({ ...next, digest: canvasDeriveDigest(next) })
  }
  for (const operation of ['audio-trim', 'video-trim']) {
    await assert.rejects(async () => submit(operation, 999), { code: 'INVALID_INPUT' })
    assert.equal(await store.findIntent(scope, 'canvas.derive', input.intentKey), null)
    assert.deepEqual(await store.listReservations(input.taskId), [])
  }
  await submit('audio-trim', 1000)
  assert.equal((await store.listReservations(input.taskId)).length, 1)
})

test('IC-003 原单重连，未知保留，旧租约失效，缺少明细隔离，串单拒绝，竞争补结一次', async (t) => {
  const { store, open, input, scope, price, claimCanvasDerive } = await fixture(t)
  await price()
  await store.createCanvasDerive(input)
  const id = input.taskId
  const task = await lease(store, id)
  const unknown = await store.transaction((tx) =>
    claimCanvasDerive(
      tx,
      task,
      { status: 'awaiting_verification', submissionUnknown: true, outputJson: { writeId: 'write-1' } },
      new Date(),
    ),
  )
  assert.ok(unknown)
  await store.releaseTaskLease(id, task.leaseOwner!, task.leaseToken)
  await store.disconnect()
  const next = await open()
  const replay = await next.createCanvasDerive({ ...input, taskId: randomUUID() })
  assert.equal(replay.kind, 'replayed')
  assert.equal((await next.listReservations(id))[0]?.status, 'reserved')
  await isolated(next, scope, id)
  const current = await lease(next, id)
  assert.deepEqual(current.outputJson, { writeId: 'write-1' })
  assert.equal(await next.transaction((tx) => claimCanvasDerive(tx, unknown, {}, new Date())), null)
  const receipt = { usageId: 'use-a', executionId: 'exec-a' }
  const done = await next.transaction((tx) =>
    claimCanvasDerive(
      tx,
      current,
      { ...receipt, status: 'succeeded', submissionUnknown: false, terminalAt: new Date() },
      new Date(),
    ),
  )
  assert.ok(done)
  assert.equal((await next.listReservations(id))[0]?.status, 'reserved')
  await next.releaseTaskLease(id, current.leaseOwner!, current.leaseToken)
  await isolated(next, scope, id)
  const held = await lease(next, id)
  const settle = (usageId: string) =>
    next.transaction((tx) =>
      claimCanvasDerive(tx, held, {}, new Date(), { ...receipt, usageId, measured: { [COMPUTE]: 5 } }),
    )
  await assert.rejects(settle('wrong'), { code: 'INVALID_INPUT' })
  const outcomes = await Promise.all([settle(receipt.usageId), settle(receipt.usageId)])
  assert.equal(outcomes.filter(Boolean).length, 1)
  const summary = await next.budgetSummary({ ...scope, userId: input.userId, taskId: id })
  assert.equal(summary.accounts[0]?.settledAmount, 5)
  assert.equal(summary.accounts[0]?.reservedAmount, 0)
  assert.equal(summary.ledgerEntries.filter((r) => r.kind === 'settle').length, 1)
})

test('IC-003 已确认失败释放，凭据和越权变更不入库', async (t) => {
  const { store, input, price, claimCanvasDerive } = await fixture(t)
  await price()
  await store.createCanvasDerive(input)
  const held = await lease(store, input.taskId)
  const save = (data: Record<string, unknown>) =>
    store.transaction((tx) => claimCanvasDerive(tx, held, data, new Date()))
  await assert.rejects(save({ outputJson: { nested: { readGrant: 'forbidden' } } }), {
    code: 'INVALID_INPUT',
  })
  await assert.rejects(save({ createdByUserId: 'other' }), { code: 'INVALID_INPUT' })
  await assert.rejects(save({ status: 'failed', submissionUnknown: true }), { code: 'INVALID_INPUT' })
  assert.equal((await store.listReservations(held.id))[0]?.status, 'reserved')
  const failed = await save({ status: 'failed', terminalAt: new Date() })
  assert.equal(failed?.status, 'failed')
  assert.equal((await store.listReservations(held.id))[0]?.status, 'released')
})

test('IC-003 带收据完成时状态与实耗同事务，非本人租约快照和取消扣款均拒绝', async (t) => {
  const { store, input, price, claimCanvasDerive, canvasDeriveDigest } = await fixture(t)
  await price()
  const requestJson = { operation: 'audio-extract', sourceNodeId: 'clip', expectedVersion: 2 }
  const derived = { ...input, requestJson }
  await store.createCanvasDerive({ ...derived, digest: canvasDeriveDigest(derived) })
  const task = await lease(store, input.taskId)
  const receipt = { usageId: 'u-2', executionId: 'e-2' }
  const usage = { ...receipt, measured: { [COMPUTE]: 4 } }
  const data = {
    ...receipt,
    status: 'succeeded',
    terminalAt: new Date(),
    outputJson: { writeId: 'w', stage: 'done', deliveredVersion: 3 },
  }
  const forged = { ...task, createdByUserId: 'other' }
  assert.equal(await store.transaction((tx) => claimCanvasDerive(tx, forged, data, new Date(), usage)), null)
  await assert.rejects(
    store.transaction((tx) =>
      claimCanvasDerive(tx, task, { ...data, status: 'cancelled' }, new Date(), usage),
    ),
    { code: 'INVALID_INPUT' },
  )
  await assert.rejects(
    store.transaction(async (tx) => {
      assert.ok(await claimCanvasDerive(tx, task, data, new Date(), usage))
      throw new Error('rollback')
    }),
    /rollback/,
  )
  assert.equal((await store.findTask(input.scope, task.id))?.status, 'ready')
  assert.equal((await store.listReservations(task.id))[0]?.status, 'reserved')
  const done = await store.transaction((tx) => claimCanvasDerive(tx, task, data, new Date(), usage))
  assert.ok(done)
  await store.transaction((tx) => claimCanvasDerive(tx, done, {}, new Date(), usage))
  const result = await store.budgetSummary({ ...input.scope, taskId: task.id })
  assert.equal(result.accounts[0]?.settledAmount, 4)
  assert.equal(result.ledgerEntries.filter((r) => r.kind === 'settle').length, 1)
})

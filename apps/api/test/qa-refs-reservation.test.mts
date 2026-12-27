import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { speechApi, speechBody, speechOf } from './support/mp-006-test-support.mts'
import {
  FEE,
  SPEECH_MODEL,
  configureSpeechBudget,
  putBudget,
  summary,
  activeHarness as harness,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

test('转写实耗超预算回滚后，两项待核对预留都补齐执行号并保留原用量号', async () => {
  const sc = await harness.newScenario('ic')
  await configureSpeechBudget(sc, 'speech.transcribe', true)
  await putBudget(sc, SPEECH_MODEL, FEE, 100)
  // 首次用量详情尚无执行号，查单时恢复模拟器的完整回执。
  harness.simulator.setNextUsageOverride({ executionId: null })
  const submitted = speechOf(
    await speechApi(harness, sc, '', {
      method: 'POST',
      body: speechBody('refs-over-limit'),
    }),
    202,
  )
  assert.ok(submitted.usageId)
  assert.equal(submitted.status, 'transcribing')
  harness.simulator.setUsageOverride(submitted.usageId, undefined)
  const before = await summary(sc)
  assert.equal(before.reservations.length, 2)
  for (const row of before.reservations) {
    assert.equal(row.usageId, submitted.usageId)
    assert.equal(row.status, 'reserved')
    assert.equal(row.executionId, null)
  }
  const fetched = speechOf(await speechApi(harness, sc, `/${submitted.transcriptionId}`), 200)
  assert.equal(fetched.status, 'succeeded')
  assert.equal(fetched.usageId, submitted.usageId)
  const after = await summary(sc)
  assert.deepEqual(after.accounts, before.accounts)
  assert.deepEqual(after.ledgerEntries.map((e) => e.kind).sort(), ['reserve', 'reserve', 'review', 'review'])
  assert.deepEqual(
    after.ledgerEntries.filter((e) => e.kind === 'review').map((e) => e.reason),
    ['budget_exceeded_on_settlement', 'budget_exceeded_on_settlement'],
  )
  assert.equal(after.reservations.length, 2)
  assert.deepEqual(
    after.reservations.map((row) => row.id).sort(),
    before.reservations.map((row) => row.id).sort(),
  )
  for (const row of after.reservations) {
    assert.equal(row.status, 'reserved')
    assert.equal(row.usageId, submitted.usageId)
    assert.equal(row.executionId, 'run_sim_0001')
  }
})

test('转写首次用量详情已有执行号，两项预留在查单前就绑定双号', async () => {
  const sc = await harness.newScenario('ic')
  await configureSpeechBudget(sc, 'speech.transcribe', true)
  const submitted = speechOf(
    await speechApi(harness, sc, '', { method: 'POST', body: speechBody('refs-complete') }),
    202,
  )
  assert.equal(submitted.status, 'transcribing')
  assert.ok(submitted.usageId)
  const { reservations } = await summary(sc)
  assert.equal(reservations.length, 2)
  for (const row of reservations) {
    assert.equal(row.status, 'reserved')
    assert.equal(row.usageId, submitted.usageId)
    assert.equal(row.executionId, 'run_sim_0001')
  }
})

async function reservationGroup(t: TestContext) {
  const sc = await harness.newScenario('ic')
  await configureSpeechBudget(sc, 'speech.transcribe', true)
  const db = (await import(
    new URL('../dist/task-store.js', import.meta.url).href
  )) as typeof import('../src/task-store.ts')
  const store = await db.connectTaskDatabase(harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  t.after(() => store.disconnect())
  const { workspaceId, namespace, workbench, account } = sc.group
  const scope = { workspaceId, ownerNamespace: namespace, workbench, projectId: 'refs-project' }
  const taskId = `bcall_${workspaceId}`
  const request = { taskKind: 'speech', operation: 'speech.transcribe' }
  const reserve = (userId: string) =>
    store.reserveCallBudget({
      taskId,
      scope,
      userId,
      request,
      resolveModel: async () => SPEECH_MODEL,
      now: new Date(),
    })
  assert.equal((await reserve(account.userId)).length, 2)
  const bind = (executionId: string | null, usageId: string | null, target = scope) =>
    store.bindReservationReferences(taskId, target, { executionId, usageId, now: new Date() })
  const read = () => store.listScopedReservations(taskId, scope)
  return { store, scope, taskId, bind, read, reserve }
}

test('执行号先到，异号不补写，原单同号重放不重复入账，跨主体不能绑定', async (t) => {
  const { store, scope, taskId, bind, read, reserve } = await reservationGroup(t)
  const first = await bind('exec-a', null)
  assert.deepEqual(
    first.map((row) => row.executionId),
    ['exec-a', 'exec-a'],
  )
  const conflict = { code: 'LEDGER_IDEMPOTENCY_CONFLICT' }
  await assert.rejects(bind('exec-b', 'wrong'), conflict)
  await assert.rejects(reserve('another-user'), conflict)
  for (const key of ['workspaceId', 'ownerNamespace', 'workbench', 'projectId']) {
    await assert.rejects(bind(null, 'foreign', { ...scope, [key]: 'foreign' }), {
      code: 'RESERVATION_NOT_FOUND',
    })
  }
  assert.deepEqual(await read(), first)
  const complete = await bind(null, 'usage-a')
  assert.deepEqual(
    complete.map((row) => [row.executionId, row.usageId]),
    [
      ['exec-a', 'usage-a'],
      ['exec-a', 'usage-a'],
    ],
  )
  await assert.rejects(bind(null, 'usage-b'), conflict)
  await Promise.all([bind('exec-a', 'usage-a'), bind(null, 'usage-a'), bind(null, null)])
  assert.deepEqual(await read(), complete)
  const view = await store.budgetSummary({ ...scope, taskId })
  assert.deepEqual(
    view.ledgerEntries.map((e) => e.kind),
    ['reserve', 'reserve'],
  )
})

test('并发互补与同号回执收敛到两项原预留', async (t) => {
  const { bind, read } = await reservationGroup(t)
  await Promise.all([bind('exec', null), bind(null, 'usage'), bind(null, 'usage')])
  assert.deepEqual(
    (await read()).map((row) => [row.executionId, row.usageId]),
    [
      ['exec', 'usage'],
      ['exec', 'usage'],
    ],
  )
})

test('并发竞争同一原单只接受一个用量号，两项一致', async (t) => {
  const { bind, read } = await reservationGroup(t)
  await bind('exec', null)
  const results = await Promise.allSettled([bind('exec', 'one'), bind('exec', 'two')])
  const winner = results.findIndex((r) => r.status === 'fulfilled')
  assert.notEqual(winner, -1)
  const loser = results.find((result) => result.status === 'rejected')
  assert.ok(loser)
  const error: unknown = loser.reason
  assert.ok(error instanceof Error && 'code' in error)
  assert.equal(error.code, 'LEDGER_IDEMPOTENCY_CONFLICT')
  const usage = winner === 0 ? 'one' : 'two'
  assert.deepEqual(
    (await read()).map((row) => [row.executionId, row.usageId]),
    [
      ['exec', usage],
      ['exec', usage],
    ],
  )
})

test('释放后迟到的另一半引用不改变原单', async (t) => {
  const { store, scope, taskId, bind, read } = await reservationGroup(t)
  const partial = await bind(null, 'usage')
  assert.deepEqual(await bind('', 'usage'), partial)
  await store.releaseTaskBudgetInScope(taskId, scope, 'platform_released', new Date())
  const released = await read()
  assert.deepEqual(
    released.map((row) => row.status),
    ['released', 'released'],
  )
  await bind('late', 'usage')
  assert.deepEqual(await read(), released)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { startQaLoadEnvironment } from './support/qa-load-environment.mts'
import { cleanupQaLoadEnvironment } from './support/qa-load-cleanup.mts'
import { fixture, identity, type Fixture } from './support/qa-cny-runtime.mts'
import { taskOf } from './support/tasks-http-harness.mts'
import { bodyOf, type SummaryView } from './support/usage-http-harness.mts'

const unit = 'provider_fee_micros'
const cny = (amount: string) => ({ currency: 'CNY', amount })
type Client = 'legacy' | 'cny'

// 旧客户端只写微元，未声明币种的历史账户不得自行标作人民币。
function projection(client: Client, amount: string) {
  return client === 'cny' ? cny(amount) : null
}

async function configure(f: Fixture, client: Client) {
  const model = 'frame-' + client
  const taskKind = 'frame_' + client
  const account = { model, userId: f.group.account.userId, unit }
  const budget = client === 'legacy' ? { limitAmount: 100_000_000 } : { limitAmountCny: cny('100') }
  const estimate =
    client === 'legacy' ? { estimateAmount: 3_256_800 } : { estimateAmountCny: cny('3.256800') }
  const target = { ...account, entitlementId: f.entitlementId }
  const saved = bodyOf(await f.request('/usage/budgets', 'PUT', { ...target, ...budget }), 200)
  assert.partialDeepStrictEqual(saved.account, {
    ...account,
    limitAmount: 100_000_000,
    limitAmountCny: projection(client, '100.000000'),
  })
  const terms = [{ unit, ...estimate, multiplierNumerator: 1, multiplierDenominator: 1 }]
  const rule = bodyOf(
    await f.request('/usage/pricing-rules', 'POST', {
      entitlementId: f.entitlementId,
      model,
      taskKind,
      terms,
    }),
    201,
  )
  assert.partialDeepStrictEqual(rule.rule, {
    terms: [{ unit, estimateAmount: 3_256_800, estimateAmountCny: projection(client, '3.256800') }],
  })
  const summary = '/usage/summary?model=' + model
  const reopened = bodyOf(await f.request(summary), 200)
  assert.deepEqual(reopened.accounts, [saved.account])
  assert.deepEqual(reopened.counts, { accounts: 1, reservations: 0, ledgerEntries: 0 })
  if (client === 'cny') {
    // 旧客户端更新已确认为人民币的同一账户，随后由新版恢复预算。
    const update = async (fields: Record<string, unknown>) =>
      bodyOf(await f.request('/usage/budgets', 'PUT', { ...target, ...fields }), 200).account
    const id = (saved.account as { id: string }).id
    assert.partialDeepStrictEqual(await update({ limitAmount: 101_000_001 }), {
      id,
      limitAmountCny: cny('101.000001'),
      availableAmountCny: cny('101.000001'),
    })
    assert.partialDeepStrictEqual(await update(budget), { id, limitAmount: 100_000_000 })
  }
  return { summary, input: f.input(taskKind) }
}

function checkBook(view: SummaryView, client: Client, taskId: string, released: boolean) {
  const amount = (value: string) => projection(client, value)
  assert.deepEqual(view.counts, { accounts: 1, reservations: 1, ledgerEntries: released ? 2 : 1 })
  const [account] = view.accounts
  const [reservation] = view.reservations
  assert.ok(account && reservation)
  assert.partialDeepStrictEqual(account, {
    limitAmount: 100_000_000,
    limitAmountCny: amount('100.000000'),
    reservedAmount: released ? 0 : 3_256_800,
    reservedAmountCny: amount(released ? '0.000000' : '3.256800'),
    availableAmount: released ? 100_000_000 : 96_743_200,
    availableAmountCny: amount(released ? '100.000000' : '96.743200'),
    settledAmount: 0,
    settledAmountCny: amount('0.000000'),
  })
  const scope = { accountId: account.id, taskId, unit, model: account.model, userId: account.userId }
  assert.partialDeepStrictEqual(reservation, {
    ...scope,
    status: released ? 'released' : 'reserved',
    estimatedAmount: 3_256_800,
    estimatedAmountCny: amount('3.256800'),
    measuredQuantityCny: null,
    settledAmount: 0,
  })
  const ledger = {
    ...scope,
    reservationId: reservation.id,
    settledDelta: 0,
    settledDeltaCny: amount('0.000000'),
  }
  assert.partialDeepStrictEqual(
    view.ledgerEntries.find((row) => row.kind === 'reserve'),
    {
      ...ledger,
      reservedDelta: 3_256_800,
      reservedDeltaCny: amount('3.256800'),
    },
  )
  if (released)
    assert.partialDeepStrictEqual(
      view.ledgerEntries.find((row) => row.kind === 'release'),
      {
        ...ledger,
        reservedDelta: -3_256_800,
        reservedDeltaCny: amount('-3.256800'),
      },
    )
}

async function scenario(f: Fixture, client: Client, otherCookie: string) {
  const { request, tasks } = f
  const { input, summary } = await configure(f, client)
  const created = taskOf(await request(tasks, 'POST', input), 201)
  const task = tasks + '/' + created.id
  const read = async () => bodyOf(await request(summary), 200) as unknown as SummaryView
  const replay = async () => {
    const response = await request(tasks, 'POST', input)
    assert.equal(taskOf(response, 200).id, created.id)
    assert.equal(bodyOf(response, 200).replayed, true)
  }
  const reserved = await read()
  checkBook(reserved, client, created.id, false)
  await replay()
  assert.deepEqual(await read(), reserved)
  const accepted = taskOf(await request(task + '/reconcile', 'POST'), 200)
  assert.equal(accepted.status, 'accepted', accepted.error?.code)
  assert.ok(accepted.executionId)
  const snapshot = await f.execution(accepted.executionId)
  assert.equal(snapshot.status, 'queued')
  assert.equal(snapshot.executionId, accepted.executionId)
  assert.equal(snapshot.assetVersionId, f.versionId)
  const held = await read()
  checkBook(held, client, created.id, false)
  // 取帧预留在结算时才记录执行引用，排队期间按任务号关联中台执行。
  const reopened = taskOf(await request(task), 200)
  assert.equal(reopened.executionId, snapshot.executionId)
  assert.equal(reopened.usageId, snapshot.usageId)
  assert.deepEqual(
    bodyOf(await request(summary + '&taskId=' + reopened.id), 200).reservations,
    held.reservations,
  )
  for (const path of [summary, summary + '&taskId=' + created.id]) {
    const denied = await request(path, 'GET', undefined, otherCookie)
    assert.equal(denied.status, 403)
    assert.ok(!denied.text.includes(held.accounts[0]!.id))
  }
  assert.equal((await request(task + '/cancel', 'POST', undefined, otherCookie)).status, 403)
  assert.deepEqual(await read(), held)
  const cancel = async () => taskOf(await request(task + '/cancel', 'POST'), 200)
  assert.equal((await cancel()).status, 'cancelled')
  const released = await read()
  checkBook(released, client, created.id, true)
  assert.equal(released.reservations[0]!.id, held.reservations[0]!.id)
  await replay()
  assert.equal((await cancel()).status, 'cancelled')
  assert.equal(taskOf(await request(task + '/reconcile', 'POST'), 200).executionId, accepted.executionId)
  assert.deepEqual(await read(), released)
  const final = await f.execution(accepted.executionId)
  assert.deepEqual(final, { ...snapshot, status: 'cancelled' })
  return {
    before: held.accounts[0]!.availableAmount,
    after: released.accounts[0]!.availableAmount,
    deltas: released.ledgerEntries.map((e) => [e.kind, e.reservedDelta]),
    execution: [snapshot.status, final.status],
  }
}

test('MP-CNY 双仓三台旧微元与人民币账户预留、取消重放及他人隔离', { timeout: 220_000 }, async (t) => {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT, '须指定已构建的本机中台工作树')
  const runId = 'cny-' + randomUUID().slice(0, 18)
  t.diagnostic(runId)
  // 真实 Worker 探测源文件，取帧任务以外部调度模式留在队列，便于在认领前取消。
  const starting = startQaLoadEnvironment({
    runId,
    platformEnv: { PLATFORM_EXECUTION_DISPATCH: 'external' },
  })
  t.after(async () => {
    const result = await cleanupQaLoadEnvironment(await starting)
    assert.equal(result.cleanup?.status, 'ok')
    assert.equal(result.workspaceRemoved, true)
    assert.deepEqual(result.compose?.containers, [])
  })
  const env = await starting
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const f = await fixture(env, await identity(env, workbench))
    const other = await identity(env, workbench, 'multi')
    for (const client of ['legacy', 'cny'] as const) {
      await t.test(workbench + ' ' + client, async (row) => {
        const evidence = await scenario(f, client, other.account.cookie)
        row.diagnostic(JSON.stringify(evidence))
      })
    }
  }
})

import { videoScenario, cny } from './support/video-order-loopback.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMPUTE,
  FEE,
  SYNC_MODEL,
  account,
  budgetApi,
  configureModelBudget,
  createRule,
  newModelScenario,
  putBudget,
  reservationsByUsage,
  submission,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

test('显式开启无预算模式后允许调用且不产生预留', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  const invocation = submission(await submit(sc, 'budget-allow-1'))
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.usageId, `usage_${invocation.invocationId}`)
  const view = await summary(sc)
  assert.equal(view.counts.accounts, 0)
  assert.equal(view.counts.reservations, 0)
  assert.equal(view.ledgerEntries.length, 0)
})

test('有预算账户时 fail-closed：缺价目、缺模型账户、额度不足均在调用平台前拒绝', async () => {
  const missingRule = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(missingRule, SYNC_MODEL, FEE, 1000)
  const opsBeforeMissing = harness.simulator.operations.length
  const reqBeforeMissing = harness.simulator.requests.length
  const noRule = await submit(missingRule, 'budget-no-rule-1')
  assert.equal(noRule.status, 409, noRule.text)
  assert.equal((noRule.body as { code: string }).code, 'PRICING_RULE_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeMissing)
  assert.equal(harness.simulator.requests.length, reqBeforeMissing)
  assert.equal((await summary(missingRule)).reservations.length, 0)

  const missingAccount = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(missingAccount, 'vendor-other-account', FEE, 1000)
  await createRule(missingAccount, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 100 },
  ])
  const opsBeforeAccount = harness.simulator.operations.length
  const reqBeforeAccount = harness.simulator.requests.length
  const noAccount = await submit(missingAccount, 'budget-no-account-1')
  assert.equal(noAccount.status, 409, noAccount.text)
  assert.equal((noAccount.body as { code: string }).code, 'BUDGET_ACCOUNT_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeAccount)
  assert.equal(harness.simulator.requests.length, reqBeforeAccount)

  const insufficient = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(insufficient, SYNC_MODEL, FEE, 5)
  await createRule(insufficient, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 10 },
  ])
  const opsBeforeLimit = harness.simulator.operations.length
  const reqBeforeLimit = harness.simulator.requests.length
  const exceeded = await submit(insufficient, 'budget-exceeded-1')
  assert.equal(exceeded.status, 409, exceeded.text)
  assert.equal((exceeded.body as { code: string }).code, 'BUDGET_EXCEEDED')
  assert.equal(harness.simulator.operations.length, opsBeforeLimit)
  assert.equal(harness.simulator.requests.length, reqBeforeLimit)
  const view = await summary(insufficient)
  assert.equal(view.reservations.length, 0)
  assert.equal(view.ledgerEntries.length, 0)
})

test('作用域存在任何账户后，缺失当前用户或单位账户仍 fail-closed', async () => {
  const otherUser = await newModelScenario({ modelId: SYNC_MODEL })
  const member = await harness.addMember(otherUser)
  const funded = await budgetApi(otherUser, '/budgets', {
    method: 'PUT',
    body: {
      entitlementId: openingIdFor(otherUser.group.namespace),
      userId: member.userId,
      model: SYNC_MODEL,
      unit: FEE,
      limitAmount: 1000,
    },
  })
  assert.equal(funded.status, 200, funded.text)
  await createRule(otherUser, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 100 },
  ])
  const opsBeforeUser = harness.simulator.operations.length
  const reqBeforeUser = harness.simulator.requests.length
  const noUserAccount = await submit(otherUser, 'budget-other-user-1')
  assert.equal(noUserAccount.status, 409, noUserAccount.text)
  assert.equal((noUserAccount.body as { code: string }).code, 'BUDGET_ACCOUNT_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeUser)
  assert.equal(harness.simulator.requests.length, reqBeforeUser)
  assert.equal((await summary(otherUser)).reservations.length, 0)

  const missingUnit = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(missingUnit, SYNC_MODEL, FEE, 1000)
  await createRule(missingUnit, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 100 },
    { unit: COMPUTE, estimateAmount: 50 },
  ])
  const opsBeforeUnit = harness.simulator.operations.length
  const reqBeforeUnit = harness.simulator.requests.length
  const noUnitAccount = await submit(missingUnit, 'budget-missing-unit-1')
  assert.equal(noUnitAccount.status, 409, noUnitAccount.text)
  assert.equal((noUnitAccount.body as { code: string }).code, 'BUDGET_ACCOUNT_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeUnit)
  assert.equal(harness.simulator.requests.length, reqBeforeUnit)
  const unitView = await summary(missingUnit)
  assert.equal(unitView.reservations.length, 0)
  assert.equal(unitView.ledgerEntries.length, 0)
  assert.equal(account(unitView, FEE, SYNC_MODEL).reservedAmount, 0)
})

test('同步成功按真实 usageId 结算一次，重放不重复扣费', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const response = await submit(sc, 'budget-sync-1')
  assert.equal(response.status, 202, response.text)
  const body = response.body as {
    replayed: boolean
    invocation: {
      invocationId: string
      status: string
      usageId: string | null
      providerRequestId: string | null
    }
  }
  assert.equal(body.replayed, false)
  const invocation = body.invocation
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.usageId, `usage_${invocation.invocationId}`)
  const bound = await summary(sc)
  const reservations = reservationsByUsage(bound, invocation.usageId!)
  assert.equal(reservations.length, 2)
  for (const entry of reservations) {
    assert.equal(entry.status, 'settled')
    assert.equal(entry.executionId, invocation.providerRequestId)
  }
  const fee = reservations.find((entry) => entry.unit === FEE)!
  const compute = reservations.find((entry) => entry.unit === COMPUTE)!
  assert.equal(fee.measuredQuantity, 0)
  assert.equal(fee.settledAmount, 0)
  assert.equal(compute.measuredQuantity, 17)
  assert.equal(compute.settledAmount, 17)
  assert.equal(account(bound, FEE, SYNC_MODEL).reservedAmount, 0)
  assert.equal(account(bound, COMPUTE, SYNC_MODEL).settledAmount, 17)
  const ledgerIds = bound.ledgerEntries.map((entry) => entry.id).join(',')
  assert.deepEqual(bound.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
  const operations = harness.simulator.operations.length
  const replay = await submit(sc, 'budget-sync-1')
  assert.equal(replay.status, 200, replay.text)
  const replayBody = replay.body as {
    replayed: boolean
    invocation: { invocationId: string; usageId: string | null }
  }
  assert.equal(replayBody.replayed, true)
  assert.equal(replayBody.invocation.invocationId, invocation.invocationId)
  assert.equal(replayBody.invocation.usageId, invocation.usageId)
  assert.equal(harness.simulator.operations.length, operations)
  const replayed = await summary(sc)
  assert.equal(replayed.reservations.length, 2)
  assert.equal(replayed.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  assert.equal(account(replayed, COMPUTE, SYNC_MODEL).settledAmount, 17)
})

test('IC 无价原单签名锁价，无预留迟扣与累计退款跨重启幂等', async (t) => {
  const f = await videoScenario('ic')
  t.after(() => f.close())
  const { body, orders, sc, bill, state } = f
  await f.configure()
  const quote = await orders.preview(body)
  assert.equal(quote.available, 10000000)
  assert.equal(quote.estimate, null)
  assert.equal(quote.overrunRisk, true)
  const receipt = await orders.submit(body, quote.confirmation)
  assert.equal((await orders.find(body))?.invocationId, receipt.invocation.invocationId)
  assert.equal((await summary(sc)).reservations.length, 0)
  assert.equal((await orders.find(body))?.gross, null)
  await f.restart()
  const refresh = () => orders.recover(body.purpose, body.idempotencyKey)
  bill.chargedCny = cny(12)
  await Promise.all([refresh(), refresh()])
  assert.equal((await orders.find(body))?.gross, 12000000)
  assert.deepEqual(Reflect.get(account(await summary(sc), FEE), 'availableAmountCny'), cny(-2))
  assert.equal(
    state.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
    1,
  )
  await assert.rejects(orders.preview({ ...body, idempotencyKey: 'new-key' }), { code: 'BUDGET_EXCEEDED' })
  for (const n of [1, 1, 3, 1, 3]) {
    bill.refundedCny = cny(n)
    await refresh()
  }
  const view = await summary(sc)
  assert.equal(view.ledgerEntries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(view.ledgerEntries.filter((e) => e.kind === 'reversal').length, 2)
  assert.equal((await orders.find(body))?.refunded, 3000000)
  assert.equal(state.invocations.size, 1)
  assert.equal((await orders.preview({ ...body, idempotencyKey: 'new-key' })).available, 1000000)
})

test('CY 视频预算按动态报价确认，明确零价、管理员价和渠道价分列', async (t) => {
  const f = await videoScenario('cy')
  t.after(() => f.close())
  const { orders, body, price, sc, bill } = f
  await assert.rejects(orders.preview(body), { code: 'BUDGET_ACCOUNT_MISSING' })
  await f.configure()
  await assert.rejects(orders.preview({ ...body, priceSource: 'unknown' }), { code: 'INVALID_INPUT' })
  await assert.rejects(
    orders.preview({ ...body, expectedModel: { ...body.expectedModel, configVersion: 2 } }),
    { code: 'MODEL_CONFIG_CHANGED' },
  )
  const unknown = await orders.preview(body)
  await assert.rejects(orders.submit({ ...body, resolution: '480p' }, unknown.confirmation), {
    code: 'PRICE_CHANGED',
  })
  await assert.rejects(orders.submit(body, ''), { code: 'PRICE_CHANGED' })
  price.priceSource = 'admin'
  price.estimatedCny = cny(2)
  await assert.rejects(orders.submit(body, unknown.confirmation), { code: 'PRICE_CHANGED' })
  const admin = await orders.preview(body)
  assert.equal(admin.source, 'admin')
  price.priceVersion = 'price-v2'
  await assert.rejects(orders.submit(body, admin.confirmation), { code: 'PRICE_CHANGED' })
  price.priceVersion = 'price-v1'
  assert.equal((await summary(sc)).reservations.length, 0)
  await orders.submit(body, admin.confirmation)
  assert.equal(account(await summary(sc), FEE).reservedAmount, 2000000)
  bill.chargedCny = cny(3)
  await orders.submit(body, admin.confirmation)
  assert.equal(account(await summary(sc), FEE).reservedAmount, 0)
  price.priceSource = 'provider'
  for (const n of [0, 1]) {
    const next = { ...body, resolution: '480p', idempotencyKey: 'provider-' + n }
    price.estimatedCny = cny(n)
    bill.chargedCny = cny(n)
    const q = await orders.preview(next)
    assert.equal(q.estimate, n * 1000000)
    assert.equal(q.overrunRisk, false)
    await orders.submit(next, q.confirmation)
    assert.equal((await orders.find(next))?.gross, n * 1000000)
  }
  const view = await summary(sc)
  assert.equal(account(view, FEE).settledAmount, 4000000)
  assert.deepEqual(
    view.reservations.map((r) => r.estimatedAmount).sort((a, b) => a - b),
    [0, 1000000, 2000000],
  )
})

test('CY 视频丢回执后只查原单，跨主体不可认领，取消仍收实扣', async (t) => {
  const f = await videoScenario('cy', 'vendor-async-video')
  t.after(() => f.close())
  const { orders, body, state, sc, bill, scope, userId } = f
  await f.configure()
  const q = await orders.preview(body)
  state.dropResponseAfterCommit = true
  await assert.rejects(orders.submit(body, q.confirmation))
  await f.restart()
  const result = await orders.submit(body, q.confirmation)
  assert.equal(result.replayed, true)
  const other = await harness.addMember(sc)
  await assert.rejects(f.forOwner({ scope, userId: other.userId }).find(body), {
    code: 'LEDGER_IDEMPOTENCY_CONFLICT',
  })
  const projectId = (await harness.createProject(sc, '另一个项目')).id
  await assert.rejects(f.forOwner({ scope: { ...scope, projectId }, userId }).find(body), {
    code: 'LEDGER_IDEMPOTENCY_CONFLICT',
  })
  const viewer = await harness.addViewer(sc)
  await assert.rejects(f.forOwner({ scope, userId: viewer.userId }).preview(body), { code: 'ROLE_FORBIDDEN' })
  bill.chargedCny = cny(4)
  bill.subjectId = 'other-invocation'
  assert.equal((await orders.cancel(body)).status, 'cancelled')
  assert.equal((await orders.find(body))?.gross, null)
  delete bill.subjectId
  await orders.submit(body, q.confirmation)
  assert.equal((await orders.find(body))?.gross, 4000000)
  assert.equal(state.invocations.size, 1)
  assert.equal((await summary(sc)).reservations.length, 0)
})

test('视频预算仅明确未受理时释放有价预留，同键不可再投', async (t) => {
  const f = await videoScenario('ic')
  t.after(() => f.close())
  await f.configure()
  f.price.priceSource = 'provider'
  f.price.estimatedCny = cny(2)
  const q = await f.orders.preview(f.body)
  f.state.submitFailures.push({ status: 409, code: 'PRICE_CHANGED' })
  await assert.rejects(f.orders.submit(f.body, q.confirmation), { code: 'PRICE_CHANGED' })
  assert.equal((await f.orders.find(f.body))?.state, 'rejected')
  assert.equal(account(await summary(f.sc), FEE).reservedAmount, 0)
  await assert.rejects(f.orders.submit(f.body, q.confirmation), { code: 'LEDGER_IDEMPOTENCY_CONFLICT' })
  assert.equal(f.state.invocations.size, 0)
})

test('视频预算保留非费用项，超限待核仍记人民币实扣', async (t) => {
  const f = await videoScenario('ic')
  t.after(() => f.close())
  await f.configure()
  const { body, orders, sc, bill } = f
  const { modelId } = body.expectedModel
  await putBudget(sc, modelId, 'input_tokens', 10)
  await createRule(sc, 'model_invocation', body.purpose, modelId, [
    { unit: 'input_tokens', estimateAmount: 2 },
  ])
  const q = await orders.preview(body)
  bill.chargedCny = cny(12)
  await orders.submit(body, q.confirmation)
  const view = await summary(sc)
  assert.equal(view.reservations.length, 1)
  assert.equal(account(view, 'input_tokens').reservedAmount, 2)
  assert.equal(account(view, FEE).settledAmount, 12000000)
  assert.equal((await orders.find(body))?.review, 'budget_exceeded_on_settlement')
})

test('IC 和 CY 项目视频公开入口要求服务端确认，失联恢复与取消不再投单', async (t) => {
  t.after(() => harness.setEnv({ TC_PLATFORM_BASE_URL: harness.simulator.url }))
  for (const wb of ['ic', 'cy'] as const) {
    const f = await videoScenario(wb, 'vendor-async-video')
    t.after(() => f.close())
    await f.configure()
    const address = f.server.address()
    assert.ok(address && typeof address === 'object')
    harness.setEnv({ TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + address.port })
    await harness.restart()
    const send = videoEndpoint(f)
    const preview = await send('/video/quote', f.body)
    assert.equal(preview.status, 200, preview.text)
    const { quote } = preview.body as {
      quote: { confirmation: string; estimate: number | null; source: string }
    }
    assert.equal(quote.estimate, null)
    assert.equal(quote.source, 'unknown')
    assert.equal((await send('', f.body)).status, 409)
    assert.equal(
      (await send('', { ...f.body, confirmation: quote.confirmation, estimatedCny: null })).status,
      400,
    )
    assert.equal(f.state.invocations.size, 0)
    const result = await send('', { ...f.body, confirmation: quote.confirmation })
    assert.equal(result.status, 202, result.text)
    const { invocation, fee } = result.body as {
      invocation: { invocationId: string }
      fee: { gross: number | null }
    }
    assert.equal(fee.gross, null)
    const ref = { operation: f.body.purpose, idempotencyKey: f.body.idempotencyKey }
    const recovery = await send('/video/recover', ref)
    assert.equal(recovery.status, 200, recovery.text)
    f.bill.chargedCny = cny(12)
    const cancelled = await send('/video/cancel', { invocationId: invocation.invocationId })
    assert.equal(cancelled.status, 200, cancelled.text)
    assert.equal((cancelled.body as { fee: { gross: number } }).fee.gross, 12000000)
    assert.equal((cancelled.body as { fee: { overBudget: boolean } }).fee.overBudget, true)
    f.bill.refundedCny = cny(3)
    await harness.restart()
    const check = () => send('/video/collect', { invocationId: invocation.invocationId })
    for (const response of await Promise.all([check(), check()])) {
      assert.equal(response.status, 200, response.text)
      assert.equal((response.body as { fee: { net: number } }).fee.net, 9000000)
    }
    const history = await send('/video/orders')
    assert.equal(history.status, 200, history.text)
    assert.equal((history.body as { orders: unknown[] }).orders.length, 1)
    assert.equal(
      f.state.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
      1,
    )
  }
})

function videoEndpoint(f: Awaited<ReturnType<typeof videoScenario>>) {
  const wb = f.scope.workbench
  const { workspaceId, projectId } = f.scope
  const base =
    '/v1/workbench/workspaces/' +
    workspaceId +
    '/workbenches/' +
    wb +
    '/projects/' +
    projectId +
    '/models/generate'
  return (suffix: string, body?: unknown) =>
    harness.request(base + suffix, {
      cookie: f.sc.group.account.cookie,
      method: body ? 'POST' : 'GET',
      body,
    })
}

import { checkPricingAccess, checkReversalAccess } from './support/usage-admin-race.mts'
import { budgetReviewScenarios } from './support/budget-review-http.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  jpegBody,
  pngBoxBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import {
  accountOf,
  bodyOf,
  reservationOf,
  usageClient,
  type LedgerView,
  type ReservationView,
  type UsageClient,
} from './support/usage-http-harness.mts'

const FEE = 'provider_fee_micros'
const DURATION = 'compute_ms'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

async function assertReviewPending(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  taskId: string,
): Promise<void> {
  const pending = await u.summary(sc, `?taskId=${taskId}`)
  assert.equal(accountOf(pending, FEE).reservedAmount, 300)
  assert.equal(accountOf(pending, DURATION).reservedAmount, 1000)
  assert.equal(accountOf(pending, FEE).settledAmount, 0)
  assert.equal(accountOf(pending, DURATION).settledAmount, 0)
  assert.ok(pending.reservations.every((entry) => entry.status === 'reserved'))
  assert.equal(pending.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  const reviewEvents = (await h.events(sc, taskId)).filter(
    (event) => event.type === 'task.budget_review_required',
  )
  assert.equal(reviewEvents.length, 1)
  assert.match(
    String(reviewEvents[0]!.payload.reason),
    /^measured_usage_missing:(compute_ms|provider_fee_micros)$/u,
  )
  taskOf(await h.postAction(sc, taskId, 'reconcile'), 200)
  const repeatedEvents = (await h.events(sc, taskId)).filter(
    (event) => event.type === 'task.budget_review_required',
  )
  assert.equal(repeatedEvents.length, 1)
}

async function assertPartialNoSettlement(u: UsageClient, sc: TaskScenario, taskId: string): Promise<void> {
  const partial = await u.summary(sc, `?taskId=${taskId}`)
  assert.equal(accountOf(partial, FEE).settledAmount, 0)
  assert.equal(accountOf(partial, DURATION).settledAmount, 0)
  assert.ok(partial.reservations.every((entry) => entry.status === 'reserved'))
}

async function assertSettledAfterReview(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  taskId: string,
): Promise<void> {
  const settled = await u.summary(sc, `?taskId=${taskId}`)
  assert.equal(accountOf(settled, FEE).reservedAmount, 0)
  assert.equal(accountOf(settled, DURATION).reservedAmount, 0)
  assert.equal(accountOf(settled, FEE).settledAmount, 360)
  assert.equal(accountOf(settled, DURATION).settledAmount, 1200)
  assert.ok(settled.reservations.every((entry) => entry.status === 'settled'))
  assert.equal(settled.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  const settleEvents = (await h.events(sc, taskId)).filter((event) => event.type === 'task.budget_settled')
  assert.equal(settleEvents.length, 1)
  taskOf(await h.postAction(sc, taskId, 'reconcile'), 200)
  const again = await u.summary(sc, `?taskId=${taskId}`)
  assert.equal(again.ledgerEntries.length, settled.ledgerEntries.length)
  const repeatedEvents = (await h.events(sc, taskId)).filter((event) => event.type === 'task.budget_settled')
  assert.equal(repeatedEvents.length, 1)
}

test('未知与估算实耗保留预留待核对，补齐实测后一次性结算', async () => {
  const sc = await h.scenario('cy')
  const model = 'frame-model-review'
  const u = usageClient(h)
  await u.configure(sc, {
    model,
    taskKind: 'node_frame',
    limits: { fee: 5000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const created = taskOf(await h.createTask(sc, pngBoxBody('usage-review-cy-1')), 201)
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(accepted.status, 'accepted')
  assert.ok(accepted.executionId)

  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: null, estimated: 360, unknownCount: 1 },
    { unit: DURATION, measured: null, estimated: 1000, unknownCount: 1 },
  ])
  h.simulator.complete(accepted.executionId)
  const review = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(review.status, 'succeeded')
  await assertReviewPending(h, u, sc, created.id)

  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: 360, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: null, estimated: 1000, unknownCount: 1 },
  ])
  taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  await assertPartialNoSettlement(u, sc, created.id)

  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: 0, estimated: null, unknownCount: 1 },
    { unit: DURATION, measured: 1200, estimated: null, unknownCount: 0 },
  ])
  taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  await assertPartialNoSettlement(u, sc, created.id)

  const known = { unit: FEE, measured: 360, estimated: null, unknownCount: 0 }
  const duration = { unit: DURATION, measured: 1200, estimated: null, unknownCount: 0 }
  for (const fees of [
    [known, { ...known, measured: 0 }],
    [{ ...known, estimated: 0.25 }],
    [{ ...known, currency: 'USD' }],
  ]) {
    h.simulator.setUsageTotals(accepted.executionId, [...fees, duration])
    taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    await assertPartialNoSettlement(u, sc, created.id)
  }

  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: 360, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: 1200, estimated: null, unknownCount: 0 },
  ])
  taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  await assertSettledAfterReview(h, u, sc, created.id)
})

type ReversalSetup = {
  readonly taskId: string
  readonly feeReservation: ReservationView
  readonly durationReservation: ReservationView
}

async function settleForReversal(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  model: string,
): Promise<ReversalSetup> {
  await u.configure(sc, {
    model,
    taskKind: 'reversal_frame',
    cny: { limit: '0.005000', estimate: '0.000300' },
    limits: { fee: 5000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000, durationNumerator: 3, durationDenominator: 2 },
  })
  const created = taskOf(
    await h.createTask(sc, jpegBody('usage-reversal-jm-1', { taskKind: 'reversal_frame' })),
    201,
  )
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(accepted.status, 'accepted')
  assert.ok(accepted.executionId)
  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: 500, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: 801, estimated: null, unknownCount: 0 },
  ])
  h.simulator.complete(accepted.executionId)
  assert.equal(taskOf(await h.postAction(sc, created.id, 'reconcile'), 200).status, 'succeeded')
  const settled = await u.summary(sc, `?taskId=${created.id}`)
  const feeReservation = reservationOf(settled, FEE)
  const durationReservation = reservationOf(settled, DURATION)
  assert.equal(feeReservation.settledAmount, 500)
  assert.equal(durationReservation.settledAmount, 1202)
  assert.equal(accountOf(settled, FEE).availableAmount, 4500)
  return { taskId: created.id, feeReservation, durationReservation }
}

async function reverseFeeAndReplay(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  setup: ReversalSetup,
): Promise<void> {
  const reversalBody = {
    entitlementId: openingIdFor(sc.group.namespace),
    reservationId: setup.feeReservation.id,
    amount: 200,
    reason: 'synthetic_adjustment',
    idempotencyKey: 'reversal-fee-1',
  }
  const reversed = bodyOf(await h.usage(sc, 'POST', '/reversals', reversalBody), 200)
  assert.equal(reversed.replayed, false)
  const entry = reversed.entry as LedgerView
  assert.equal(entry.kind, 'reversal')
  assert.equal(entry.reversedDelta, 200)
  assert.equal((reversed.reservation as ReservationView).reversedAmount, 200)
  const afterReversal = await u.summary(sc, `?taskId=${setup.taskId}`)
  assert.equal(accountOf(afterReversal, FEE).reversedAmount, 200)
  assert.equal(accountOf(afterReversal, FEE).settledAmount, 500)
  assert.equal(accountOf(afterReversal, FEE).availableAmount, 4700)
  const reversalEntries = afterReversal.ledgerEntries.filter((item) => item.kind === 'reversal')
  assert.equal(reversalEntries.length, 1)
  assert.equal(reversalEntries[0]!.id, entry.id)
  assert.ok(afterReversal.ledgerEntries.some((item) => item.kind === 'settle' && item.settledDelta === 500))

  const replay = bodyOf(await h.usage(sc, 'POST', '/reversals', reversalBody), 200)
  assert.equal(replay.replayed, true)
  assert.equal((replay.entry as LedgerView).id, entry.id)
  const byYuan = {
    entitlementId: openingIdFor(sc.group.namespace),
    reservationId: reversalBody.reservationId,
    reason: reversalBody.reason,
    idempotencyKey: reversalBody.idempotencyKey,
    amountCny: { currency: 'CNY', amount: '0.000200' },
  }
  bodyOf(
    await h.usage(sc, 'POST', '/reversals', { ...byYuan, reservationId: setup.durationReservation.id }),
    400,
  )
  bodyOf(await h.usage(sc, 'POST', '/reversals', { ...byYuan, amount: 201 }), 400)
  assert.partialDeepStrictEqual(bodyOf(await h.usage(sc, 'POST', '/reversals', byYuan), 200), {
    replayed: true,
    entry: { id: entry.id, reversedDeltaCny: byYuan.amountCny },
  })
  const afterReplay = await u.summary(sc, `?taskId=${setup.taskId}`)
  assert.equal(accountOf(afterReplay, FEE).reversedAmount, 200)
  assert.equal(accountOf(afterReplay, FEE).availableAmount, 4700)
  assert.equal(afterReplay.ledgerEntries.filter((item) => item.kind === 'reversal').length, 1)

  const conflictResponse = await h.usage(sc, 'POST', '/reversals', { ...reversalBody, amount: 100 })
  bodyOf(conflictResponse, 409)
  assert.equal((conflictResponse.body as { code: string }).code, 'LEDGER_IDEMPOTENCY_CONFLICT')
}

async function assertReversalBounds(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  setup: ReversalSetup,
): Promise<void> {
  const over = await h.usage(sc, 'POST', '/reversals', {
    entitlementId: openingIdFor(sc.group.namespace),
    reservationId: setup.durationReservation.id,
    amount: 1203,
    reason: 'synthetic_over',
    idempotencyKey: 'reversal-duration-over',
  })
  bodyOf(over, 409)
  assert.equal((over.body as { code: string }).code, 'REVERSAL_EXCEEDS_SETTLED')

  const full = bodyOf(
    await h.usage(sc, 'POST', '/reversals', {
      entitlementId: openingIdFor(sc.group.namespace),
      reservationId: setup.durationReservation.id,
      amount: 1202,
      reason: 'synthetic_full',
      idempotencyKey: 'reversal-duration-full',
    }),
    200,
  )
  assert.equal((full.reservation as ReservationView).reversedAmount, 1202)
  const exhausted = await h.usage(sc, 'POST', '/reversals', {
    entitlementId: openingIdFor(sc.group.namespace),
    reservationId: setup.durationReservation.id,
    amount: 1,
    reason: 'synthetic_after_full',
    idempotencyKey: 'reversal-duration-after-full',
  })
  bodyOf(exhausted, 409)
  assert.equal((exhausted.body as { code: string }).code, 'REVERSAL_EXCEEDS_SETTLED')
  const finalSummary = await u.summary(sc, `?taskId=${setup.taskId}`)
  assert.equal(accountOf(finalSummary, FEE).reversedAmount, 200)
  assert.equal(accountOf(finalSummary, DURATION).reversedAmount, 1202)
  assert.equal(finalSummary.totals.reversedAmount, 1402)
}

async function assertReversalErrors(
  h: TaskHarness,
  u: UsageClient,
  sc: TaskScenario,
  model: string,
): Promise<void> {
  const releasedTask = taskOf(
    await h.createTask(sc, jpegBody('usage-reversal-release-jm-1', { taskKind: 'reversal_frame' })),
    201,
  )
  const cancelled = taskOf(await h.postAction(sc, releasedTask.id, 'cancel'), 200)
  assert.equal(cancelled.status, 'cancelled')
  const releasedSummary = await u.summary(sc, `?taskId=${releasedTask.id}`)
  const releasedReservation = reservationOf(releasedSummary, FEE)
  assert.equal(releasedReservation.status, 'released')
  const notSettled = await h.usage(sc, 'POST', '/reversals', {
    entitlementId: openingIdFor(sc.group.namespace),
    reservationId: releasedReservation.id,
    amount: 1,
    reason: 'synthetic_released',
    idempotencyKey: 'reversal-released-1',
  })
  bodyOf(notSettled, 409)
  assert.equal((notSettled.body as { code: string }).code, 'RESERVATION_NOT_SETTLED')

  const missing = await h.usage(sc, 'POST', '/reversals', {
    entitlementId: openingIdFor(sc.group.namespace),
    reservationId: 'brsv_missing_reservation',
    amount: 1,
    reason: 'synthetic_missing',
    idempotencyKey: 'reversal-missing-1',
  })
  bodyOf(missing, 404)
  assert.equal((missing.body as { code: string }).code, 'RESERVATION_NOT_FOUND')

  const userId = sc.group.account.userId
  const byUser = await u.summary(sc, `?userId=${userId}&model=${model}&unit=${DURATION}`)
  assert.equal(byUser.accounts.length, 1)
  assert.equal(byUser.accounts[0]!.unit, DURATION)
  assert.ok(
    byUser.ledgerEntries.every(
      (entry) => (entry as { model?: string }).model === model && entry.unit === DURATION,
    ),
  )
}

test('冲正幂等保持原结算并受剩余结算额约束，释放预留不可冲正', async () => {
  const sc = await h.scenario('jm')
  const model = 'frame-model-reversal'
  const u = usageClient(h)
  const setup = await settleForReversal(h, u, sc, model)
  await reverseFeeAndReplay(h, u, sc, setup)
  await assertReversalBounds(h, u, sc, setup)
  await assertReversalErrors(h, u, sc, model)
})

test('MP-CNY 无币种历史预算和价目保留原值，不自动转为人民币', async () => {
  const sc = await h.scenario('ic')
  const model = 'unknown-fee-unit'
  const userId = sc.group.account.userId
  const old = {
    entitlementId: openingIdFor(sc.group.namespace),
    model,
    userId,
    unit: FEE,
    limitAmount: 3256800,
  }
  const saved = bodyOf(await h.usage(sc, 'PUT', '/budgets', old), 200).account
  assert.partialDeepStrictEqual(saved, {
    limitAmount: 3256800,
    feeCurrency: null,
    limitAmountCny: null,
    availableAmountCny: null,
  })
  const result = bodyOf(
    await h.usage(sc, 'POST', '/pricing-rules', {
      entitlementId: openingIdFor(sc.group.namespace),
      model,
      taskKind: 'unknown_frame',
      terms: [{ unit: FEE, estimateAmount: 10, multiplierNumerator: 1, multiplierDenominator: 1 }],
    }),
    201,
  )
  assert.partialDeepStrictEqual(result.rule, { terms: [{ estimateAmount: 10, estimateAmountCny: null }] })
  bodyOf(
    await h.usage(sc, 'PUT', '/budgets', { ...old, limitAmountCny: { currency: 'CNY', amount: '3.2568' } }),
    409,
  )
  assert.deepEqual((await usageClient(h).summary(sc, '?model=' + model)).accounts, [saved])
})

for (const [name, scenario] of budgetReviewScenarios) {
  test(`BPA-001 ${name}`, () => scenario(h))
}

test('SH-ROLES 并发开户只接受一个上限，重试保留原账户，显式调额仍可用', async () => {
  const sc = await h.scenario('cy')
  const model = 'workflow-open'
  const target = {
    entitlementId: openingIdFor(sc.group.namespace),
    model,
    userId: sc.group.account.userId,
    unit: FEE,
  }
  const change = (amount: string) => ({ ...target, limitAmountCny: { currency: 'CNY', amount } })
  const open = (amount: string) => h.usage(sc, 'PUT', '/budgets', { ...change(amount), createOnly: true })
  const replies = await Promise.all([open('3.256800'), open('7.000001')])
  assert.deepEqual(
    replies.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  )
  const accepted = bodyOf(
    replies.find((r) => r.status === 200)!,
    200,
  ).account
  assert.equal(bodyOf(await open('10.000000'), 409).code, 'BUDGET_CONFLICT')
  const read = () => usageClient(h).summary(sc, '?model=' + model)
  bodyOf(await h.usage(sc, 'PUT', '/budgets', { ...change('11.000000'), createOnly: 'true' }), 400)
  assert.deepEqual((await read()).accounts, [accepted])
  bodyOf(await h.usage(sc, 'PUT', '/budgets', change('8.000000')), 200)
  assert.equal(accountOf(await read(), FEE).limitAmount, 8000000)
})

test('QA-SHARED 定价拒绝跨空间、等待期间降级及重开后旧页，失败不占用版本', () => checkPricingAccess(h))

test('QA-SHARED 冲正拒绝跨空间、降级及关停重开期间排队的请求，账本不变', async () => {
  const sc = await h.scenario('ic')
  const { feeReservation } = await settleForReversal(h, usageClient(h), sc, 'qa-reversal')
  await checkReversalAccess(h, sc, feeReservation.id)
})

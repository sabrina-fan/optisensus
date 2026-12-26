import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ASYNC_MODEL,
  COMPUTE,
  FEE,
  SYNC_MODEL,
  TOKENS_MODEL,
  account,
  configureModelBudget,
  newModelScenario,
  reservationsByUsage,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
  type SummaryView,
} from './support/budgeted-call-http-fixtures.mts'

async function assertReviewOnly(
  sc: Awaited<ReturnType<typeof newModelScenario>>,
  usageId: string,
  reason: string,
): Promise<SummaryView> {
  const view = await summary(sc)
  assert.ok(reservationsByUsage(view, usageId).every((entry) => entry.status === 'reserved'))
  assert.ok(view.ledgerEntries.some((entry) => entry.kind === 'review' && entry.reason === reason))
  assert.equal(
    view.ledgerEntries.some((entry) => entry.kind === 'settle'),
    false,
  )
  return view
}

useBudgetHarness()

test('tokens-only 与平台 unknown/详情失败时保留 reserved 并标 review_required', async () => {
  const tokens = await newModelScenario({ modelId: TOKENS_MODEL, usageShape: 'tokens-only' })
  await configureModelBudget(tokens, TOKENS_MODEL)
  const response = await submit(tokens, 'budget-tokens-1')
  assert.equal(response.status, 202, response.text)
  const invocation = (response.body as { invocation: { usageId: string; invocationId: string } }).invocation
  const view = await summary(tokens)
  const reservations = reservationsByUsage(view, invocation.usageId)
  assert.equal(reservations.length, 2)
  assert.ok(reservations.every((entry) => entry.status === 'reserved'))
  assert.equal(account(view, FEE, TOKENS_MODEL).reservedAmount, 100)
  assert.equal(account(view, COMPUTE, TOKENS_MODEL).reservedAmount, 50)
  const reviews = view.ledgerEntries.filter((entry) => entry.kind === 'review')
  assert.equal(reviews.length, 2)
  assert.ok(reviews.every((entry) => entry.reason === 'measured_usage_missing:provider_fee_micros'))
  assert.ok(reviews.every((entry) => entry.reservedDelta === 0 && entry.settledDelta === 0))
  assert.equal(
    view.ledgerEntries.some((entry) => entry.kind === 'settle' || entry.kind === 'release'),
    false,
  )
  const ledgerIds = view.ledgerEntries.map((entry) => entry.id).join(',')
  const refreshed = await harness.api(tokens, `/invocations/${invocation.invocationId}`)
  assert.equal(refreshed.status, 200, refreshed.text)
  const replay = await submit(tokens, 'budget-tokens-1')
  assert.equal(replay.status, 200, replay.text)
  const after = await summary(tokens)
  assert.equal(after.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  assert.equal(after.ledgerEntries.filter((entry) => entry.kind === 'review').length, 2)

  const unknown = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(unknown, SYNC_MODEL)
  harness.simulator.setNextUsageOverride({ state: 'unknown' })
  const unknownResponse = await submit(unknown, 'budget-unknown-1')
  assert.equal(unknownResponse.status, 202, unknownResponse.text)
  const unknownUsage = (unknownResponse.body as { invocation: { usageId: string } }).invocation.usageId
  await assertReviewOnly(unknown, unknownUsage, 'platform_usage_unknown')

  const detailFail = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(detailFail, SYNC_MODEL)
  harness.simulator.failNextUsageDetail(503, 'USAGE_UNAVAILABLE')
  const failResponse = await submit(detailFail, 'budget-detail-fail-1')
  assert.equal(failResponse.status, 202, failResponse.text)
  const failUsage = (failResponse.body as { invocation: { usageId: string } }).invocation.usageId
  await assertReviewOnly(detailFail, failUsage, 'usage_detail_unavailable:platform_unavailable')
})

test('平台明确未计费时释放预留，不自动按 0 结算', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  harness.simulator.setNextUsageOverride({ state: 'released' })
  const response = await submit(sc, 'budget-released-1')
  assert.equal(response.status, 202, response.text)
  const invocation = (response.body as { invocation: { usageId: string } }).invocation
  const view = await summary(sc)
  const reservations = reservationsByUsage(view, invocation.usageId)
  assert.equal(reservations.length, 2)
  assert.ok(reservations.every((entry) => entry.status === 'released'))
  assert.ok(reservations.every((entry) => entry.releaseReason === 'platform_released'))
  assert.equal(account(view, FEE, SYNC_MODEL).reservedAmount, 0)
  assert.equal(account(view, COMPUTE, SYNC_MODEL).settledAmount, 0)
  assert.deepEqual(view.ledgerEntries.map((entry) => entry.kind).sort(), [
    'release',
    'release',
    'reserve',
    'reserve',
  ])
})

test('响应丢失按结果未知保留预留，重试同一幂等键只结算一次', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  harness.simulator.loseNextResponseAfterCommit()
  const dropped = await submit(sc, 'budget-drop-1')
  assert.notEqual(dropped.status, 202)
  assert.ok(dropped.status >= 500, dropped.text)
  const first = await summary(sc)
  assert.equal(first.reservations.length, 2)
  assert.ok(first.reservations.every((entry) => entry.status === 'reserved'))
  assert.ok(first.ledgerEntries.some((entry) => entry.kind === 'review'))
  assert.equal(
    first.ledgerEntries.some((entry) => entry.kind === 'settle'),
    false,
  )
  const reserveIds = first.ledgerEntries
    .filter((entry) => entry.kind === 'reserve')
    .map((entry) => entry.id)
    .join(',')
  const retried = await submit(sc, 'budget-drop-1')
  assert.equal(retried.status, 200, retried.text)
  const retryBody = retried.body as {
    replayed: boolean
    invocation: { invocationId: string; usageId: string }
  }
  assert.equal(retryBody.replayed, true)
  const settled = await summary(sc)
  assert.equal(settled.reservations.length, 2)
  assert.ok(settled.reservations.every((entry) => entry.status === 'settled'))
  assert.equal(
    settled.ledgerEntries
      .filter((entry) => entry.kind === 'reserve')
      .map((entry) => entry.id)
      .join(','),
    reserveIds,
  )
  assert.equal(settled.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  assert.equal(account(settled, COMPUTE, SYNC_MODEL).settledAmount, 17)
  const again = await submit(sc, 'budget-drop-1')
  assert.equal(again.status, 200, again.text)
  const final = await summary(sc)
  assert.equal(final.ledgerEntries.length, settled.ledgerEntries.length)
  assert.equal(account(final, COMPUTE, SYNC_MODEL).settledAmount, 17)
})

test('异步取消按平台终态释放，终态竞争只结算一次', async () => {
  const cancel = await newModelScenario({ modelId: ASYNC_MODEL })
  await configureModelBudget(cancel, ASYNC_MODEL)
  const submitted = await submit(cancel, 'budget-async-cancel-1')
  assert.equal(submitted.status, 202, submitted.text)
  const pending = (
    submitted.body as {
      invocation: { invocationId: string; status: string; usageId: string | null }
    }
  ).invocation
  assert.equal(pending.status, 'pending')
  assert.ok(pending.usageId)
  const reserved = await summary(cancel)
  const pendingReservations = reservationsByUsage(reserved, pending.usageId!)
  assert.equal(pendingReservations.length, 2)
  assert.ok(pendingReservations.every((entry) => entry.status === 'reserved'))
  assert.equal(
    reserved.ledgerEntries.some((entry) => entry.kind === 'review'),
    false,
  )
  const cancelled = await harness.api(cancel, `/invocations/${pending.invocationId}/cancel`, {
    method: 'POST',
    body: {},
  })
  assert.equal(cancelled.status, 202, cancelled.text)
  const released = await summary(cancel)
  const releasedReservations = reservationsByUsage(released, pending.usageId!)
  assert.ok(releasedReservations.every((entry) => entry.status === 'released'))
  assert.equal(account(released, FEE, ASYNC_MODEL).reservedAmount, 0)
  assert.equal(
    released.ledgerEntries.some((entry) => entry.kind === 'settle'),
    false,
  )

  const race = await newModelScenario({ modelId: ASYNC_MODEL })
  await configureModelBudget(race, ASYNC_MODEL)
  const raceSubmit = (await submit(race, 'budget-async-race-1')).body as {
    invocation: { invocationId: string; usageId: string }
  }
  const raceInvocation = raceSubmit.invocation
  const done = await harness.api(race, `/invocations/${raceInvocation.invocationId}`)
  assert.equal(done.status, 200, done.text)
  assert.equal((done.body as { invocation: { status: string } }).invocation.status, 'succeeded')
  const settled = await summary(race)
  const settledReservations = reservationsByUsage(settled, raceInvocation.usageId)
  assert.ok(settledReservations.every((entry) => entry.status === 'settled'))
  const ledgerIds = settled.ledgerEntries.map((entry) => entry.id).join(',')
  const lateCancel = await harness.api(race, `/invocations/${raceInvocation.invocationId}/cancel`, {
    method: 'POST',
    body: {},
  })
  assert.equal(lateCancel.status, 409, lateCancel.text)
  const afterCancel = await summary(race)
  assert.equal(afterCancel.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  assert.equal(account(afterCancel, COMPUTE, ASYNC_MODEL).settledAmount, 17)
})

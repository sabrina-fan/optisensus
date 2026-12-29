import assert from 'node:assert/strict'
import type { TaskHarness, TaskScenario } from './tasks-http-harness.mts'
import { bodyOf, usageClient, type UsageClient } from './usage-http-harness.mts'
import {
  DURATION,
  FEE,
  applyReviewAction,
  createPendingReview,
  reviewActionBody,
  reviewDetail,
  type PendingReview,
  type ReviewActionResult,
} from './budget-review-http-fixtures.mts'

async function assertSameKeyResponses(
  responses: readonly Awaited<ReturnType<TaskHarness['usage']>>[],
): Promise<string | undefined> {
  assert.deepEqual(
    responses.map((response) => response.status),
    [200, 200],
  )
  const bodies = responses.map((response) => response.body as ReviewActionResult)
  assert.deepEqual(
    bodies.map((body) => body.replayed).sort((left, right) => Number(left) - Number(right)),
    [false, true],
  )
  assert.equal(bodies[0]?.action.id, bodies[1]?.action.id)
  return bodies[0]?.action.id
}

async function assertSameKeyConcurrency(h: TaskHarness, sc: TaskScenario, u: UsageClient): Promise<void> {
  const pending = await createPendingReview(h, u, sc, {
    model: 'frame-model-review-same-key',
    taskKind: 'review_same_key_frame',
    intentKey: 'usage-review-same-key-1',
  })
  const releaseBody = reviewActionBody(sc, sc.project.id, 'release', 'review-concurrent-same-key')
  const same = await Promise.all([
    h.usage(sc, 'POST', `/reviews/${pending.reviewId}/actions`, releaseBody),
    h.usage(sc, 'POST', `/reviews/${pending.reviewId}/actions`, releaseBody),
  ])
  await assertSameKeyResponses(same)
  const detail = await reviewDetail(h, sc, pending.reviewId)
  assert.equal(detail.actions.length, 1)
  assert.equal(detail.ledgerEntries.filter((entry) => entry.kind === 'review_action').length, 1)
  assert.equal(detail.ledgerEntries.filter((entry) => entry.kind === 'release').length, 2)
  assert.equal(detail.reconciliation.consistent, true)
}

async function assertCompetingConcurrency(h: TaskHarness, sc: TaskScenario, u: UsageClient): Promise<void> {
  const pending = await createPendingReview(h, u, sc, {
    model: 'frame-model-review-competing',
    taskKind: 'review_competing_frame',
    intentKey: 'usage-review-competing-1',
  })
  const before = await reviewDetail(h, sc, pending.reviewId)
  const amounts = before.review.reservations.map((entry) => ({
    reservationId: entry.id,
    amount: entry.estimatedAmount,
  }))
  const [left, right] = await Promise.all([
    h.usage(
      sc,
      'POST',
      `/reviews/${pending.reviewId}/actions`,
      reviewActionBody(sc, sc.project.id, 'release', 'review-competing-release'),
    ),
    h.usage(
      sc,
      'POST',
      `/reviews/${pending.reviewId}/actions`,
      reviewActionBody(sc, sc.project.id, 'settle', 'review-competing-settle', amounts),
    ),
  ])
  assert.deepEqual(
    [left.status, right.status].sort((a, b) => a - b),
    [200, 409],
  )
  const failed = left.status === 409 ? left : right
  assert.equal((failed.body as { code: string }).code, 'BUDGET_REVIEW_CONFLICT')
  const detail = await reviewDetail(h, sc, pending.reviewId)
  assert.equal(detail.actions.length, 1)
  assert.equal(
    detail.ledgerEntries.filter((entry) => entry.kind === 'release' || entry.kind === 'settle').length,
    2,
  )
  assert.equal(detail.reconciliation.consistent, true)
}

async function concurrencyScenario(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('jm')
  const u = usageClient(h)
  await assertSameKeyConcurrency(h, sc, u)
  await assertCompetingConcurrency(h, sc, u)
}

type SettleFixture = {
  readonly pending: PendingReview
  readonly feeId: string
  readonly durationId: string
  readonly originalLedgerIds: string[]
}

async function prepareSettleFixture(
  h: TaskHarness,
  sc: TaskScenario,
  u: UsageClient,
): Promise<SettleFixture> {
  const pending = await createPendingReview(h, u, sc, {
    model: 'frame-model-review-settle-reverse',
    taskKind: 'review_settle_reverse_frame',
    intentKey: 'usage-review-settle-reverse-1',
  })
  const before = await reviewDetail(h, sc, pending.reviewId)
  const byUnit = new Map(before.review.reservations.map((entry) => [entry.unit, entry]))
  return {
    pending,
    feeId: byUnit.get(FEE)!.id,
    durationId: byUnit.get(DURATION)!.id,
    originalLedgerIds: before.ledgerEntries.map((entry) => entry.id),
  }
}

async function settleApproved(h: TaskHarness, sc: TaskScenario, fixture: SettleFixture) {
  const approvedAmounts = [
    { reservationId: fixture.feeId, amount: 450, measuredQuantity: 5 },
    { reservationId: fixture.durationId, amount: 1200, measuredQuantity: 1200 },
  ]
  const response = await h.usage(
    sc,
    'POST',
    `/reviews/${fixture.pending.reviewId}/actions`,
    reviewActionBody(sc, sc.project.id, 'settle', 'review-approved-settle-1', approvedAmounts),
  )
  const settled = bodyOf(response, 200) as unknown as ReviewActionResult
  assert.equal(settled.review.status, 'settled')
  assert.equal(settled.action.beforeStatus, 'review_required')
  assert.equal(settled.action.afterStatus, 'settled')
  assert.equal(settled.accounts.find((account) => account.unit === FEE)?.settledAmount, 450)
  assert.equal(settled.accounts.find((account) => account.unit === DURATION)?.settledAmount, 1200)
  assert.equal(settled.accounts.find((account) => account.unit === FEE)?.reservedAmount, 0)
  assert.equal(settled.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  assert.equal(settled.reconciliation.consistent, true)
}

async function reversePartially(h: TaskHarness, sc: TaskScenario, fixture: SettleFixture) {
  const body = reviewActionBody(
    sc,
    sc.project.id,
    'reverse',
    'review-reverse-partial-1',
    [{ reservationId: fixture.feeId, amount: 100 }],
    2,
  )
  const response = await applyReviewAction(
    h,
    sc,
    fixture.pending.reviewId,
    body,
    'trace-budget-review-reverse-1',
  )
  const partial = bodyOf(response, 200) as unknown as ReviewActionResult
  assert.equal(partial.review.status, 'reversed')
  assert.equal(partial.action.beforeStatus, 'settled')
  assert.equal(partial.action.afterStatus, 'reversed')
  assert.equal(partial.action.traceId, 'trace-budget-review-reverse-1')
  assert.equal(partial.accounts.find((account) => account.unit === FEE)?.reversedAmount, 100)
  assert.equal(partial.reconciliation.consistent, true)
}

async function reverseRemaining(h: TaskHarness, sc: TaskScenario, fixture: SettleFixture): Promise<void> {
  const body = reviewActionBody(
    sc,
    sc.project.id,
    'reverse',
    'review-reverse-full-1',
    [
      { reservationId: fixture.feeId, amount: 350 },
      { reservationId: fixture.durationId, amount: 1200 },
    ],
    3,
  )
  const response = await h.usage(sc, 'POST', `/reviews/${fixture.pending.reviewId}/actions`, body)
  const remaining = bodyOf(response, 200) as unknown as ReviewActionResult
  assert.equal(remaining.review.status, 'reversed')
  assert.equal(remaining.action.beforeStatus, 'reversed')
  assert.equal(remaining.accounts.find((account) => account.unit === FEE)?.reversedAmount, 450)
  assert.equal(remaining.accounts.find((account) => account.unit === DURATION)?.reversedAmount, 1200)
  const afterFull = await reviewDetail(h, sc, fixture.pending.reviewId)
  assert.equal(afterFull.ledgerEntries.filter((entry) => entry.kind === 'reversal').length, 3)
  assert.ok(fixture.originalLedgerIds.every((id) => afterFull.ledgerEntries.some((entry) => entry.id === id)))
  assert.equal(afterFull.reconciliation.consistent, true)
}

async function assertOverReversalRejected(
  h: TaskHarness,
  sc: TaskScenario,
  fixture: SettleFixture,
): Promise<void> {
  const over = await h.usage(
    sc,
    'POST',
    `/reviews/${fixture.pending.reviewId}/actions`,
    reviewActionBody(
      sc,
      sc.project.id,
      'reverse',
      'review-reverse-over-1',
      [{ reservationId: fixture.feeId, amount: 1 }],
      4,
    ),
  )
  bodyOf(over, 409)
  assert.equal((over.body as { code: string }).code, 'REVERSAL_EXCEEDS_SETTLED')
  const afterOver = await reviewDetail(h, sc, fixture.pending.reviewId)
  assert.equal(afterOver.actions.length, 3)
  assert.equal(afterOver.reconciliation.consistent, true)
}

async function reversalScenario(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('cy')
  const u = usageClient(h)
  const fixture = await prepareSettleFixture(h, sc, u)
  await settleApproved(h, sc, fixture)
  await reversePartially(h, sc, fixture)
  await reverseRemaining(h, sc, fixture)
  await assertOverReversalRejected(h, sc, fixture)
}

export const actionReviewScenarios: readonly (readonly [string, (h: TaskHarness) => Promise<void>])[] = [
  ['同一待核项并发同键只生效一次，不同处置并发仅一个成功', concurrencyScenario],
  ['按批准金额结算后支持分次与全额冲正，超可冲正额明确拒绝', reversalScenario],
]

export async function checkReviewVersion(h: TaskHarness) {
  const sc = await h.scenario('ic')
  const pending = await createPendingReview(h, usageClient(h), sc, {
    model: 'version-model',
    taskKind: 'version_frame',
    intentKey: 'version-review',
  })
  const read = () => reviewDetail(h, sc, pending.reviewId)
  const submit = (body: unknown) => h.usage(sc, 'POST', '/reviews/' + pending.reviewId + '/actions', body)
  const initial = await read()
  const expectedVersion = initial.review.version
  const review = { ...reviewActionBody(sc, sc.project.id, 'review', 'manual-confirm'), expectedVersion }
  for (const version of [undefined, 0, -1, 1.5, '1', null, Number.MAX_SAFE_INTEGER + 1]) {
    bodyOf(await submit({ ...review, expectedVersion: version }), 400)
  }
  assert.deepEqual(await read(), initial)
  const result = bodyOf(await submit(review), 200)
  const confirmed = await read()
  assert.equal(confirmed.review.version, expectedVersion + 1)
  const stale = { ...review, action: 'release', idempotencyKey: 'stale-release' }
  for (const body of [
    stale,
    { ...review, expectedVersion: confirmed.review.version },
    { ...review, basis: 'changed' },
  ]) {
    assert.equal(bodyOf(await submit(body), 409).code, 'BUDGET_REVIEW_CONFLICT')
  }
  assert.deepEqual(await read(), confirmed)
  bodyOf(await submit({ ...stale, expectedVersion: confirmed.review.version }), 200)
  const closed = await read()
  assert.equal(closed.review.status, 'released')
  assert.deepEqual(bodyOf(await submit(review), 200), { ...result, replayed: true })
  assert.deepEqual(await read(), closed)
}

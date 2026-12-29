import assert from 'node:assert/strict'
import { jpegBody, taskOf, type TaskHarness, type TaskScenario } from './tasks-http-harness.mts'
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
  type ReviewQueueItem,
} from './budget-review-http-fixtures.mts'

async function missingMeasurementScenario(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('ic')
  const model = 'frame-model-review-queue'
  const u = usageClient(h)
  await u.configure(sc, {
    model,
    taskKind: 'review_queue_frame',
    limits: { fee: 5000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const created = taskOf(
    await h.createTask(sc, jpegBody('usage-review-queue-1', { taskKind: 'review_queue_frame' })),
    201,
  )
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.ok(accepted.executionId)
  h.simulator.setUsageTotals(accepted.executionId, [
    { unit: FEE, measured: null, estimated: 360, unknownCount: 1 },
    { unit: DURATION, measured: null, estimated: 1200, unknownCount: 1 },
  ])
  h.simulator.complete(accepted.executionId)
  assert.equal(taskOf(await h.postAction(sc, created.id, 'reconcile'), 200).status, 'succeeded')

  const response = await h.usage(sc, 'GET', `/reviews?projectId=${sc.project.id}&taskId=${created.id}`)
  const body = bodyOf(response, 200)
  assert.equal(body.status, 'ok')
  const reviews = body.reviews as { taskId: string; status: string; reason: string }[]
  assert.equal(reviews.length, 1)
  assert.equal(reviews[0]?.taskId, created.id)
  assert.equal(reviews[0]?.status, 'review_required')
  assert.match(reviews[0]?.reason ?? '', /^measured_usage_missing:/u)
}

async function assertRestartRetained(
  h: TaskHarness,
  sc: TaskScenario,
  pending: PendingReview,
): Promise<void> {
  await h.restart()
  const afterRestart = bodyOf(
    await h.usage(sc, 'GET', `/reviews?projectId=${sc.project.id}&taskId=${pending.taskId}`),
    200,
  )
  assert.equal((afterRestart.reviews as ReviewQueueItem[]).length, 1)
  assert.equal((afterRestart.reviews as ReviewQueueItem[])[0]?.status, 'review_required')
  assert.equal(
    (await reviewDetail(h, sc, pending.reviewId)).review.reason.startsWith('measured_usage_missing:'),
    true,
  )
}

async function assertPartialAfterRestart(
  h: TaskHarness,
  sc: TaskScenario,
  pending: PendingReview,
  originalLedgerIds: readonly string[],
): Promise<void> {
  h.simulator.setUsageTotals(pending.executionId, [
    { unit: FEE, measured: 360, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: null, estimated: 1200, unknownCount: 1 },
  ])
  taskOf(await h.postAction(sc, pending.taskId, 'reconcile'), 200)
  const partial = await reviewDetail(h, sc, pending.reviewId)
  assert.equal(partial.review.status, 'review_required')
  assert.equal(partial.review.reason, 'measured_usage_missing:compute_ms')
  assert.ok(partial.review.reservations.every((entry) => entry.status === 'reserved'))
  assert.ok(originalLedgerIds.every((id) => partial.ledgerEntries.some((entry) => entry.id === id)))
  assert.equal(partial.reconciliation.consistent, true)
}

async function assertClosedAfterRestart(
  h: TaskHarness,
  sc: TaskScenario,
  pending: PendingReview,
  originalLedgerIds: readonly string[],
): Promise<void> {
  h.simulator.setUsageTotals(pending.executionId, [
    { unit: FEE, measured: 400, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: 1300, estimated: null, unknownCount: 0 },
  ])
  taskOf(await h.postAction(sc, pending.taskId, 'reconcile'), 200)
  const closed = await reviewDetail(h, sc, pending.reviewId)
  assert.equal(closed.review.status, 'settled')
  assert.ok(closed.review.reservations.every((entry) => entry.status === 'settled'))
  assert.equal(closed.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  assert.ok(originalLedgerIds.every((id) => closed.ledgerEntries.some((entry) => entry.id === id)))
  assert.equal(closed.reconciliation.consistent, true)
  const pendingAfter = bodyOf(
    await h.usage(sc, 'GET', `/reviews?projectId=${sc.project.id}&taskId=${pending.taskId}`),
    200,
  )
  assert.equal((pendingAfter.reviews as ReviewQueueItem[]).length, 0)
  const settledAfter = bodyOf(
    await h.usage(sc, 'GET', `/reviews?projectId=${sc.project.id}&taskId=${pending.taskId}&status=settled`),
    200,
  )
  assert.equal((settledAfter.reviews as ReviewQueueItem[])[0]?.status, 'settled')
}

async function restartScenario(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('cy')
  const pending = await createPendingReview(h, usageClient(h), sc, {
    model: 'frame-model-review-restart',
    taskKind: 'review_restart_frame',
    intentKey: 'usage-review-restart-1',
  })
  const before = await reviewDetail(h, sc, pending.reviewId)
  assert.equal(before.review.status, 'review_required')
  assert.equal(before.reconciliation.consistent, true)
  const originalLedgerIds = before.ledgerEntries.map((entry) => entry.id)
  await assertRestartRetained(h, sc, pending)
  await assertPartialAfterRestart(h, sc, pending, originalLedgerIds)
  await assertClosedAfterRestart(h, sc, pending, originalLedgerIds)
}

async function assertSensitiveAuditRejected(
  h: TaskHarness,
  sc: TaskScenario,
  pending: PendingReview,
  initialLedgerCount: number,
): Promise<void> {
  for (const [field, value] of [
    ['reason', 'Bearer synthetic-secret'],
    ['basis', 'https://storage.example.test/object?signature=synthetic'],
    ['basis', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcDEF123'],
    ['basis', 'token=synthetic-secret'],
  ] as const) {
    const response = await h.usage(sc, 'POST', `/reviews/${pending.reviewId}/actions`, {
      ...reviewActionBody(sc, sc.project.id, 'review', `sensitive-${field}-${value.length}`),
      [field]: value,
    })
    bodyOf(response, 400)
  }
  const unchanged = await reviewDetail(h, sc, pending.reviewId)
  assert.equal(unchanged.review.status, 'review_required')
  assert.equal(unchanged.ledgerEntries.length, initialLedgerCount)
}

async function assertManualReviewAndReplay(
  h: TaskHarness,
  sc: TaskScenario,
  pending: PendingReview,
  reviewBody: Record<string, unknown>,
  traceId: string,
): Promise<void> {
  const reviewedResponse = await applyReviewAction(h, sc, pending.reviewId, reviewBody, traceId)
  const reviewed = bodyOf(reviewedResponse, 200) as unknown as ReviewActionResult
  assert.equal(reviewed.replayed, false)
  assert.equal(reviewed.review.status, 'reviewed')
  assert.match(reviewed.action.id, /^braction_/u)
  assert.equal(reviewed.action.actorUserId, sc.group.account.userId)
  assert.equal(reviewed.action.action, 'review')
  assert.equal(reviewed.action.reason, 'synthetic_review_reason')
  assert.equal(reviewed.action.basis, 'synthetic_review_basis')
  assert.equal(reviewed.action.idempotencyKey, 'budget-review-action-1')
  assert.equal(reviewed.action.traceId, traceId)
  assert.equal(reviewed.action.beforeStatus, 'review_required')
  assert.equal(reviewed.action.afterStatus, 'reviewed')
  assert.equal(reviewed.reconciliation.consistent, true)
  assert.equal(reviewed.ledgerEntries.filter((entry) => entry.kind === 'review_action').length, 1)

  const replayed = bodyOf(
    await applyReviewAction(h, sc, pending.reviewId, reviewBody),
    200,
  ) as unknown as ReviewActionResult
  assert.equal(replayed.replayed, true)
  assert.equal(replayed.action.id, reviewed.action.id)
  assert.equal((await reviewDetail(h, sc, pending.reviewId)).actions.length, 1)
  const conflict = await h.usage(sc, 'POST', `/reviews/${pending.reviewId}/actions`, {
    ...reviewBody,
    basis: 'synthetic_different_basis',
  })
  bodyOf(conflict, 409)
  assert.equal((conflict.body as { code: string }).code, 'BUDGET_REVIEW_CONFLICT')
}

async function assertReleaseAndReplay(
  h: TaskHarness,
  sc: TaskScenario,
  pending: PendingReview,
): Promise<void> {
  const releaseBody = reviewActionBody(sc, sc.project.id, 'release', 'budget-release-action-1', undefined, 2)
  const released = bodyOf(
    await applyReviewAction(h, sc, pending.reviewId, releaseBody, 'trace-budget-review-release'),
    200,
  ) as unknown as ReviewActionResult
  assert.equal(released.replayed, false)
  assert.equal(released.action.beforeStatus, 'reviewed')
  assert.equal(released.action.afterStatus, 'released')
  assert.equal(released.action.traceId, 'trace-budget-review-release')
  assert.ok(released.review.reservations.every((entry) => entry.status === 'released'))
  assert.equal(released.accounts.find((account) => account.unit === FEE)?.reservedAmount, 0)
  assert.equal(released.accounts.find((account) => account.unit === DURATION)?.reservedAmount, 0)
  assert.equal(released.ledgerEntries.filter((entry) => entry.kind === 'release').length, 2)
  assert.equal(released.ledgerEntries.filter((entry) => entry.kind === 'review_action').length, 2)
  assert.equal(released.reconciliation.consistent, true)

  const replayRelease = bodyOf(
    await applyReviewAction(h, sc, pending.reviewId, releaseBody),
    200,
  ) as unknown as ReviewActionResult
  assert.equal(replayRelease.replayed, true)
  assert.equal(replayRelease.action.id, released.action.id)
  const afterRelease = await h.usage(
    sc,
    'POST',
    `/reviews/${pending.reviewId}/actions`,
    reviewActionBody(sc, sc.project.id, 'review', 'budget-review-after-release', undefined, 3),
  )
  bodyOf(afterRelease, 409)
  assert.equal((afterRelease.body as { code: string }).code, 'BUDGET_REVIEW_CONFLICT')
}

async function manualReleaseScenario(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('ic')
  const pending = await createPendingReview(h, usageClient(h), sc, {
    model: 'frame-model-review-audit',
    taskKind: 'review_audit_frame',
    intentKey: 'usage-review-audit-1',
  })
  const initial = await reviewDetail(h, sc, pending.reviewId)
  await assertSensitiveAuditRejected(h, sc, pending, initial.ledgerEntries.length)
  const reviewBody = reviewActionBody(sc, sc.project.id, 'review', 'budget-review-action-1')
  await assertManualReviewAndReplay(h, sc, pending, reviewBody, 'trace-budget-review-001')
  await assertReleaseAndReplay(h, sc, pending)
}

async function assertZeroSettlement(h: TaskHarness, u: UsageClient, sc: TaskScenario): Promise<void> {
  const zero = await createPendingReview(h, u, sc, {
    model: 'frame-model-review-zero',
    taskKind: 'review_zero_frame',
    intentKey: 'usage-review-zero-1',
  })
  const zeroBefore = await reviewDetail(h, sc, zero.reviewId)
  const zeroAmounts = zeroBefore.review.reservations.map((entry) => ({
    reservationId: entry.id,
    amount: 0,
  }))
  const zeroSettled = bodyOf(
    await h.usage(
      sc,
      'POST',
      `/reviews/${zero.reviewId}/actions`,
      reviewActionBody(sc, sc.project.id, 'settle', 'review-zero-settle-1', zeroAmounts),
    ),
    200,
  ) as unknown as ReviewActionResult
  assert.equal(zeroSettled.review.status, 'settled')
  assert.ok(zeroSettled.review.reservations.every((entry) => entry.settledAmount === 0))
  assert.ok(zeroSettled.accounts.every((account) => account.settledAmount === 0))
  assert.equal(zeroSettled.reconciliation.consistent, true)
}

async function assertOverLimitRollback(h: TaskHarness, u: UsageClient, sc: TaskScenario): Promise<void> {
  const over = await createPendingReview(h, u, sc, {
    model: 'frame-model-review-over-limit',
    taskKind: 'review_over_limit_frame',
    intentKey: 'usage-review-over-limit-1',
    limits: { fee: 320, duration: 5000 },
  })
  const overBefore = await reviewDetail(h, sc, over.reviewId)
  const overIds = new Map(overBefore.review.reservations.map((entry) => [entry.unit, entry.id]))
  const overAmounts = [
    { reservationId: overIds.get(FEE)!, amount: 321 },
    { reservationId: overIds.get(DURATION)!, amount: 1000 },
  ]
  const overResponse = await h.usage(
    sc,
    'POST',
    `/reviews/${over.reviewId}/actions`,
    reviewActionBody(sc, sc.project.id, 'settle', 'review-over-limit-settle-1', overAmounts),
  )
  bodyOf(overResponse, 409)
  assert.equal((overResponse.body as { code: string }).code, 'BUDGET_EXCEEDED')
  const rolledBack = await reviewDetail(h, sc, over.reviewId)
  assert.equal(rolledBack.review.status, 'review_required')
  assert.equal(rolledBack.actions.length, 0)
  assert.equal(rolledBack.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  assert.ok(rolledBack.review.reservations.every((entry) => entry.status === 'reserved'))
  assert.equal(rolledBack.accounts.find((account) => account.unit === FEE)?.reservedAmount, 300)
  assert.equal(rolledBack.accounts.find((account) => account.unit === DURATION)?.reservedAmount, 1000)
  assert.equal(rolledBack.reconciliation.consistent, true)

  const retryAmounts = overAmounts.map((entry) =>
    entry.reservationId === overIds.get(FEE) ? { ...entry, amount: 320 } : entry,
  )
  const retried = bodyOf(
    await h.usage(
      sc,
      'POST',
      `/reviews/${over.reviewId}/actions`,
      reviewActionBody(sc, sc.project.id, 'settle', 'review-over-limit-retry-1', retryAmounts),
    ),
    200,
  ) as unknown as ReviewActionResult
  assert.equal(retried.review.status, 'settled')
  assert.equal(retried.reconciliation.consistent, true)
}

async function zeroAndOverLimitScenario(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('ic')
  const u = usageClient(h)
  await assertZeroSettlement(h, u, sc)
  await assertOverLimitRollback(h, u, sc)
}

export const queueReviewScenarios: readonly (readonly [string, (h: TaskHarness) => Promise<void>])[] = [
  ['缺实测值时进入可查询待核队列', missingMeasurementScenario],
  ['待核项跨重启保留，部分实测继续待核，补齐后自动结算并保持账本追加', restartScenario],
  ['人工核对和全额释放记录操作者与依据，幂等重放不重复生效且冲突明确', manualReleaseScenario],
  ['零金额批准可结算，批准额超过预算时整笔回滚且可重新批准', zeroAndOverLimitScenario],
]

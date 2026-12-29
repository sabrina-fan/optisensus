import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseUnifiedUsageDetail } from '../src/unified-usage.ts'
import {
  ASYNC_MODEL,
  COMPUTE,
  FEE,
  SYNC_MODEL,
  TOKENS_MODEL,
  account,
  budgetApi,
  configureModelBudget,
  createRule,
  putBudget,
  newModelScenario,
  platformUsage,
  submission,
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

type ModelReviewItem = {
  reviewId: string
  taskId: string
  projectId: string
  status: string
  reason: string
}

type ModelReviewDetail = {
  review: ModelReviewItem & {
    reservations: { status: string; reviewStatus?: string }[]
  }
  ledgerEntries: { kind: string }[]
  reconciliation: { consistent: boolean }
}

async function reviewQueue(
  sc: Parameters<typeof summary>[0],
  taskId: string,
  status = 'pending',
): Promise<ModelReviewItem[]> {
  const response = await budgetApi(sc, `/reviews?taskId=${taskId}&status=${status}`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { reviews: ModelReviewItem[] }).reviews
}

async function reviewDetail(sc: Parameters<typeof summary>[0], reviewId: string): Promise<ModelReviewDetail> {
  const response = await budgetApi(sc, `/reviews/${reviewId}`)
  assert.equal(response.status, 200, response.text)
  return response.body as unknown as ModelReviewDetail
}

useBudgetHarness()

test('tokens-only 与平台 unknown/详情失败时保留 reserved 并标 review_required', async () => {
  const tokens = await newModelScenario({ modelId: TOKENS_MODEL, usageShape: 'tokens-only' })
  await configureModelBudget(tokens, TOKENS_MODEL)
  // 故障注入：平台声称已结算，但只回传 token，必须拒绝缺费的明细。
  harness.simulator.setNextUsageOverride({ state: 'settled', quantity: 1 })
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
  // 单独确认未收费，不能仅凭异步取消释放。
  harness.simulator.setUsageOverride(pending.usageId, { state: 'released' })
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

test('统一用量详情解析严格、unknown 费用不伪造 0，跨命名空间访问被拒绝', async () => {
  const sc = await newModelScenario({ modelId: TOKENS_MODEL, usageShape: 'tokens-only' })
  // 模拟异常汇总：已结算一笔但收据缺费用，解析后未知值仍须保留。
  harness.simulator.setNextUsageOverride({ state: 'settled', quantity: 1 })
  const submitted = submission(await submit(sc, 'budget-usage-detail-1'))
  const invocation = submitted as unknown as { usageId: string; invocationId: string }
  const detail = await platformUsage(sc.group.namespace, `/v1/usage/${invocation.usageId}/detail`)
  assert.equal(detail.status, 200)
  const parsed = parseUnifiedUsageDetail(detail.body)
  assert.ok(parsed)
  assert.equal(parsed.usageId, invocation.usageId)
  assert.equal(parsed.subjectKind, 'model_invocation')
  assert.equal(parsed.subjectId, invocation.invocationId)
  assert.equal(parsed.state, 'settled')
  assert.equal(parsed.quantity, 1)
  assert.equal(parsed.receipts.length, 1)
  const feeTotal = parsed.totals.find((entry) => entry.unit === FEE)
  assert.ok(feeTotal)
  assert.equal(feeTotal.measured, null)
  assert.equal(feeTotal.unknownCount, 1)
  assert.notEqual(feeTotal.measured, 0)
  assert.equal(parsed.totals.find((entry) => entry.unit === 'input_tokens')?.measured, 4)
  assert.equal(parsed.totals.find((entry) => entry.unit === 'output_tokens')?.measured, 2)
  assert.equal(parsed.totals.find((entry) => entry.unit === 'total_tokens')?.measured, 6)
  const feeMeter = parsed.receipts[0]!.meters.find((meter) => meter.unit === FEE)
  assert.ok(feeMeter)
  assert.equal(feeMeter.quantity, null)
  assert.equal(parseUnifiedUsageDetail({ ...detail.body, totals: undefined }), undefined)
  assert.equal(parseUnifiedUsageDetail({ ...detail.body, receipts: undefined }), undefined)

  const summaryResponse = await platformUsage(sc.group.namespace, `/v1/usage/${invocation.usageId}`)
  assert.equal(summaryResponse.status, 200)
  assert.equal(summaryResponse.body.usageId, invocation.usageId)
  assert.equal(summaryResponse.body.state, 'settled')
  assert.equal('receipts' in summaryResponse.body, false)

  const foreign = await platformUsage('ns_foreign_synthetic', `/v1/usage/${invocation.usageId}`)
  assert.equal(foreign.status, 403)
  assert.equal(foreign.body.code, 'USAGE_ACCESS_DENIED')
  const foreignDetail = await platformUsage('ns_foreign_synthetic', `/v1/usage/${invocation.usageId}/detail`)
  assert.equal(foreignDetail.status, 403)
  assert.equal(foreignDetail.body.code, 'USAGE_ACCESS_DENIED')
  const missing = await platformUsage(sc.group.namespace, '/v1/usage/usage_missing_synthetic')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'USAGE_NOT_FOUND')
})

test('七单位回执中缺少必需实测，费用有实测也不能部分结算或当作零', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  for (const unit of [FEE, 'audio_ms']) await putBudget(sc, SYNC_MODEL, unit, 1000)
  await createRule(sc, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 100 },
    { unit: 'audio_ms', estimateAmount: 50 },
  ])
  const { usageId, invocationId } = submission(await submit(sc, 'required-meter-absent'))
  assert.ok(usageId)
  const response = await platformUsage(sc.group.namespace, `/v1/usage/${usageId}/detail`)
  const detail = parseUnifiedUsageDetail(response.body)
  assert.ok(detail)
  assert.equal(detail.totals.length, 7)
  assert.ok(detail.totals.some((t) => t.unit === FEE && t.measured !== null))
  assert.deepEqual(
    detail.totals.find((t) => t.unit === 'audio_ms'),
    { unit: 'audio_ms', measured: null, estimated: null, unknownCount: 0 },
  )
  const before = await assertReviewOnly(sc, usageId, 'measured_usage_missing:audio_ms')
  assert.equal(reservationsByUsage(before, usageId).length, 2)
  assert.ok(before.reservations.every((r) => r.measuredQuantity === null && r.settledAmount === 0))
  assert.equal(account(before, FEE).reservedAmount, 100)
  assert.equal(account(before, 'audio_ms').reservedAmount, 50)
  assert.equal((await harness.api(sc, `/invocations/${invocationId}`)).status, 200)
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
})

test('BPA-001 供应商未知、详情缺失和引用冲突均进入通用待核队列', async () => {
  for (const failure of ['unknown', 'detail', 'mismatch'] as const) {
    const sc = await newModelScenario({ modelId: SYNC_MODEL })
    await configureModelBudget(sc, SYNC_MODEL)
    if (failure === 'unknown') harness.simulator.setNextUsageOverride({ state: 'unknown' })
    if (failure === 'detail') harness.simulator.failNextUsageDetail(503, 'USAGE_UNAVAILABLE')
    if (failure === 'mismatch')
      harness.simulator.setNextUsageOverride({ usageId: 'usage_mismatch_synthetic' })
    const response = await submit(sc, `budget-review-${failure}-1`)
    assert.equal(response.status, 202, response.text)
    const usageId = (response.body as { invocation: { usageId: string } }).invocation.usageId
    const view = await summary(sc)
    const taskId = reservationsByUsage(view, usageId)[0]!.taskId
    const reviews = await reviewQueue(sc, taskId)
    assert.equal(reviews.length, 1, `${failure}: 待核队列应有一条`)
    assert.equal(reviews[0]?.status, 'review_required')
    assert.equal(reviews[0]?.projectId, '')
    assert.equal(
      reviews[0]?.reason,
      failure === 'unknown'
        ? 'platform_usage_unknown'
        : failure === 'detail'
          ? 'usage_detail_unavailable:platform_unavailable'
          : 'usage_reference_mismatch',
    )
    const detail = await reviewDetail(sc, reviews[0]!.reviewId)
    assert.equal(detail.review.status, 'review_required')
    assert.ok(detail.review.reservations.every((entry) => entry.status === 'reserved'))
    assert.equal(detail.reconciliation.consistent, true)
  }
})

test('BPA-001 供应商回执丢失先进入待核，迟到同键重试结算后自动关闭待核项', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  harness.simulator.loseNextResponseAfterCommit()
  const lost = await submit(sc, 'budget-review-late-1')
  assert.ok(lost.status >= 500, lost.text)
  const before = await summary(sc)
  const taskId = before.reservations[0]!.taskId
  const pending = await reviewQueue(sc, taskId)
  assert.equal(pending.length, 1)
  assert.equal(pending[0]?.status, 'review_required')
  const beforeDetail = await reviewDetail(sc, pending[0]!.reviewId)
  assert.ok(beforeDetail.review.reservations.every((entry) => entry.status === 'reserved'))
  assert.equal(beforeDetail.reconciliation.consistent, true)

  const retried = await submit(sc, 'budget-review-late-1')
  assert.equal(retried.status, 200, retried.text)
  const after = await summary(sc)
  assert.ok(
    after.reservations
      .filter((entry) => entry.taskId === taskId)
      .every((entry) => entry.status === 'settled'),
  )
  assert.equal((await reviewQueue(sc, taskId)).length, 0)
  const closed = await reviewQueue(sc, taskId, 'settled')
  assert.equal(closed.length, 1)
  assert.equal(closed[0]?.reviewId, pending[0]?.reviewId)
  const afterDetail = await reviewDetail(sc, pending[0]!.reviewId)
  assert.equal(afterDetail.review.status, 'settled')
  assert.ok(afterDetail.review.reservations.every((entry) => entry.status === 'settled'))
  assert.equal(afterDetail.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  assert.equal(afterDetail.reconciliation.consistent, true)
})

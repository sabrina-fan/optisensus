import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseModelSse, seedLProfile } from './support/mp-005-l-fixtures.mts'
import { submitBody } from './support/mp-005-test-support.mts'
import {
  ASYNC_MODEL,
  COMPUTE,
  FEE,
  SYNC_MODEL,
  account,
  configureModelBudget,
  createRule,
  newModelScenario,
  putBudget,
  reservationsByUsage,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
  type SummaryView,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

function assertReservedWithReview(view: SummaryView, reason: string): void {
  assert.equal(view.reservations.length, 2)
  assert.ok(view.reservations.every((entry) => entry.status === 'reserved'))
  const reviews = view.ledgerEntries.filter((entry) => entry.kind === 'review')
  assert.equal(reviews.length, 2)
  assert.ok(reviews.every((entry) => entry.reason === reason))
  assert.equal(
    view.ledgerEntries.some((entry) => entry.kind === 'settle' || entry.kind === 'release'),
    false,
  )
}

test('平台明确 4xx 拒绝时释放预留，不按 0 结算', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  const response = await submit(sc, 'budget-platform-403-1')
  assert.equal(response.status, 403, response.text)
  assert.equal((response.body as { code: string }).code, 'MODEL_ACCESS_DENIED')
  const view = await summary(sc)
  assert.equal(view.reservations.length, 2)
  assert.ok(view.reservations.every((entry) => entry.status === 'released'))
  assert.ok(
    view.reservations.every((entry) => entry.releaseReason === 'platform_rejected:MODEL_ACCESS_DENIED'),
  )
  assert.deepEqual(view.ledgerEntries.map((entry) => entry.kind).sort(), [
    'release',
    'release',
    'reserve',
    'reserve',
  ])
  assert.equal(account(view, FEE, SYNC_MODEL).reservedAmount, 0)
  assert.equal(account(view, COMPUTE, SYNC_MODEL).settledAmount, 0)
})

test('平台 5xx/429 结果未知时保留 reserved 并标 review_required', async () => {
  const unavailable = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(unavailable, SYNC_MODEL)
  harness.simulator.failNextSubmit(503, 'MODEL_PROVIDER_UNAVAILABLE')
  const failed = await submit(unavailable, 'budget-platform-503-1')
  assert.equal(failed.status, 503, failed.text)
  assertReservedWithReview(await summary(unavailable), 'call_outcome_unknown:platform_unavailable')

  const limited = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(limited, SYNC_MODEL)
  harness.simulator.failNextSubmit(429, 'MODEL_RATE_LIMITED')
  const rateLimited = await submit(limited, 'budget-platform-429-1')
  assert.equal(rateLimited.status, 429, rateLimited.text)
  assertReservedWithReview(await summary(limited), 'call_outcome_unknown:model_rate_limited')
})

test('平台未返回 usageId 时保留 reserved 并标 usage_reference_missing', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  harness.simulator.omitNextInvocationUsageId()
  const response = await submit(sc, 'budget-missing-usage-1')
  assert.equal(response.status, 202, response.text)
  const invocation = (
    response.body as { invocation: { invocationId: string; status: string; usageId: string | null } }
  ).invocation
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.usageId, null)
  assertReservedWithReview(await summary(sc), 'usage_reference_missing')
})

test('用量详情 usageId 不一致时保留 reserved 并标 usage_reference_mismatch', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  harness.simulator.setNextUsageOverride({ usageId: 'usage_mismatch_synthetic' })
  const response = await submit(sc, 'budget-detail-mismatch-1')
  assert.equal(response.status, 202, response.text)
  const invocation = (response.body as { invocation: { usageId: string } }).invocation
  const view = await summary(sc)
  const reservations = reservationsByUsage(view, invocation.usageId)
  assert.equal(reservations.length, 2)
  assert.ok(reservations.every((entry) => entry.status === 'reserved'))
  assert.ok(
    view.ledgerEntries.some(
      (entry) => entry.kind === 'review' && entry.reason === 'usage_reference_mismatch',
    ),
  )
  assert.equal(
    view.ledgerEntries.some((entry) => entry.kind === 'settle'),
    false,
  )
  assert.equal(account(view, COMPUTE, SYNC_MODEL).settledAmount, 0)
})

test('流式中断保留 reserved 并标 review，不按 0 结算或释放', async () => {
  const sc = await harness.newScenario('ic')
  seedLProfile(harness.simulator, sc.group.namespace, {
    profileKey: 'stream-interrupt',
    modelId: 'vendor-l-stream-interrupt-v1',
  })
  const model = 'vendor-l-stream-interrupt-v1'
  await putBudget(sc, model, FEE, 1_000_000)
  await putBudget(sc, model, COMPUTE, 1_000_000)
  await createRule(sc, 'model_invocation', 'text.generate', model, [
    { unit: FEE, estimateAmount: 100 },
    { unit: COMPUTE, estimateAmount: 50 },
  ])
  const response = await harness.api(sc, '/invocations/stream', {
    method: 'POST',
    headers: { Accept: 'text/event-stream' },
    body: submitBody('budget-stream-interrupt-1', {
      profileKey: 'stream-interrupt',
      parameters: { prompt: '合成断流' },
      input: { stream: true, messages: [{ role: 'user', content: '断流输入' }] },
    }),
  })
  assert.equal(response.status, 200, response.text)
  const events = parseModelSse(response.text)
  assert.deepEqual(
    events.map((item) => item.event),
    ['chunk', 'completed'],
  )
  const invocation = events.at(-1)?.data.invocation as {
    status: string
    usageId: string
  }
  assert.equal(invocation.status, 'interrupted')
  const view = await summary(sc)
  const reservations = reservationsByUsage(view, invocation.usageId)
  assert.equal(reservations.length, 2)
  assert.ok(reservations.every((entry) => entry.status === 'reserved'))
  assert.ok(
    view.ledgerEntries.some((entry) => entry.kind === 'review' && entry.reason === 'platform_usage_unknown'),
  )
  assert.equal(
    view.ledgerEntries.some((entry) => entry.kind === 'settle' || entry.kind === 'release'),
    false,
  )
})

test('重复终态通知并发到达时只结算一次且不重复扣费', async () => {
  const sc = await newModelScenario({ modelId: ASYNC_MODEL })
  await configureModelBudget(sc, ASYNC_MODEL)
  const submitted = await submit(sc, 'budget-async-duplicate-1')
  assert.equal(submitted.status, 202, submitted.text)
  const pending = (submitted.body as { invocation: { invocationId: string; usageId: string } }).invocation
  const responses = await Promise.all(
    Array.from({ length: 4 }, () => harness.api(sc, `/invocations/${pending.invocationId}`)),
  )
  for (const response of responses) {
    assert.equal(response.status, 200, response.text)
    assert.equal((response.body as { invocation: { status: string } }).invocation.status, 'succeeded')
  }
  const view = await summary(sc)
  const reservations = reservationsByUsage(view, pending.usageId)
  assert.equal(reservations.length, 2)
  assert.ok(reservations.every((entry) => entry.status === 'settled'))
  assert.equal(view.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  assert.equal(account(view, COMPUTE, ASYNC_MODEL).settledAmount, 17)
  const ledgerIds = view.ledgerEntries.map((entry) => entry.id).join(',')
  const replay = await harness.api(sc, `/invocations/${pending.invocationId}`)
  assert.equal(replay.status, 200, replay.text)
  const final = await summary(sc)
  assert.equal(final.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  assert.equal(account(final, COMPUTE, ASYNC_MODEL).settledAmount, 17)
})

test('模型提交明确拒绝无效配置时释放两项预留，公开错误仍脱敏', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  harness.simulator.failNextSubmit(400, 'MODEL_CONFIG_INVALID')
  const response = await submit(sc, 'budget-invalid-config')
  assert.equal(response.status, 503, response.text)
  assert.partialDeepStrictEqual(response.body, {
    code: 'MODEL_CONFIG_UNAVAILABLE',
    message: '模型配置暂不可用',
  })
  const view = await summary(sc)
  assert.deepEqual(
    view.reservations.map((row) => row.status),
    ['released', 'released'],
  )
  assert.deepEqual(view.ledgerEntries.map((row) => row.kind).sort(), [
    'release',
    'release',
    'reserve',
    'reserve',
  ])
  for (const unit of [FEE, COMPUTE]) {
    assert.equal(account(view, unit, SYNC_MODEL).reservedAmount, 0)
    assert.equal(account(view, unit, SYNC_MODEL).settledAmount, 0)
  }
})

test('配置服务 500 和同码 503 不足以证明模型未受理', async () => {
  for (const [status, code, reason] of [
    [500, 'MODEL_CONFIG_UNAVAILABLE', 'model_config_unavailable'],
    [503, 'MODEL_CONFIG_INVALID', 'platform_unavailable'],
  ] as const) {
    const sc = await newModelScenario({ modelId: SYNC_MODEL })
    await configureModelBudget(sc, SYNC_MODEL)
    harness.simulator.failNextSubmit(status, code)
    const response = await submit(sc, 'budget-config-unknown-' + status)
    assert.equal(response.status, 503, response.text)
    assertReservedWithReview(await summary(sc), 'call_outcome_unknown:' + reason)
  }
})

test('丢失受理回执后查单返回 400 MODEL_CONFIG_INVALID 仍待核，恢复原单只结算一次', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const key = 'lost-config-lookup'
  harness.simulator.loseNextResponseAfterCommit()
  assert.equal((await submit(sc, key)).status, 503)
  const before = await summary(sc)
  assert.equal(before.totals.reservedAmount, 150)
  const start = harness.simulator.requests.length
  harness.simulator.failNextLookup(400, 'MODEL_CONFIG_INVALID')
  const lookup = await submit(sc, key)
  assert.equal(lookup.status, 503, lookup.text)
  const pending = await summary(sc)
  assert.equal(pending.totals.reservedAmount, 150)
  assert.ok(pending.ledgerEntries.some((entry) => entry.kind === 'review'))
  assert.ok(pending.ledgerEntries.every((entry) => entry.kind !== 'release'))
  assert.equal((await submit(sc, key)).status, 200)
  assert.ok(harness.simulator.requests.slice(start).every((req) => req.method === 'GET'))
  const recovered = await summary(sc)
  assert.equal(recovered.totals.reservedAmount, 0)
  assert.equal(recovered.totals.settledAmount, 17)
})

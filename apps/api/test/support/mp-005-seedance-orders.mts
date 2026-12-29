import assert from 'node:assert/strict'
import { fundVideo, videoPrice } from './ic-video-price.mts'
import { projectModelsPath } from './mp-005-harness.mts'
import { assertApiError } from './mp-005-test-support.mts'
import { usagePath, type SummaryView } from './budgeted-call-http-fixtures.mts'
import { postGeneration, type GenerationFixture } from './mp-005-generation-flow.mts'

const models = new Map([
  ['seedance-video', 'vendor-l-seedance-v1'],
  ['seedance-video-async', 'vendor-l-seedance-async-v1'],
])

export async function fundSeedance(fx: GenerationFixture) {
  for (const [profile, model] of models) {
    videoPrice(fx.harness.simulator, profile, true)
    await fundVideo(fx.harness.base, fx.sc.group, model)
  }
}

export function video(fx: GenerationFixture, action: string, body?: unknown) {
  return fx.harness.request(projectModelsPath(fx.sc, fx.projectA.id, '/generate/video/' + action), {
    cookie: fx.sc.group.account.cookie,
    ...(body !== undefined && { method: 'POST', body }),
  })
}

export async function summary(fx: GenerationFixture) {
  const raw = await fx.harness.request(usagePath(fx.sc, '/summary'), { cookie: fx.sc.group.account.cookie })
  assert.equal(raw.status, 200, raw.text)
  return raw.body as SummaryView
}

export async function confirm(
  fx: GenerationFixture,
  request: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const modelId = models.get(String(request.profileKey))
  assert.ok(modelId)
  const bound = { ...request, expectedModel: { modelId, configVersion: 1 } }
  const { simulator } = fx.harness
  const start = simulator.requests.length
  const before = await summary(fx)
  const rejected = await postGeneration(fx, fx.projectA.id, bound)
  assertApiError(rejected, 409, 'PRICE_CHANGED', '请先核对并确认视频费用')
  assert.equal(simulator.requests.length, start)
  const raw = await video(fx, 'quote', bound)
  assert.equal(raw.status, 200, raw.text)
  const { quote } = raw.body as { quote: { confirmation: string } }
  assert.partialDeepStrictEqual(quote, { estimate: 100, priceVersion: 'known-1', overrunRisk: false })
  assert.match(quote.confirmation, /^[a-f0-9]{64}$/u)
  assert.deepEqual(
    simulator.requests.slice(start).map((r) => r.path),
    ['/v1/models/capabilities', '/v1/models/cost/quote'],
  )
  assert.deepEqual(await summary(fx), before)
  return { ...bound, confirmation: quote.confirmation }
}

type Order = { taskId: string; idempotencyKey: string }
export async function assertOrder(
  fx: GenerationFixture,
  request: Record<string, unknown>,
  status: 'succeeded' | 'cancelled' | 'unknown' | 'missing' | 'pending',
  invocationId?: string,
) {
  const history = await video(fx, 'orders')
  assert.equal(history.status, 200, history.text)
  const matches = (history.body as { orders: Order[] }).orders.filter(
    (o) => o.idempotencyKey === request.idempotencyKey,
  )
  assert.equal(matches.length, 1)
  const [order] = matches
  assert.ok(order)
  const settled = status === 'succeeded' || status === 'cancelled'
  const model = models.get(String(request.profileKey))
  assert.ok(model)
  assert.partialDeepStrictEqual(order, {
    model,
    profileKey: request.profileKey,
    configVersion: 1,
    resolution: request.resolution,
    ...(status === 'missing'
      ? { state: 'submitting' }
      : { invocationId, invocationStatus: status, state: settled ? 'confirmed' : 'accepted' }),
    fee: {
      estimate: 100,
      priceVersion: 'known-1',
      gross: settled ? 100 : null,
      net: settled ? 100 : null,
      refunded: 0,
    },
  })
  return assertLedger(await summary(fx), order, model, settled)
}

function assertLedger(view: SummaryView, order: Order, model: string, settled: boolean) {
  const holds = view.reservations.filter((r) => r.taskId === order.taskId)
  assert.equal(holds.length, 1)
  assert.partialDeepStrictEqual(holds[0], {
    model,
    unit: 'provider_fee_micros',
    status: settled ? 'settled' : 'reserved',
    estimatedAmount: 100,
    settledAmount: settled ? 100 : 0,
    estimatedAmountCny: { currency: 'CNY', amount: '0.000100' },
    settledAmountCny: { currency: 'CNY', amount: settled ? '0.000100' : '0.000000' },
  })
  const entries = view.ledgerEntries.filter((e) => e.taskId === order.taskId)
  assert.equal(entries.length, settled ? 3 : 2)
  assert.partialDeepStrictEqual(
    entries.find((e) => e.kind === 'review'),
    { reason: 'video_order', reservedDelta: 0, settledDelta: 0 },
  )
  assert.partialDeepStrictEqual(
    entries.find((e) => e.kind === 'reserve'),
    { reservedDelta: 100, settledDelta: 0 },
  )
  if (settled)
    assert.partialDeepStrictEqual(
      entries.find((e) => e.kind === 'settle'),
      { reservedDelta: -100, settledDelta: 100 },
    )
  return entries
}

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test, { type TestContext } from 'node:test'
import { cny, fixture, modelId, profileKey, credentialAlias } from './qa-model-cost-runtime.mts'

type Fixture = Awaited<ReturnType<typeof fixture>>
type Order = Awaited<ReturnType<typeof createOrder>>
type Settlement = Awaited<ReturnType<typeof confirm>>

async function createOrder({ client, caller, count, post }: Fixture) {
  const price = {
    profileKey,
    modelId,
    priceVersion: 'seed-v1',
    effectiveAt: '2020-01-01T00:00:00.000Z',
    resolution: '720p',
    inputType: 'text',
    unit: 'total_tokens',
    unitPriceCny: cny('65'),
    perUnits: 1000000,
    estimateUnits: 10000,
    minimumUnits: 0,
    estimateBasis: 'second',
    limitCny: cny('20'),
  }
  await post('cost/prices', price)
  const request = {
    profileKey,
    purpose: 'media.generate',
    idempotencyKey: randomUUID(),
    parameters: { prompt: '合成片段', durationSec: 5 },
    input: {
      generation: { kind: 'video', resolution: '720p', aspectRatio: '16:9', count: 1, references: [] },
    },
  }
  const quote = await client.quoteCost(caller, request, randomUUID())
  assert.deepEqual(quote, { priceVersion: 'seed-v1', estimatedCny: cny('3.250000') })
  assert.equal(count(), 0)
  const locked = { ...request, expectedPriceVersion: quote.priceVersion }
  const { invocation } = await client.submitInvocation(caller, locked, randomUUID())
  assert.equal(invocation.status, 'succeeded')
  const { usageId, providerRequestId } = invocation
  assert.ok(usageId && providerRequestId)
  const cost = () => client.getUsageCost(caller, usageId, randomUUID())
  const pending = {
    usageId,
    subjectKind: 'model_invocation',
    subjectId: invocation.invocationId,
    state: 'pending',
    ...quote,
    calculatedCny: cny('3.250000'),
    chargedCny: null,
  }
  assert.deepEqual(await cost(), pending)
  return { usageId, providerRequestId, price, request, locked, pending, cost }
}

async function confirm(
  { client, caller, post }: Fixture,
  { usageId, providerRequestId, price, pending, cost }: Order,
) {
  const bill = {
    usageId,
    credentialAlias,
    providerRequestId,
    billId: 'synthetic-line',
    chargedCny: cny('3.10'),
  }
  const detail = await client.getUsageDetail(caller, usageId, randomUUID())
  assert.equal(detail.receipts.length, 1)
  assert.equal(detail.totals.find((row) => row.unit === 'total_tokens')?.measured, 50000)
  assert.equal(detail.state, 'unknown')
  await assert.rejects(client.getUsageCost({ ...caller, actorId: randomUUID() }, usageId, randomUUID()), {
    code: 'USAGE_NOT_FOUND',
    status: 404,
  })
  await post('cost/bills', bill, 403, false)
  await post('cost/prices', price, 403, false)
  await post('cost/bills', { ...bill, providerRequestId: 'wrong-order' }, 409)
  assert.deepEqual(await cost(), pending)
  const responses = await Promise.all([post('cost/bills', bill), post('cost/bills', bill)])
  for (const result of responses)
    assert.partialDeepStrictEqual(result, {
      account: { reservedCny: cny('0.000000'), chargedCny: cny('3.100000') },
      reconciliation: {
        usageId,
        priceVersion: 'seed-v1',
        state: 'confirmed',
        direction: 'below',
        differenceCny: cny('0.150000'),
      },
    })
  const confirmed = { ...pending, state: 'confirmed', chargedCny: cny('3.100000') }
  assert.deepEqual(await cost(), confirmed)
  assert.equal((await client.getUsageDetail(caller, usageId, randomUUID())).state, 'settled')
  return { bill, confirmed }
}

async function rotate(
  t: TestContext,
  { post, client, caller, count, stale }: Fixture,
  { usageId, price, request, locked, cost }: Order,
  { confirmed }: Settlement,
) {
  await post('cost/prices', {
    ...price,
    priceVersion: 'seed-v2',
    unitPriceCny: cny('70'),
    effectiveAt: '2021-01-01T00:00:00.000Z',
  })
  const next = { ...request, idempotencyKey: randomUUID() }
  const updated = await client.quoteCost(caller, next, randomUUID())
  assert.deepEqual(updated, { priceVersion: 'seed-v2', estimatedCny: cny('3.500000') })
  const repeated = await client.submitInvocation(caller, locked, randomUUID())
  assert.ok(repeated.replayed)
  assert.equal(repeated.invocation.usageId, usageId)
  assert.deepEqual(await cost(), confirmed)
  const outdated = { ...next, expectedPriceVersion: locked.expectedPriceVersion }
  await stale(outdated)
  await assert.rejects(client.submitInvocation(caller, outdated, randomUUID()), (error: unknown) => {
    assert.ok(error instanceof Error && error.name === 'AccessError' && 'code' in error && 'status' in error)
    t.diagnostic('旧报价拒绝 ' + String(error.status) + ' ' + String(error.code))
    assert.equal(error.status, 409)
    assert.equal(error.code, 'PRICE_CHANGED')
    assert.match(error.message, /重新核价/u)
    return true
  })
  assert.equal(count(), 1)
  return { next, updated }
}

async function conflictAndResubmit(
  { post, client, caller, count }: Fixture,
  { usageId, pending, cost }: Order,
  { bill }: Settlement,
  { next, updated }: Awaited<ReturnType<typeof rotate>>,
) {
  const conflict = await post('cost/bills', {
    ...bill,
    billId: 'synthetic-different-line',
    chargedCny: cny('3.20'),
  })
  assert.partialDeepStrictEqual(conflict, {
    account: { reservedCny: cny('3.250000'), chargedCny: cny('0.000000') },
  })
  await post('cost/bills', bill)
  assert.deepEqual(await cost(), { ...pending, state: 'conflict' })
  assert.equal((await client.getUsageDetail(caller, usageId, randomUUID())).state, 'unknown')
  assert.equal(count(), 1)
  const second = await client.submitInvocation(
    caller,
    { ...next, expectedPriceVersion: updated.priceVersion },
    randomUUID(),
  )
  assert.equal(second.replayed, false)
  assert.ok(second.invocation.usageId)
  assert.notEqual(second.invocation.usageId, usageId)
  assert.deepEqual(await client.getUsageCost(caller, second.invocation.usageId, randomUUID()), {
    ...pending,
    ...updated,
    calculatedCny: cny('3.500000'),
    usageId: second.invocation.usageId,
    subjectId: second.invocation.invocationId,
  })
  assert.deepEqual(await cost(), { ...pending, state: 'conflict' })
  assert.equal(count(), 2)
}

test('MP-COST 业务模型网关与中台真实核价、实扣和账单冲突', async (t) => {
  const f = await fixture(t)
  const order = await createOrder(f)
  const settlement = await confirm(f, order)
  const rotation = await rotate(t, f, order, settlement)
  await conflictAndResubmit(f, order, settlement, rotation)
})

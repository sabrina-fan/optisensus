import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import { generationBody, postGeneration, type GenerationFixture } from './mp-005-generation-flow.mts'
import { startCombinedProxy } from './remake-http-proxy.mts'
import { videoPrice } from './ic-video-price.mts'

const money = (amount: string) => ({ currency: 'CNY', amount })
const zero = money('0.000000')
const calculatedCny = money('0.000120')
const chargedCny = money('0.000100')
const refundedCny = money('0.000040')
const netCny = money('0.000060')
const pending = { state: 'pending', calculatedCny, chargedCny: null }
const confirmed = { state: 'confirmed', calculatedCny, chargedCny }
const refunded = { ...confirmed, refundedCny }
const conflict = { ...pending, state: 'conflict' }
type Summary = () => Promise<{ accounts: unknown[]; reservations: unknown[]; ledgerEntries: unknown[] }>

async function mockBill(t: TestContext, f: GenerationFixture, usageId: string, subjectId: string) {
  const bill = { current: pending as Record<string, unknown> }
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(
      JSON.stringify({
        usageId,
        subjectId,
        subjectKind: 'model_invocation',
        estimatedCny: null,
        priceVersion: 'unknown-1',
        priceSource: 'unknown',
        ...bill.current,
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const proxy = await startCombinedProxy((path) =>
    path === '/v1/usage/' + usageId + '/cost' ? 'http://127.0.0.1:' + address.port : f.harness.simulator.url,
  )
  t.after(proxy.close)
  f.harness.setEnv({ TC_PLATFORM_BASE_URL: proxy.url })
  await f.harness.restart()
  return bill
}

export async function checkImageReceipt(
  t: TestContext,
  f: GenerationFixture,
  summary: Summary,
  state: 'settled' | 'unknown',
) {
  const { replay, budget, usageId } = await openReceipt(t, f, summary)
  const sim = f.harness.simulator
  assert.partialDeepStrictEqual((await replay(pending)).reservations, [
    { ...budget, cost: { ...pending, netCny: null } },
  ])
  const settled = await replay(confirmed)
  assert.partialDeepStrictEqual(settled.reservations, [
    {
      ...budget,
      status: 'settled',
      settledAmountCny: zero,
      cost: { ...confirmed, netCny: chargedCny },
    },
  ])
  await checkRefunds(replay, settled.ledgerEntries, budget)
  sim.setUsageOverride(usageId, { state })
  const disputed = {
    ...budget,
    settledAmountCny: zero,
    cost: { ...conflict, netCny: null },
    lastConfirmedCost: { ...refunded, netCny },
  }
  const firstConflict = await replay(conflict)
  assert.partialDeepStrictEqual(firstConflict.reservations, [disputed])
  assert.deepEqual(firstConflict.ledgerEntries, settled.ledgerEntries)
  sim.setUsageOverride(usageId, undefined)
  await f.harness.restart()
  for (const next of [conflict, older, pending]) {
    const view = await replay(next)
    assert.deepEqual(view.reservations, firstConflict.reservations)
    assert.deepEqual(view.ledgerEntries, settled.ledgerEntries)
  }
  assert.equal(
    sim.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations').length,
    1,
  )
}

const older = { ...confirmed, refundedCny: money('0.000010') }

async function checkRefunds(
  replay: (next: Record<string, unknown>) => ReturnType<Summary>,
  entries: unknown[],
  budget: object,
) {
  const lastConfirmedCost = { ...refunded, netCny }
  for (const next of [
    refunded,
    older,
    pending,
    { ...conflict, subjectId: 'other-invocation' },
    { ...conflict, priceVersion: 'other-price' },
  ]) {
    const view = await replay(next)
    assert.partialDeepStrictEqual(view.reservations, [{ ...budget, cost: lastConfirmedCost }])
    assert.deepEqual(view.ledgerEntries, entries)
  }
}

async function openReceipt(t: TestContext, f: GenerationFixture, summary: Summary) {
  const sim = f.harness.simulator
  videoPrice(sim, 'image-default')
  const image = generationBody('image-receipt', {
    count: 1,
    aspectRatio: '16:9',
    expectedModel: { modelId: 'vendor-l-image-v1', configVersion: 1 },
  })
  const send = () => postGeneration(f, f.projectA.id, image)
  const result = await send()
  assert.equal(result.status, 202, result.text)
  const {
    invocation: { usageId, invocationId },
  } = result.body as { invocation: { usageId: string; invocationId: string } }
  const budget = { meterOnly: true, usageId, estimatedAmount: 0, settledAmount: 0, reversedAmount: 0 }
  const before = await summary()
  assert.partialDeepStrictEqual(before.reservations, [
    {
      ...budget,
      settledAmountCny: null,
      cost: { state: 'pending', calculatedCny: null, chargedCny: null, netCny: null },
    },
  ])
  assert.partialDeepStrictEqual(before.accounts, [{ limitAmount: 1, reservedAmount: 0, settledAmount: 0 }])
  const bill = await mockBill(t, f, usageId, invocationId)
  async function replay(next: Record<string, unknown>) {
    bill.current = next
    const found = await send()
    assert.equal(found.status, 200, found.text)
    assert.partialDeepStrictEqual(found.body, { replayed: true, invocation: { usageId, invocationId } })
    const view = await summary()
    assert.deepEqual(view.accounts, before.accounts)
    assert.equal(view.reservations.length, 1)
    return view
  }
  return { replay, budget, usageId }
}

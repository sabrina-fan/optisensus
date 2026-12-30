import { it, expect, vi, afterEach } from 'vitest'
import { ModelGatewayClient } from '../src/model-gateway.client.ts'
import { pricedRequest } from '../src/model-price-binding.ts'
import { handle } from './support/budgeted-call-failure-fixtures.mts'
import type { BudgetReservationRecord } from '../src/budget-records.ts'

afterEach(() => {
  vi.unstubAllEnvs()
})

it('QA-CHANNEL 旧预留缺报价沿用原金额，绑定后仅沿用原价版本，真实变价仍拒绝', async () => {
  const fee = {
    unit: 'provider_fee_micros',
    feeCurrency: 'CNY',
    estimatedAmount: 100,
    multiplierNumerator: 1,
    multiplierDenominator: 1,
  } as BudgetReservationRecord
  const order = { ...handle, reservations: [fee] }
  const input = {
    purpose: 'media.generate',
    profileKey: 'image-default',
    parameters: {},
    input: {},
    idempotencyKey: 'old',
  }
  const client = new ModelGatewayClient({ baseUrl: 'http://127.0.0.1', timeoutMs: 100 }, undefined)
  client.quoteCost = async (_caller, request) => {
    expect(request).not.toHaveProperty('expectedPriceVersion')
    return { estimatedCny: null, priceSource: 'unknown', priceVersion: 'unknown-1' }
  }
  vi.stubEnv('OPTISENSUS_MODEL_METER_ONLY', undefined)
  await expect(pricedRequest(client, order, input, 'trace')).rejects.toMatchObject({ code: 'PRICE_CHANGED' })
  vi.stubEnv('OPTISENSUS_MODEL_METER_ONLY', 'true')
  const pinned = await pricedRequest(client, order, input, 'trace')
  expect(pinned.expectedPriceVersion).toBe('unknown-1')
  expect(fee.estimatedAmount).toBe(100)
  await expect(
    pricedRequest(client, order, { ...input, expectedPriceVersion: 'old-price' }, 'trace'),
  ).rejects.toMatchObject({ code: 'PRICE_CHANGED' })
  client.quoteCost = async () => ({
    estimatedCny: { currency: 'CNY', amount: '0.000101' },
    priceVersion: 'v3',
  })
  await expect(pricedRequest(client, order, input, 'trace')).rejects.toMatchObject({ code: 'PRICE_CHANGED' })
  const bound = { ...fee, metadata: { modelRequestDigest: 'bound', modelPriceVersion: 'unknown-1' } }
  expect(await pricedRequest(client, { ...order, reservations: [bound] }, input, 'trace')).toEqual(pinned)
})

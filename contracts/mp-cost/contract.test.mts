import { fullFormats } from 'ajv-formats/dist/formats.js'
import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { contractNames, readContract } from '../../tools/dev/contract-files.mts'

const file = 'contracts/mp-cost/openapi.json'
const id = 'https://contract.local/mp-cost/openapi.json'

test('逐单实扣契约参与双仓版本与摘要核对', async () => {
  expect(contractNames).toContain('mp-cost')
  await SwaggerParser.validate(file, { resolve: { external: false } })
  const raw = readFileSync(file)
  expect(JSON.parse(readFileSync('contracts/mp-cost/pin.json', 'utf8'))).toEqual({
    version: readContract(raw.toString()).info.version,
    sha256: createHash('sha256').update(raw).digest('hex'),
  })
})

function validator(name: string) {
  const ajv = new Ajv2020({ formats: fullFormats, strict: false })
  ajv.addSchema({ $id: id, components: readContract(readFileSync(file, 'utf8')).doc.components })
  return ajv.compile({ $ref: id + '#/components/schemas/' + name })
}

const amount = (value: string) => ({ currency: 'CNY', amount: value })

test('计算值不证明已扣款，待核和冲突账单不得返回实扣金额', () => {
  const valid = validator('UsageCost')
  const cost = {
    usageId: 'u',
    subjectKind: 'model_invocation',
    subjectId: 'inv',
    state: 'confirmed',
    estimatedCny: amount('5.000000'),
    calculatedCny: amount('3.250000'),
    chargedCny: amount('3.100000'),
    priceVersion: 'v1',
  }
  expect(valid(cost)).toBe(true)
  expect(valid({ ...cost, estimatedCny: null })).toBe(true)
  const refundedCny = amount('1.000000')
  expect(valid({ ...cost, priceSource: 'unknown', estimatedCny: null, refundedCny })).toBe(true)
  expect(valid({ ...cost, priceSource: 'unknown' })).toBe(false)
  expect(valid({ ...cost, priceSource: 'other' })).toBe(false)
  expect(valid({ ...cost, refundedCny: null })).toBe(false)
  for (const priceSource of ['provider', 'admin']) {
    expect(valid({ ...cost, priceSource, refundedCny })).toBe(true)
    expect(valid({ ...cost, priceSource, estimatedCny: null })).toBe(false)
  }
  expect(valid({ ...cost, chargedCny: amount('0.000000') })).toBe(true)
  expect(valid({ ...cost, chargedCny: null })).toBe(false)
  for (const state of ['pending', 'conflict']) {
    expect(valid({ ...cost, state })).toBe(false)
    expect(valid({ ...cost, state, chargedCny: null, refundedCny })).toBe(false)
    expect(valid({ ...cost, state, chargedCny: null })).toBe(true)
  }
})

test('供应商逐单实扣须有账户、账单行和供应商订单，不接受汇总或混合币种', () => {
  const valid = validator('Bill')
  const bill = {
    credentialAlias: 'seed',
    providerRequestId: 'order-1',
    billId: 'line-1',
    chargedCny: amount('3.10'),
  }
  expect(valid(bill)).toBe(true)
  expect(valid({ ...bill, kind: 'charge' })).toBe(true)
  expect(valid({ ...bill, kind: 'refund' })).toBe(true)
  expect(valid({ ...bill, kind: 'other' })).toBe(false)
  for (const override of [
    { credentialAlias: '' },
    { billId: null },
    { providerRequestId: undefined },
    { chargedCny: 3.1 },
    { chargedCny: amount('3.1000001') },
    { chargedCny: { currency: 'USD', amount: '3.10' } },
    { totalTokens: 50000 },
  ])
    expect(valid({ ...bill, ...override })).toBe(false)
})

test('账单响应区分未匹配、计算越界和已匹配差额', () => {
  const valid = validator('BillResult')
  const account = { reservedCny: amount('0.000000'), chargedCny: amount('3.100000') }
  const result = { contractVersion: '0.8.0', traceId: 'trace', account }
  const reconciliation = {
    usageId: 'u',
    state: 'confirmed',
    priceVersion: 'seed-v1',
    calculatedCny: amount('3.250000'),
    differenceCny: amount('0.150000'),
    direction: 'below',
  }
  expect(valid({ ...result, reconciliation })).toBe(true)
  expect(valid({ ...result, reconciliation: null })).toBe(true)
  expect(
    valid({
      ...result,
      reconciliation: { usageId: 'u', state: 'confirmed', calculationError: 'AMOUNT_OUT_OF_RANGE' },
    }),
  ).toBe(true)
  expect(valid({ ...result, reconciliation: { ...reconciliation, direction: 'unknown' } })).toBe(false)
  expect(valid({ ...result, reconciliation: { ...reconciliation, differenceCny: null } })).toBe(false)
  expect(valid(result)).toBe(false)
})

test('核价仅未知来源允许空估价，所有来源都必须绑定版本', () => {
  const validate = validator('QuoteResult')
  const valid = (quote: unknown) => validate({ contractVersion: '0.8.0', traceId: 't', quote })
  for (const source of [
    {},
    { priceSource: 'provider' },
    { priceSource: 'admin' },
    { priceSource: 'unknown' },
  ]) {
    const unknown = source.priceSource === 'unknown'
    const estimatedCny = unknown ? null : amount('1.000000')
    expect(valid({ ...source, estimatedCny, priceVersion: 'v1' })).toBe(true)
    expect(valid({ ...source, estimatedCny })).toBe(false)
    expect(valid({ ...source, estimatedCny: unknown ? amount('1.000000') : null, priceVersion: 'v1' })).toBe(
      false,
    )
  }
  expect(valid({ priceSource: 'other', estimatedCny: amount('1.000000'), priceVersion: 'v1' })).toBe(false)
})

test('价目来源与启用标记可省略，未知来源不能发布价目', () => {
  const valid = validator('Price')
  const price = {
    profileKey: 'seed',
    modelId: 'video',
    priceVersion: 'v1',
    resolution: '720p',
    inputType: 'text',
    unit: 'request',
    unitPriceCny: amount('1.00'),
    perUnits: 1,
    minimumUnits: 0,
    estimateBasis: 'request',
    estimateUnits: 1,
    limitCny: amount('2.00'),
    effectiveAt: '2026-12-01T00:00:00.000Z',
  }
  expect(valid(price)).toBe(true)
  expect(valid({ ...price, priceSource: 'admin', enabled: false })).toBe(true)
  expect(valid({ ...price, priceSource: 'provider', enabled: true })).toBe(true)
  expect(valid({ ...price, priceSource: 'unknown' })).toBe(false)
  expect(valid({ ...price, enabled: 0 })).toBe(false)
})

test('管理员历史保留明确零价、停用与无账户，拒绝混入凭据', () => {
  const valid = validator('PriceHistory')
  const price = {
    channel: 'vendor/main',
    modelId: 'model',
    priceVersion: 'v1',
    resolution: '720p',
    inputType: 'text',
    unit: 'request',
    perUnits: 1,
    estimateUnits: 1,
    minimumUnits: 0,
    estimateBasis: 'request',
    priceSource: 'admin',
    enabled: false,
    unitPriceCny: amount('0.000000'),
    effectiveAt: '2026-01-01T00:00:00.000Z',
  }
  const history = {
    contractVersion: '0.8.0',
    traceId: 'trace',
    profileKey: 'video',
    profileVersion: 1,
    modelId: 'model',
    channel: 'vendor/main',
    limitCny: null,
    prices: [price],
  }
  expect(valid(history)).toBe(true)
  for (const change of [
    { secret: 'synthetic' },
    { unitPriceCny: null },
    { priceSource: 'unknown' },
    { perUnits: 0 },
  ]) {
    expect(valid({ ...history, prices: [{ ...price, ...change }] })).toBe(false)
  }
})

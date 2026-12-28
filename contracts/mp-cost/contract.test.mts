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
  const ajv = new Ajv2020({ strict: false })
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
  expect(valid({ ...cost, chargedCny: amount('0.000000') })).toBe(true)
  expect(valid({ ...cost, chargedCny: null })).toBe(false)
  for (const state of ['pending', 'conflict']) {
    expect(valid({ ...cost, state })).toBe(false)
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

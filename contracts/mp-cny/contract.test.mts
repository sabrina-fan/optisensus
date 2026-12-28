import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { contractNames, readContract } from '../../tools/dev/contract-files.mts'

const file = 'contracts/mp-cny/openapi.json'
const id = 'https://contract.local/mp-cny/openapi.json'

test('人民币契约参与双仓版本与摘要核对', async () => {
  expect(contractNames).toContain('mp-cny')
  await SwaggerParser.validate(file, { resolve: { external: false } })
  const raw = readFileSync(file)
  expect(JSON.parse(readFileSync('contracts/mp-cny/pin.json', 'utf8'))).toEqual({
    version: readContract(raw.toString()).info.version,
    sha256: createHash('sha256').update(raw).digest('hex'),
  })
})

function validator(name: string) {
  const ajv = new Ajv2020({ strict: false })
  ajv.addSchema({ $id: id, components: readContract(readFileSync(file, 'utf8')).doc.components })
  return ajv.compile({ $ref: id + '#/components/schemas/' + name })
}

const cny = (amount: unknown) => ({ currency: 'CNY', amount })

test('回执保留原文，非法币种、指数、空格、超精度与浮点值被拒绝', () => {
  const valid = validator('ReceiptInput')
  const receipt = (quantityCny: unknown, source = 'measured') => ({
    provider: 'synthetic',
    providerRequestId: 'order-001',
    receiptKey: 'receipt-001',
    sequence: 1,
    outcome: 'succeeded',
    meters: [{ unit: 'provider_fee_micros', source, quantityCny }],
  })
  for (const amount of ['0', '0.000001', '3.256800', '100', '999999999999.999999']) {
    expect(valid(receipt(cny(amount)))).toBe(true)
  }
  for (const amount of ['01', '1000000000000', '-0', '1e3', '1.0000001', ' 1', '1 ', 3.25, null]) {
    expect(valid(receipt(cny(amount)))).toBe(false)
  }
  expect(valid(receipt({ currency: 'USD', amount: '1' }))).toBe(false)
  expect(valid(receipt(null, 'unknown'))).toBe(true)
  expect(valid(receipt(cny('0'), 'unknown'))).toBe(false)
})

test('实测和估算分别按六位小数返回，空值与零不同', () => {
  const valid = validator('UsageCny')
  const sample = {
    usageId: 'usage-1',
    subjectKind: 'media_execution',
    subjectId: 'ex-1',
    state: 'reserved',
    measuredCny: null,
    estimatedCny: cny('3.256800'),
    unknownCount: 1,
  }
  expect(valid(sample)).toBe(true)
  expect(valid({ ...sample, measuredCny: cny('0.000000'), unknownCount: 0 })).toBe(true)
  for (const amount of ['0', '1.20', 0]) expect(valid({ ...sample, measuredCny: cny(amount) })).toBe(false)
})

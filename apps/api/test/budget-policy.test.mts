import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatCny, formatCnyDelta, parseCny, readCnyMicros } from '../src/cny.ts'
import { resolveBudgetUnconfiguredMode } from '../src/budget-policy.ts'

test('预算未配置策略默认拒绝，仅显式 allow 放行，非法值启动时报错', () => {
  assert.equal(resolveBudgetUnconfiguredMode({}), 'deny')
  assert.equal(resolveBudgetUnconfiguredMode({ OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' }), 'deny')
  assert.equal(resolveBudgetUnconfiguredMode({ OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow' }), 'allow')
  assert.equal(resolveBudgetUnconfiguredMode({ OPTISENSUS_BUDGET_UNCONFIGURED_MODE: ' allow ' }), 'allow')
  for (const value of ['', 'true', '1', 'ALLOW', 'unknown']) {
    assert.throws(
      () => resolveBudgetUnconfiguredMode({ OPTISENSUS_BUDGET_UNCONFIGURED_MODE: value }),
      /OPTISENSUS_BUDGET_UNCONFIGURED_MODE/u,
    )
  }
})

const yuan = (amount: string) => ({ currency: 'CNY', amount })

test('人民币原文精确到微元，六位回读，只有流水差额支持负值', () => {
  for (const [input, micros, output] of [
    ['0', 0n, '0.000000'],
    ['0.000001', 1n, '0.000001'],
    ['3.2568', 3256800n, '3.256800'],
    ['100', 100000000n, '100.000000'],
    ['999999999999.999999', 999999999999999999n, '999999999999.999999'],
  ] as const) {
    assert.equal(parseCny(yuan(input)), micros)
    assert.deepEqual(formatCny(micros), yuan(output))
  }
  assert.deepEqual(formatCnyDelta(-1n), yuan('-0.000001'))
  assert.deepEqual(formatCnyDelta(-0n), yuan('0.000000'))
  for (const invalid of [-1n, 1000000000000000000n]) assert.throws(() => formatCny(invalid), RangeError)
  for (const invalid of [
    '-1',
    '-0',
    '+1',
    ' 1',
    '1\n',
    '00',
    '01',
    '.1',
    '1.',
    '1e1',
    '1.0000000',
    '1000000000000',
  ]) {
    assert.throws(() => parseCny(yuan(invalid)), RangeError)
  }
  for (const invalid of [
    null,
    {},
    { amount: 1, currency: 'CNY' },
    { amount: '1', currency: 'USD' },
    { ...yuan('1'), extra: 0 },
  ]) {
    assert.throws(() => parseCny(invalid), RangeError)
  }
})

test('未知费用不置零，双写只接受精确一致的微元', () => {
  assert.equal(readCnyMicros(undefined, 3256800), 3256800n)
  assert.equal(readCnyMicros(yuan('3.256800'), 3256800), 3256800n)
  assert.equal(readCnyMicros(yuan('0'), undefined), 0n)
  assert.equal(readCnyMicros(null, null), null)
  assert.equal(readCnyMicros(undefined, undefined), null)
  for (const legacy of [null, 1, -1, 0.1, Number.MAX_SAFE_INTEGER + 1, '0'])
    assert.throws(() => readCnyMicros(yuan('0'), legacy), RangeError)
  assert.throws(() => readCnyMicros(null, 0), RangeError)
})

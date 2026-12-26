import assert from 'node:assert/strict'
import { test } from 'node:test'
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

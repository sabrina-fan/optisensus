import assert from 'node:assert/strict'
import { seedLProfile } from '../../../api/test/support/mp-005-l-fixtures.mts'
import type { SessionAccount } from './permissions-web-api.mts'
import { configureWebModelBudget } from './model-budget-web-api.mts'
import type { EditorRuntime } from './editor-web-infra.mts'

type FreeSeedRuntime = Pick<EditorRuntime, 'api' | 'modelsSimulator'>

export async function seedFreeCreation(
  runtime: FreeSeedRuntime,
  namespace: string,
  account: SessionAccount,
  workspaceId: string,
): Promise<void> {
  const simulator = runtime.modelsSimulator
  assert.ok(simulator, '自由创作浏览器测试需要模型模拟器')
  const profiles = [
    { profileKey: 'free-default', modelId: 'synthetic-book-free' },
    { profileKey: 'free-variant', modelId: 'synthetic-book-free-alt' },
    { profileKey: 'free-evil', modelId: 'synthetic-book-free-evil' },
    { profileKey: 'free-invalid', modelId: 'synthetic-book-free-invalid' },
  ]
  for (const profile of profiles) {
    seedLProfile(simulator, namespace, {
      profileKey: profile.profileKey,
      modelId: profile.modelId,
      purpose: 'book.free',
      capabilities: ['book.free'],
      parameters: {},
    })
    simulator.publish(namespace, profile.profileKey, {})
    simulator.setModelCost(freeModelCost(profile.profileKey))
    await configureWebModelBudget(runtime.api.base, account, {
      workspaceId,
      workbench: 'cy',
      model: profile.modelId,
      operation: 'book.free',
      taskKind: profile.profileKey === 'free-variant' ? 'model_invocation' : 'book_free',
      limitAmountCny: { currency: 'CNY', amount: '1.000000' },
      terms: [
        {
          unit: 'provider_fee_micros',
          estimateAmount: 2400,
          estimateAmountCny: { currency: 'CNY', amount: '0.002400' },
        },
        { unit: 'compute_ms', estimateAmount: 6000 },
      ],
    })
  }
}

export function freeModelCost(profileKey = 'free-default') {
  return {
    profileKey,
    priceVersion: 'cy-book-v1',
    estimatedCny: { currency: 'CNY' as const, amount: '0.002400' },
    calculatedCny: { currency: 'CNY' as const, amount: '0.002200' },
    chargedCny: { currency: 'CNY' as const, amount: '0.002100' },
  }
}

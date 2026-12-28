import { configureTestModelBudget } from './model-budget-test-api.mts'
import { openingIdFor } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
export const videoBudget = {
  limitAmountCny: { currency: 'CNY', amount: '1.000000' },
  terms: [
    {
      unit: 'provider_fee_micros',
      estimateAmount: 100,
      estimateAmountCny: { currency: 'CNY', amount: '0.000100' },
    },
  ],
} as const
export function videoPrice(sim: Mp005Simulator, profileKey: string, known = false) {
  const price = known ? videoBudget.terms[0].estimateAmountCny : null
  sim.setModelCost({
    profileKey,
    priceVersion: known ? 'known-1' : 'unknown-1',
    ...(!known && { priceSource: 'unknown' as const }),
    estimatedCny: price,
    calculatedCny: price,
    chargedCny: price,
  })
}
export async function fundVideo(base: string, group: SyntheticGroup, model: string) {
  await configureTestModelBudget(base, group.account, {
    workspaceId: group.workspaceId,
    workbench: 'ic',
    entitlementId: openingIdFor(group.namespace),
    model,
    operation: 'media.generate',
    ...videoBudget,
  })
}

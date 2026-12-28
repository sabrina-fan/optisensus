import assert from 'node:assert/strict'
import { identityConfig, publicKey } from './support/identity-http-fixtures.mts'
import { startMp005Simulator } from './support/mp-005-simulator.mts'
import { seedLProfiles } from './support/mp-005-l-fixtures.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { postGeneration, type GenerationFixture } from './support/mp-005-generation-flow.mts'

const amount = { currency: 'CNY' as const, amount: '0.000100' }
const cost = {
  profileKey: 'video-ic',
  priceVersion: 'test-ic-price',
  estimatedCny: amount,
  calculatedCny: amount,
  chargedCny: amount,
}
const confirmations = new Map<string, string>()

export async function withVideoPrices(
  original: GenerationFixture,
  profile?: { profileKey: string; modelId: string },
): Promise<GenerationFixture> {
  const simulator = await startMp005Simulator({
    ...identityConfig,
    publicKey,
    baseScope: identityConfig.scope,
    environment: 'test',
    modelCost: profile ? { ...cost, profileKey: profile.profileKey } : cost,
  })
  try {
    seedLProfiles(simulator, original.ns)
    original.harness.setEnv({ TC_PLATFORM_BASE_URL: simulator.url })
    await original.harness.restart()
    const { workspaceId, account } = original.sc.group
    await configureTestModelBudget(original.harness.base, account, {
      workspaceId,
      workbench: 'ic',
      entitlementId: openingIdFor(original.ns),
      model: profile?.modelId ?? 'vendor-l-video-ic-v1',
      operation: 'media.generate',
      limitAmountCny: { currency: 'CNY', amount: '1.000000' },
      terms: [
        {
          unit: 'provider_fee_micros',
          estimateAmount: 100,
          estimateAmountCny: { currency: 'CNY', amount: '0.000100' },
        },
      ],
    })
    return {
      ...original,
      harness: { ...original.harness, simulator },
      async close() {
        await simulator.close()
        await original.close()
      },
    }
  } catch (error) {
    await simulator.close()
    throw error
  }
}

export async function submitIcVideo(f: GenerationFixture, body: Record<string, unknown>) {
  const modelId = body.profileKey === 'video-ic' ? 'vendor-l-video-ic-v1' : 'vendor-l-seedance-v1'
  const request = { ...body, expectedModel: { modelId, configVersion: 1 } }
  const key = String(body.idempotencyKey)
  f.harness.simulator.setModelCost({ ...cost, profileKey: String(body.profileKey) })
  let confirmation = confirmations.get(key)
  if (!confirmation) {
    const quote = await f.harness.request(projectModelsPath(f.sc, f.projectA.id, '/generate/video/quote'), {
      method: 'POST',
      cookie: f.sc.group.account.cookie,
      body: request,
    })
    assert.equal(quote.status, 200, quote.text)
    confirmation = (quote.body as { quote: { confirmation: string } }).quote.confirmation
    confirmations.set(key, confirmation)
  }
  return postGeneration(f, f.projectA.id, { ...request, confirmation })
}

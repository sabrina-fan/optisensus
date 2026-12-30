import assert from 'node:assert/strict'
import { fundVideo, videoPrice } from './ic-video-price.mts'
import type { GenerationFixture } from './mp-005-generation-flow.mts'
import { summary, video } from './mp-005-seedance-orders.mts'
import { modelRequests } from './script-video-http-model-helpers.mts'

export async function confirmFlowVideo(
  fx: GenerationFixture,
  request: object,
  { profileKey, modelId, configVersion }: { profileKey: string; modelId: string; configVersion: number },
) {
  const { simulator, base } = fx.harness
  videoPrice(simulator, profileKey, true)
  await fundVideo(base, fx.sc.group, modelId)
  const body = { ...request, expectedModel: { modelId, configVersion } }
  const before = await summary(fx)
  const calls = modelRequests(simulator).length
  const response = await video(fx, 'quote', body)
  assert.equal(response.status, 200, response.text)
  const { quote } = response.body as { quote: { confirmation: string } }
  assert.partialDeepStrictEqual(quote, { estimate: 100, priceVersion: 'known-1', overrunRisk: false })
  assert.match(quote.confirmation, /^[a-f0-9]{64}$/u)
  assert.equal(modelRequests(simulator).length, calls)
  assert.deepEqual(await summary(fx), before)
  return { ...body, confirmation: quote.confirmation }
}

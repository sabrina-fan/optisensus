import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import * as seed from './support/mp-005-seedance-flow.mts'
import { assertApiError } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

before(async () => {
  fx = await flow.startGenerationFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-S 9:16 720p 提交授权分段并核对任务号、回片、费用与登记', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  const parameters = { prompt: '合成分段 720p', durationSec: 5, generateAudio: true }
  const request = seed.seedanceRequest('gen-seedance-720p-1', { parameters })
  const response = await seed.submitSeedanceRequest(fx, request)
  assert.equal(response.replayed, false)
  seed.assertSeedanceSucceededInvocation(response.invocation, {
    profileKey: 'seedance-video',
    modelId: 'vendor-l-seedance-v1',
    parameters: { ...parameters, watermark: false },
  })
  const { artifact, registration } = seed.assertVideoArtifact(response, {
    width: 720,
    height: 1280,
    durationMs: 5000,
  })
  await seed.assertVideoRegistration(fx, artifact, registration)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  seed.assertOperation(fx.harness.simulator.operations.at(-1), {
    kind: 'submit',
    modelId: 'vendor-l-seedance-v1',
    providerRequestId: response.invocation.providerRequestId,
    outcome: 'succeeded',
  })
  await seed.assertSeedanceReplay(fx, request, response, assetsBefore)
  const conflict = await flow.postGeneration(fx, fx.projectA.id, { ...request, resolution: '480p' })
  assertApiError(conflict, 409, 'MODEL_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
})

test('MP-005-S 9:16 480p 提交授权分段并返回对应像素与时长回片', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  const parameters = { prompt: '合成分段 480p', durationSec: 4, watermark: true }
  const request = seed.seedanceRequest('gen-seedance-480p-1', { resolution: '480p', parameters })
  const response = await seed.submitSeedanceRequest(fx, request)
  assert.equal(response.replayed, false)
  seed.assertSeedanceSucceededInvocation(response.invocation, {
    profileKey: 'seedance-video',
    modelId: 'vendor-l-seedance-v1',
    parameters,
  })
  const { artifact, registration } = seed.assertVideoArtifact(response, {
    width: 496,
    height: 864,
    durationMs: 4000,
  })
  await seed.assertVideoRegistration(fx, artifact, registration)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  seed.assertOperation(fx.harness.simulator.operations.at(-1), {
    kind: 'submit',
    modelId: 'vendor-l-seedance-v1',
    providerRequestId: response.invocation.providerRequestId,
    outcome: 'succeeded',
  })
})

test('MP-005-S 异步 Seedance 保留任务号并沿固定版本查单与登记回片', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const request = seed.seedanceRequest('gen-seedance-async-1', {
    profileKey: 'seedance-video-async',
    parameters: { prompt: '异步合成', durationSec: 6 },
    references: [seed.SEGMENT_REFS[0]],
  })
  const pending = await seed.submitSeedanceRequest(fx, request)
  assert.equal(pending.replayed, false)
  assert.equal(pending.generation, null)
  assert.deepEqual(pending.registered, [])
  assert.equal(pending.invocation.status, 'pending')
  assert.equal(pending.invocation.output, null)
  assert.equal(pending.invocation.usage, null)
  assert.equal(pending.invocation.completedAt, null)
  assert.equal(pending.invocation.cancelRequested, false)
  const providerRequestId = pending.invocation.providerRequestId
  assert.match(providerRequestId ?? '', /^provider-\d+$/u)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  const collected = flow.generationResponseOf(
    await flow.collectGeneration(fx, fx.projectA.id, pending.invocation.invocationId),
    200,
  )
  assert.equal(collected.invocation.invocationId, pending.invocation.invocationId)
  assert.equal(collected.invocation.providerRequestId, providerRequestId)
  seed.assertSeedanceSucceededInvocation(collected.invocation, {
    profileKey: 'seedance-video-async',
    modelId: 'vendor-l-seedance-async-v1',
    parameters: { prompt: '异步合成', durationSec: 6, watermark: false },
  })
  const { artifact, registration } = seed.assertVideoArtifact(collected, {
    width: 720,
    height: 1280,
    durationMs: 6000,
  })
  await seed.assertVideoRegistration(fx, artifact, registration)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  seed.assertOperation(fx.harness.simulator.operations.at(-1), {
    kind: 'lookup',
    modelId: 'vendor-l-seedance-async-v1',
    providerRequestId,
    outcome: 'succeeded',
  })
  const operations = fx.harness.simulator.operations.length
  const holds = gen.heldRequestCount(fx)
  const again = flow.generationResponseOf(
    await flow.collectGeneration(fx, fx.projectA.id, pending.invocation.invocationId),
    200,
  )
  assert.deepEqual(again.generation, collected.generation)
  assert.deepEqual(again.registered, collected.registered)
  assert.equal(fx.harness.simulator.operations.length, operations)
  assert.equal(gen.heldRequestCount(fx), holds)
  const submitReplay = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 200)
  assert.equal(submitReplay.replayed, true)
  assert.equal(submitReplay.invocation.providerRequestId, providerRequestId)
  assert.deepEqual(submitReplay.generation, collected.generation)
  assert.equal(fx.harness.simulator.operations.length, operations)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
})

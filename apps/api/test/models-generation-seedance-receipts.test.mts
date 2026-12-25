import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import * as seed from './support/mp-005-seedance-flow.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

before(async () => {
  fx = await flow.startGenerationFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-S 异步 Seedance 取消返回 cancelled 与 cancelRequested', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const request = seed.seedanceRequest('gen-seedance-cancel-1', {
    profileKey: 'seedance-video-async',
    resolution: '480p',
    parameters: { prompt: '取消合成', durationSec: 4 },
    references: [seed.SEGMENT_REFS[0]],
  })
  const pending = await seed.submitSeedanceRequest(fx, request)
  assert.equal(pending.invocation.status, 'pending')
  const providerRequestId = pending.invocation.providerRequestId
  const operationsBefore = fx.harness.simulator.operations.length
  const raw = await seed.cancelGenerated(fx, pending.invocation.invocationId)
  assert.equal(raw.status, 202, raw.text)
  assertNoInternalLeak(raw, fx.ns)
  const body = raw.body as { status: string; invocation: flow.GenerationResponse['invocation'] }
  assert.equal(body.status, 'ok')
  assert.equal(body.invocation.status, 'cancelled')
  assert.equal(body.invocation.cancelRequested, true)
  assert.equal(body.invocation.output, null)
  assert.equal(body.invocation.usage, null)
  assert.equal(body.invocation.providerRequestId, providerRequestId)
  assert.ok(body.invocation.completedAt)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  seed.assertOperation(fx.harness.simulator.operations.at(-1), {
    kind: 'cancel',
    modelId: 'vendor-l-seedance-async-v1',
    providerRequestId,
    outcome: 'cancelled',
  })
  const repeatedRaw = await seed.cancelGenerated(fx, pending.invocation.invocationId)
  assert.equal(repeatedRaw.status, 202, repeatedRaw.text)
  assert.equal((repeatedRaw.body as { invocation: { status: string } }).invocation.status, 'cancelled')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  const collected = flow.generationResponseOf(
    await flow.collectGeneration(fx, fx.projectA.id, pending.invocation.invocationId),
    200,
  )
  assert.equal(collected.invocation.status, 'cancelled')
  assert.equal(collected.generation, null)
  assert.deepEqual(collected.registered, [])
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
})

test('MP-005-S 提交回执丢失沿原幂等键查单且不二次提交或二次付费', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const request = seed.seedanceRequest('gen-seedance-lost-1', {
    parameters: { prompt: '丢失回执', durationSec: 5 },
  })
  fx.harness.simulator.loseNextResponseAfterCommit()
  const response = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 200)
  assert.equal(response.replayed, true)
  seed.assertSeedanceSucceededInvocation(response.invocation, {
    profileKey: 'seedance-video',
    modelId: 'vendor-l-seedance-v1',
    parameters: { prompt: '丢失回执', durationSec: 5, watermark: false },
  })
  const { artifact, registration } = seed.assertVideoArtifact(response, {
    width: 720,
    height: 1280,
    durationMs: 5000,
  })
  await seed.assertVideoRegistration(fx, artifact, registration)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  const records = fx.harness.simulator.requests.slice(requestsBefore)
  assert.equal(seed.submitRecords(records).length, 1)
  const lookups = seed.lookupRecords(records)
  assert.equal(lookups.length, 1)
  assert.equal(lookups[0]?.search, '?idempotencyKey=gen-seedance-lost-1')
  const replay = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 200)
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.registered, response.registered)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
})

test('MP-005-S 查无记录或未知回执时保留原任务号且不重新提交与登记', async () => {
  const missing = seed.seedanceRequest('gen-seedance-missing-1', {
    resolution: '480p',
    parameters: { prompt: '查无记录', durationSec: 4 },
  })
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  fx.harness.simulator.failNext(503, 'SYNTHETIC_UNAVAILABLE')
  const unavailable = await flow.postGeneration(fx, fx.projectA.id, missing)
  assertApiError(unavailable, 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试')
  assertNoInternalLeak(unavailable, fx.ns)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  const missingRecords = fx.harness.simulator.requests.slice(requestsBefore)
  assert.equal(seed.submitRecords(missingRecords).length, 1)
  const missingLookups = seed.lookupRecords(missingRecords)
  assert.equal(missingLookups.length, 1)
  assert.equal(missingLookups[0]?.search, '?idempotencyKey=gen-seedance-missing-1')

  const unknownRequest = seed.seedanceRequest('gen-seedance-unknown-1', {
    profileKey: 'seedance-video-async',
    parameters: { prompt: '未知回执', durationSec: 5 },
    references: [seed.SEGMENT_REFS[0]],
  })
  const unknownRequestsBefore = fx.harness.simulator.requests.length
  fx.harness.simulator.failNext(503, 'SYNTHETIC_UNAVAILABLE')
  fx.harness.simulator.overrideNext(200, seed.unknownLookupBody(unknownRequest))
  const unknown = flow.generationResponseOf(
    await flow.postGeneration(fx, fx.projectA.id, unknownRequest),
    200,
  )
  assert.equal(unknown.replayed, true)
  assert.equal(unknown.invocation.status, 'unknown')
  assert.equal(unknown.invocation.providerRequestId, 'provider-unknown-42')
  assert.deepEqual(unknown.invocation.error, {
    code: 'UPSTREAM_RESULT_UNKNOWN',
    retryable: false,
  })
  assert.equal(unknown.invocation.output, null)
  assert.equal(unknown.generation, null)
  assert.deepEqual(unknown.registered, [])
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  const unknownRecords = fx.harness.simulator.requests.slice(unknownRequestsBefore)
  assert.equal(seed.submitRecords(unknownRecords).length, 1)
  const unknownLookups = seed.lookupRecords(unknownRecords)
  assert.equal(unknownLookups.length, 1)
  assert.equal(unknownLookups[0]?.search, '?idempotencyKey=gen-seedance-unknown-1')
})

import { assertOrder, confirm, fundSeedance, video } from './support/mp-005-seedance-orders.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import * as seed from './support/mp-005-seedance-flow.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

before(async () => {
  fx = await flow.startGenerationFixture()
  await fundSeedance(fx)
})

after(async () => {
  await fx?.close()
})

test('MP-005-S 异步 Seedance 取消返回 cancelled 与 cancelRequested', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const request = await confirm(
    fx,
    seed.seedanceRequest('gen-seedance-cancel-1', {
      profileKey: 'seedance-video-async',
      resolution: '480p',
      parameters: { prompt: '取消合成', durationSec: 4 },
      references: [seed.SEGMENT_REFS[0]],
    }),
  )
  const pending = await seed.submitSeedanceRequest(fx, request)
  assert.equal(pending.invocation.status, 'pending')
  await assertOrder(fx, request, 'pending', pending.invocation.invocationId)
  const providerRequestId = pending.invocation.providerRequestId
  const operationsBefore = fx.harness.simulator.operations.length
  const raw = await video(fx, 'cancel', { invocationId: pending.invocation.invocationId })
  assert.equal(raw.status, 200, raw.text)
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
  const ledger = await assertOrder(fx, request, 'cancelled', pending.invocation.invocationId)
  const repeatedRaw = await video(fx, 'cancel', { invocationId: pending.invocation.invocationId })
  assert.equal(repeatedRaw.status, 200, repeatedRaw.text)
  assert.equal((repeatedRaw.body as { invocation: { status: string } }).invocation.status, 'cancelled')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  const collected = flow.generationResponseOf(
    await video(fx, 'collect', { invocationId: pending.invocation.invocationId }),
    200,
  )
  assert.deepEqual(await assertOrder(fx, request, 'cancelled', pending.invocation.invocationId), ledger)
  assert.equal(collected.invocation.status, 'cancelled')
  assert.equal(collected.generation, null)
  assert.deepEqual(collected.registered, [])
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
})

test('MP-005-S 提交回执丢失沿原幂等键查单且不二次提交或二次付费', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const request = await confirm(
    fx,
    seed.seedanceRequest('gen-seedance-lost-1', {
      parameters: { prompt: '丢失回执', durationSec: 5 },
    }),
  )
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
  seed.assertDispatch(records, 'gen-seedance-lost-1', 1)
  const ledger = await assertOrder(fx, request, 'succeeded', response.invocation.invocationId)
  await seed.assertSeedanceReplay(fx, request, response, assetsBefore)
  assert.deepEqual(await assertOrder(fx, request, 'succeeded', response.invocation.invocationId), ledger)
  assert.equal(seed.submitRecords(fx.harness.simulator.requests.slice(requestsBefore)).length, 1)
})

async function assertUnavailable(request: Record<string, unknown>, key: string) {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  // 仅向提交注入 503。模拟器记录一次失败尝试，无供应商单号；核价和原键预查正常执行。
  fx.harness.simulator.failNextSubmit(503, 'SYNTHETIC_UNAVAILABLE')
  const unavailable = await flow.postGeneration(fx, fx.projectA.id, request)
  assertApiError(unavailable, 503, 'PLATFORM_UNAVAILABLE', '中台服务不可用，请稍后重试')
  assertNoInternalLeak(unavailable, fx.ns)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  const missingRecords = fx.harness.simulator.requests.slice(requestsBefore)
  const sent = seed.assertDispatch(missingRecords, key, 1)
  assert.partialDeepStrictEqual(fx.harness.simulator.operations.at(-1), {
    kind: 'submit',
    outcome: 'failed',
    providerRequestId: null,
  })

  await assertOrder(fx, request, 'missing')
  return sent
}

test('MP-005-S 查无记录或未知回执时保留原任务号且不重新提交与登记', async () => {
  const missing = await confirm(
    fx,
    seed.seedanceRequest('gen-seedance-missing-1', {
      resolution: '480p',
      parameters: { prompt: '查无记录', durationSec: 4 },
    }),
  )
  await assertUnavailable(missing, 'gen-seedance-missing-1')
  const unknownRequest = await confirm(
    fx,
    seed.seedanceRequest('gen-seedance-unknown-1', {
      profileKey: 'seedance-video-async',
      parameters: { prompt: '未知回执', durationSec: 5 },
      references: [seed.SEGMENT_REFS[0]],
    }),
  )
  const sent = await assertUnavailable(unknownRequest, 'gen-seedance-unknown-1')
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  const receipt = seed.unknownLookupBody(unknownRequest, sent)
  const recoveryStart = fx.harness.simulator.requests.length
  fx.harness.simulator.overrideNext(200, receipt)
  const unknown = flow.generationResponseOf(
    await video(fx, 'recover', {
      operation: 'media.generate',
      idempotencyKey: unknownRequest.idempotencyKey,
    }),
    200,
  )
  await assertOrder(fx, unknownRequest, 'unknown', unknown.invocation.invocationId)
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
  assert.deepEqual(
    fx.harness.simulator.requests.slice(recoveryStart).map((r) => [r.method, r.path, r.search]),
    [['GET', '/v1/models/invocations/lookup', '?idempotencyKey=gen-seedance-unknown-1']],
  )
})

import { SEEDANCE_VIDEO_GENERATION, type PreflightResponse } from './ic-008-video-fixture.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { summary, assertOrder, confirm, fundSeedance, video } from './support/mp-005-seedance-orders.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import * as seed from './support/mp-005-seedance-flow.mts'
import { assertApiError } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

before(async () => {
  fx = await flow.startGenerationFixture()
  await fundSeedance(fx)
})

after(async () => {
  await fx?.close()
})

test('MP-005-S 固定画幅混合首尾帧和全模态参考在核价前拒绝', async () => {
  const { simulator } = fx.harness
  const before = await summary(fx)
  const start = simulator.requests.length
  const operations = simulator.operations.length
  const body = seed.seedanceRequest('gen-seedance-mixed-1', {
    references: seed.SEGMENT_REFS,
    expectedModel: { modelId: 'vendor-l-seedance-v1', configVersion: 1 },
    parameters: { prompt: '合成分段 720p', durationSec: 5, generateAudio: true },
  })
  for (const raw of [
    await video(fx, 'quote', body),
    await flow.postGeneration(fx, fx.projectA.id, { ...body, confirmation: '0'.repeat(64) }),
  ]) {
    assertApiError(raw, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
  }
  assert.deepEqual(
    simulator.requests.slice(start).map((r) => r.path),
    ['/v1/models/capabilities', '/v1/models/capabilities'],
  )
  assert.equal(simulator.operations.length, operations)
  assert.deepEqual(await summary(fx), before)
})

test('MP-005-S adaptive 独立首尾帧预检保留版本与顺序且不预留', async () => {
  const { harness, sc, projectA } = fx
  const before = await summary(fx)
  const start = harness.simulator.requests.length
  // 模拟器的档案写入口仅接受数字比例，沿用 IC-008 的 MP-005 能力响应。
  harness.simulator.overrideNext(200, {
    contractVersion: SIM005_VERSION,
    traceId: 'seedance-frames',
    profiles: [
      {
        displayName: '合成视频',
        configVersion: 1,
        available: true,
        unavailableReason: null,
        rateLimit: null,
        authorization: { state: 'active', authorized: true, expiresAt: null },
        provider: 'seedance',
        profileKey: 'seedance-video',
        modelId: 'vendor-l-seedance-v1',
        purpose: 'media.generate',
        capabilities: ['media.generate', 'generation.video'],
        parameters: {
          prompt: { type: 'string', required: true },
          durationSec: { type: 'integer', required: true, min: 4, max: 30 },
        },
        generation: { ...SEEDANCE_VIDEO_GENERATION, aspectRatios: ['adaptive', '9:16'] },
      },
    ],
  })
  const raw = await harness.request(projectModelsPath(sc, projectA.id, '/generate/preflight'), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: seed.seedanceRequest('gen-seedance-frames-1', {
      aspectRatio: 'adaptive',
      references: seed.SEGMENT_REFS.slice(1, 3),
    }),
  })
  assert.equal(raw.status, 200, raw.text)
  const { preflight } = raw.body as PreflightResponse
  assert.equal(preflight.aspectRatio, 'adaptive')
  assert.equal(preflight.resolution, '720p')
  assert.deepEqual(preflight.references, [
    {
      role: 'first_frame',
      assetId: flow.GEN_IMAGE_OWNER,
      versionId: flow.GEN_IMAGE_OWNER_VERSION,
      mediaType: 'image/png',
    },
    {
      role: 'last_frame',
      assetId: flow.GEN_IMAGE_SECOND,
      versionId: flow.GEN_IMAGE_SECOND_VERSION,
      mediaType: 'image/jpeg',
    },
  ])
  assert.deepEqual(
    harness.simulator.requests.slice(start).map((r) => r.path),
    ['/v1/models/capabilities'],
  )
  assert.deepEqual(await summary(fx), before)
})

test('MP-005-S 9:16 720p 提交授权分段并核对任务号、回片、费用与登记', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  const parameters = { prompt: '合成分段 720p', durationSec: 5, generateAudio: true }
  const request = await confirm(fx, seed.seedanceRequest('gen-seedance-720p-1', { parameters }))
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
  const ledger = await assertOrder(fx, request, 'succeeded', response.invocation.invocationId)
  await seed.assertSeedanceReplay(fx, request, response, assetsBefore)
  const conflict = await flow.postGeneration(fx, fx.projectA.id, { ...request, resolution: '480p' })
  assertApiError(conflict, 409, 'LEDGER_IDEMPOTENCY_CONFLICT', '视频原单不一致')
  assert.deepEqual(await assertOrder(fx, request, 'succeeded', response.invocation.invocationId), ledger)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
})

test('MP-005-S 9:16 480p 提交授权分段并返回对应像素与时长回片', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  const parameters = { prompt: '合成分段 480p', durationSec: 4, watermark: true }
  const request = await confirm(
    fx,
    seed.seedanceRequest('gen-seedance-480p-1', { resolution: '480p', parameters }),
  )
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
  await assertOrder(fx, request, 'succeeded', response.invocation.invocationId)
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
  const request = await confirm(
    fx,
    seed.seedanceRequest('gen-seedance-async-1', {
      profileKey: 'seedance-video-async',
      parameters: { prompt: '异步合成', durationSec: 6 },
      references: [seed.SEGMENT_REFS[0]],
    }),
  )
  const pending = await seed.submitSeedanceRequest(fx, request)
  assert.equal(pending.replayed, false)
  assert.equal(pending.generation, null)
  assert.deepEqual(pending.registered, [])
  assert.equal(pending.invocation.status, 'pending')
  assert.equal(pending.invocation.output, null)
  assert.equal(pending.invocation.usage, null)
  assert.equal(pending.invocation.completedAt, null)
  assert.equal(pending.invocation.cancelRequested, false)
  await assertOrder(fx, request, 'pending', pending.invocation.invocationId)
  const providerRequestId = pending.invocation.providerRequestId
  assert.match(providerRequestId ?? '', /^provider-\d+$/u)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  const collected = flow.generationResponseOf(
    await video(fx, 'collect', { invocationId: pending.invocation.invocationId }),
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
    await video(fx, 'collect', { invocationId: pending.invocation.invocationId }),
    200,
  )
  assert.deepEqual(again.generation, collected.generation)
  assert.deepEqual(again.registered, collected.registered)
  assert.equal(fx.harness.simulator.operations.length, operations)
  assert.equal(gen.heldRequestCount(fx), holds)
  await seed.assertSeedanceReplay(fx, request, collected, assetsBefore)
  await assertOrder(fx, request, 'succeeded', collected.invocation.invocationId)
})

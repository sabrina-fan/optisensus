import { VIDEO_GENERATION } from './ic-008-video-fixture.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { fundVideo, videoPrice } from './support/ic-video-price.mts'
import { usagePath, account, FEE, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

function assertImageArtifacts(output: flow.GenerationOutputView, count: number): void {
  assert.equal(output.kind, 'image')
  assert.equal(output.artifacts.length, count)
  assert.deepEqual(
    output.artifacts.map((artifact) => artifact.index),
    Array.from({ length: count }, (_, index) => index),
  )
  for (const artifact of output.artifacts) {
    assert.match(artifact.platformVersionId, /^[A-Za-z0-9._:-]{1,128}$/u)
    assert.match(artifact.digest, /^[0-9a-f]{64}$/u)
    assert.equal(artifact.mediaType, 'image/png')
    assert.equal(artifact.width, 1024)
    assert.equal(artifact.height, 576)
    assert.ok(artifact.byteSize >= 5000)
    assert.equal('durationMs' in artifact, false)
  }
}

function assertSyncImageInvocation(response: flow.GenerationResponse): void {
  const invocation = response.invocation
  assert.equal(response.replayed, false)
  assert.deepEqual(
    {
      status: invocation.status,
      purpose: invocation.purpose,
      profileKey: invocation.profileKey,
      configVersion: invocation.configVersion,
      provider: invocation.provider,
      modelId: invocation.modelId,
      credentialAlias: invocation.credentialAlias,
      parameters: invocation.parameters,
      stream: invocation.stream,
      error: invocation.error,
      usage: invocation.usage,
    },
    {
      status: 'succeeded',
      purpose: 'media.generate',
      profileKey: 'image-default',
      configVersion: 1,
      provider: 'http',
      modelId: 'vendor-l-image-v1',
      credentialAlias: 'vendor-l',
      parameters: {},
      stream: null,
      error: null,
      usage: flow.GENERATION_USAGE,
    },
  )
  assert.ok(invocation.providerRequestId)
  assert.ok(invocation.completedAt)
}

async function assertSyncImageStored(response: flow.GenerationResponse, assetsBefore: number): Promise<void> {
  const output = gen.generatedOf(response)
  assert.deepEqual(response.invocation.output, output)
  assert.equal(response.registered.length, 2)
  for (const [index, registration] of response.registered.entries()) {
    const [artifact] = gen.artifactAndRegistration(response, index)
    await gen.assertRegisteredArtifact(fx, artifact, registration, {
      projectId: fx.projectA.id,
      category: 'image',
      assetName: `生成图片 ${index + 1}`,
      fileExtension: 'png',
    })
  }
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 2)
}

async function submitSyncImage(): Promise<{
  readonly body: Record<string, unknown>
  readonly response: flow.GenerationResponse
  readonly assetsBefore: number
}> {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const body = flow.generationBody('gen-image-sync-1', {
    references: [
      flow.generationReference('reference', flow.GEN_IMAGE_EXTERNAL, flow.GEN_IMAGE_EXTERNAL_VERSION),
      flow.generationReference('mask', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
    ],
    aspectRatio: '16:9',
    count: 2,
  })
  const raw = await flow.postGeneration(fx, fx.projectA.id, body)
  const response = flow.generationResponseOf(raw, 202)
  assertNoInternalLeak(raw, fx.ns)
  return { body, response, assetsBefore }
}

async function assertReplayAndConflict(
  body: Record<string, unknown>,
  response: flow.GenerationResponse,
  assetsBefore: number,
): Promise<void> {
  const operations = fx.harness.simulator.operations.length
  const holds = gen.heldRequestCount(fx)
  const replay = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, body), 200)
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.generation, response.generation)
  assert.deepEqual(replay.registered, response.registered)
  assert.equal(fx.harness.simulator.operations.length, operations)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 2)
  assert.equal(gen.heldRequestCount(fx), holds)
  for (const override of [{ count: 1 }, { aspectRatio: '1:1' }]) {
    const conflict = await flow.postGeneration(fx, fx.projectA.id, { ...body, ...override })
    assertApiError(conflict, 409, 'MODEL_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求')
  }
  assert.equal(fx.harness.simulator.operations.length, operations)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 2)
}

const videoModel = 'vendor-l-video-v1'
async function confirmVideo(fx: flow.GenerationFixture, body: Record<string, unknown>) {
  const { harness, sc, projectA } = fx
  const cookie = sc.group.account.cookie
  const operations = harness.simulator.operations.length
  const rejected = await flow.postGeneration(fx, projectA.id, body)
  assert.equal(rejected.status, 409, rejected.text)
  assert.partialDeepStrictEqual(rejected.body, { code: 'PRICE_CHANGED' })
  const quoteResponse = await harness.request(projectModelsPath(sc, projectA.id, '/generate/video/quote'), {
    method: 'POST',
    cookie,
    body,
  })
  assert.equal(quoteResponse.status, 200, quoteResponse.text)
  const { quote } = quoteResponse.body as { quote: { estimate: number; confirmation: string } }
  assert.equal(quote.estimate, 100)
  assert.match(quote.confirmation, /^[a-f0-9]{64}$/u)
  const summary = await harness.request(usagePath(sc, '/summary'), { cookie })
  assert.equal(summary.status, 200, summary.text)
  const view = summary.body as SummaryView
  assert.equal(account(view, FEE, videoModel).reservedAmount, 0)
  assert.equal(view.reservations.length, 0)
  assert.equal(view.ledgerEntries.length, 0)
  assert.equal(harness.simulator.operations.length, operations)
  assert.ok(
    !harness.simulator.requests.some((r) => r.method === 'POST' && r.path === '/v1/models/invocations'),
  )
  return quote.confirmation
}

async function submitVideoCase(fx: flow.GenerationFixture): Promise<{
  readonly response: flow.GenerationResponse
  readonly assetsBefore: number
}> {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const requestsBefore = fx.harness.simulator.requests.length
  const body = flow.generationBody('gen-video-1', {
    expectedModel: { modelId: videoModel, configVersion: 1 },
    profileKey: 'video-default',
    kind: 'video',
    references: [
      flow.generationReference('first_frame', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
      flow.generationReference('last_frame', flow.GEN_IMAGE_SECOND, flow.GEN_IMAGE_SECOND_VERSION),
      flow.generationReference('video_reference', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION),
      flow.generationReference('audio_reference', flow.GEN_AUDIO, flow.GEN_AUDIO_VERSION),
    ],
    aspectRatio: '16:9',
    count: 2,
  })
  const confirmation = await confirmVideo(fx, body)
  const raw = await flow.postGeneration(fx, fx.projectA.id, { ...body, confirmation })
  const response = flow.generationResponseOf(raw, 202)
  gen.assertSubmitBody(gen.submitRecord(fx, requestsBefore), fx, {
    profileKey: 'video-default',
    idempotencyKey: 'gen-video-1',
    generation: {
      kind: 'video',
      references: [
        {
          role: 'first_frame',
          sample: {
            assetVersionId: flow.GEN_IMAGE_OWNER_VERSION,
            digest: '1'.repeat(64),
            mediaType: 'image/png',
          },
        },
        {
          role: 'last_frame',
          sample: {
            assetVersionId: flow.GEN_IMAGE_SECOND_VERSION,
            digest: '3'.repeat(64),
            mediaType: 'image/jpeg',
          },
        },
        {
          role: 'video_reference',
          sample: { assetVersionId: flow.GEN_VIDEO_VERSION, digest: '4'.repeat(64), mediaType: 'video/mp4' },
        },
        {
          role: 'audio_reference',
          sample: { assetVersionId: flow.GEN_AUDIO_VERSION, digest: '5'.repeat(64), mediaType: 'audio/mpeg' },
        },
      ],
      aspectRatio: '16:9',
      count: 2,
    },
  })
  return { response, assetsBefore }
}

function assertVideoOutput(output: flow.GenerationOutputView): void {
  assert.equal(output.kind, 'video')
  assert.equal(output.artifacts.length, 2)
  for (const artifact of output.artifacts) {
    assert.equal(artifact.mediaType, 'video/mp4')
    assert.equal(artifact.durationMs, 5000)
    assert.equal(artifact.width, 1024)
    assert.equal(artifact.height, 576)
  }
}

async function assertVideoStored(
  fx: flow.GenerationFixture,
  response: flow.GenerationResponse,
  assetsBefore: number,
): Promise<void> {
  const output = gen.generatedOf(response)
  assertVideoOutput(output)
  assert.equal(response.registered.length, 2)
  for (const [index, registration] of response.registered.entries()) {
    const [artifact] = gen.artifactAndRegistration(response, index)
    await gen.assertRegisteredArtifact(fx, artifact, registration, {
      projectId: fx.projectA.id,
      category: 'video',
      assetName: `生成视频 ${index + 1}`,
      fileExtension: 'mp4',
    })
  }
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 2)
}

interface WorkflowCase {
  readonly profileKey: string
  readonly workflowKey: string
  readonly workflowVersion: string
  readonly idempotencyKey: string
  readonly mediaType: 'image/png' | 'video/mp4'
  readonly durationMs?: number
}

async function runWorkflowCase(options: WorkflowCase): Promise<void> {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const requestsBefore = fx.harness.simulator.requests.length
  const body = flow.generationBody(options.idempotencyKey, {
    profileKey: options.profileKey,
    kind: 'workflow',
    references: [flow.generationReference('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
    aspectRatio: '16:9',
    workflow: { key: options.workflowKey, version: options.workflowVersion },
  })
  const response = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, body), 202)
  const output = gen.generatedOf(response)
  assert.equal(output.kind, 'workflow')
  assert.equal(output.artifacts.length, 1)
  const [artifact, registration] = gen.artifactAndRegistration(response, 0)
  assert.equal(artifact.mediaType, options.mediaType)
  assert.equal(artifact.durationMs, options.durationMs)
  const video = options.mediaType === 'video/mp4'
  await gen.assertRegisteredArtifact(fx, artifact, registration, {
    projectId: fx.projectA.id,
    category: video ? 'video' : 'image',
    assetName: video ? '生成视频 1' : '生成图片 1',
    fileExtension: video ? 'mp4' : 'png',
  })
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  gen.assertSubmitBody(gen.submitRecord(fx, requestsBefore), fx, {
    profileKey: options.profileKey,
    idempotencyKey: options.idempotencyKey,
    generation: {
      kind: 'workflow',
      references: [
        {
          role: 'reference',
          sample: {
            assetVersionId: flow.GEN_IMAGE_OWNER_VERSION,
            digest: '1'.repeat(64),
            mediaType: 'image/png',
          },
        },
      ],
      aspectRatio: '16:9',
      workflow: { key: options.workflowKey, version: options.workflowVersion },
    },
  })
}

before(async () => {
  fx = await flow.startGenerationFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-I 同步图片生成按序解析参考图、比例与数量并登记产物版本', async () => {
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const { body, response, assetsBefore } = await submitSyncImage()
  assertSyncImageInvocation(response)
  const output = gen.generatedOf(response)
  assertImageArtifacts(output, 2)
  await assertSyncImageStored(response, assetsBefore)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  gen.assertSubmitBody(gen.submitRecord(fx, requestsBefore), fx, {
    profileKey: 'image-default',
    idempotencyKey: 'gen-image-sync-1',
    generation: {
      kind: 'image',
      references: [
        {
          role: 'reference',
          sample: {
            assetVersionId: flow.GEN_IMAGE_EXTERNAL_VERSION,
            digest: '2'.repeat(64),
            mediaType: 'image/webp',
          },
        },
        {
          role: 'mask',
          sample: {
            assetVersionId: flow.GEN_IMAGE_OWNER_VERSION,
            digest: '1'.repeat(64),
            mediaType: 'image/png',
          },
        },
      ],
      aspectRatio: '16:9',
      count: 2,
    },
  })
  await assertReplayAndConflict(body, response, assetsBefore)
})

test('MP-005-I 视频生成携带首尾帧与音视频引用并登记产物', async (t) => {
  const fx = await flow.startGenerationFixture()
  t.after(() => fx.close())
  // 通用视频预检同时读取能力令牌和画幅枚举，按相同的档案上限发布。
  seedLProfile(fx.harness.simulator, fx.ns, {
    profileKey: 'video-default',
    purpose: 'media.generate',
    modelId: videoModel,
    generation: VIDEO_GENERATION,
    capabilities: [
      'generation.video',
      'generation.max_count.' + VIDEO_GENERATION.maxCount,
      'generation.max_references.' + VIDEO_GENERATION.maxReferences,
      ...VIDEO_GENERATION.referenceRoles.map((role) => 'generation.role.' + role),
    ],
    parameters: { aspectRatio: { type: 'enum', enum: VIDEO_GENERATION.aspectRatios } },
  })
  videoPrice(fx.harness.simulator, 'video-default', true)
  await fundVideo(fx.harness.base, fx.sc.group, videoModel)
  const operationsBefore = fx.harness.simulator.operations.length
  const { response, assetsBefore } = await submitVideoCase(fx)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  const output = gen.generatedOf(response)
  assert.equal(output.kind, 'video')
  await assertVideoStored(fx, response, assetsBefore)
})

test('MP-005-I 工作流生成命中配置版本并支持视频产物', async () => {
  await runWorkflowCase({
    profileKey: 'workflow-default',
    workflowKey: 'upscale',
    workflowVersion: 'v2',
    idempotencyKey: 'gen-workflow-1',
    mediaType: 'image/png',
  })
  await runWorkflowCase({
    profileKey: 'workflow-video',
    workflowKey: 'restyle',
    workflowVersion: 'v1',
    idempotencyKey: 'gen-workflow-video-1',
    mediaType: 'video/mp4',
    durationMs: 5000,
  })
})

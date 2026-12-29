import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { invalidInputBody } from './support/permissions-http-flow.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

const ref = flow.generationReference
const body = flow.generationBody

async function assertInvalidGenerationShapes(): Promise<void> {
  const requestsBefore = fx.harness.simulator.requests.length
  const invalidBodies: unknown[] = [
    body('gen-invalid-1', { kind: 'audio' }),
    body('gen-invalid-2', { extra: 'tamper' }),
    body('gen-invalid-3', { count: 0 }),
    body('gen-invalid-4', { count: 11 }),
    body('gen-invalid-5', { count: 1.5 }),
    body('gen-invalid-6', { aspectRatio: '0:1' }),
    body('gen-invalid-7', { aspectRatio: '16x9' }),
    body('gen-invalid-8', { references: [{ role: 'reference' }] }),
    body('gen-invalid-9', {
      references: [ref('background', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
    }),
    body('gen-invalid-10', { workflow: { key: 'upscale' } }),
    body('gen-invalid-11', { workflow: { key: 'upscale', version: 'v1', extra: true } }),
    body('gen-invalid-12', { parameters: [] }),
    body('gen-invalid-13', {
      references: Array.from({ length: 9 }, () =>
        ref('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
      ),
    }),
    {
      purpose: 'media.generate',
      profileKey: 'image-default',
      idempotencyKey: 'gen-invalid-14',
      parameters: {},
    },
  ]
  for (const invalid of invalidBodies) {
    const response = await flow.postGeneration(fx, fx.projectA.id, invalid)
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
    assertNoInternalLeak(response, fx.ns)
  }
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
}

function combinationCases(): [string, Record<string, unknown>][] {
  const mask = ref('mask', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)
  return [
    ['gen-combo-1', body('gen-combo-1', { profileKey: 'image-default', kind: 'video' })],
    ['gen-combo-2', body('gen-combo-2', { aspectRatio: '4:3' })],
    ['gen-combo-3', body('gen-combo-3', { count: 5 })],
    [
      'gen-combo-4',
      body('gen-combo-4', {
        references: [ref('first_frame', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
      }),
    ],
    [
      'gen-combo-5',
      body('gen-combo-5', {
        references: [mask, ref('mask', flow.GEN_IMAGE_SECOND, flow.GEN_IMAGE_SECOND_VERSION)],
      }),
    ],
    [
      'gen-combo-6',
      body('gen-combo-6', { references: [ref('reference', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION)] }),
    ],
    ['gen-combo-7', body('gen-combo-7', { workflow: { key: 'upscale', version: 'v1' } })],
    [
      'gen-combo-8',
      body('gen-combo-8', {
        profileKey: 'video-default',
        kind: 'video',
        references: [ref('first_frame', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION)],
      }),
    ],
    ['gen-combo-9', body('gen-combo-9', { profileKey: 'video-default', kind: 'video', count: 3 })],
    ['gen-combo-10', body('gen-combo-10', { profileKey: 'workflow-default', kind: 'workflow' })],
    [
      'gen-combo-11',
      body('gen-combo-11', {
        profileKey: 'workflow-default',
        kind: 'workflow',
        workflow: { key: 'unknown', version: 'v1' },
      }),
    ],
    [
      'gen-combo-12',
      body('gen-combo-12', {
        profileKey: 'workflow-default',
        kind: 'workflow',
        workflow: { key: 'upscale', version: 'v3' },
      }),
    ],
    ['gen-combo-13', body('gen-combo-13', { profileKey: 'generation-noconfig' })],
  ]
}

async function assertUnsupportedCombinations(): Promise<void> {
  for (const [key, request] of combinationCases()) {
    // IC 视频在核价时校验组合，未确认的直接提交必须更早拒绝。
    if (request.kind === 'video') {
      const modelId = request.profileKey === 'image-default' ? 'vendor-l-image-v1' : 'vendor-l-video-v1'
      await gen.assertUnsupportedVideo(fx, request, modelId)
      continue
    }
    const before = fx.harness.simulator.requests.length
    const response = await flow.postGeneration(fx, fx.projectA.id, request)
    assertApiError(response, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
    assert.equal(fx.harness.simulator.requests.length, before + 1, key)
    gen.assertSubmitEnvelope(gen.submitRecord(fx, before), fx, request.profileKey as string, key)
  }
}

async function assertUnsupportedProvider(): Promise<void> {
  const before = fx.harness.simulator.requests.length
  const operations = fx.harness.simulator.operations.length
  const bailian = await flow.postGeneration(
    fx,
    fx.projectA.id,
    body('gen-bailian-1', { profileKey: 'generation-bailian' }),
  )
  assertApiError(bailian, 422, 'MODEL_GENERATION_UNSUPPORTED', '模型供应商不支持该生成任务')
  assert.equal(fx.harness.simulator.requests.length, before + 1)
  assert.equal(fx.harness.simulator.operations.length, operations)
}

async function assertDeniedReferences(assetsBefore: number): Promise<void> {
  const denied: [string, string, string, string][] = [
    ['gen-deny-1', fx.projectA.id, flow.GEN_RELEASED, flow.GEN_RELEASED_VERSION],
    ['gen-deny-2', fx.projectA.id, flow.GEN_STALE, flow.GEN_STALE_VERSION],
    ['gen-deny-3', fx.projectA.id, flow.GEN_DELETED, flow.GEN_DELETED_VERSION],
    ['gen-deny-4', fx.projectA.id, flow.GEN_FOREIGN, flow.GEN_FOREIGN_VERSION],
    ['gen-deny-5', fx.projectA.id, flow.GEN_IMAGE_OWNER, 'pv_gen_wrong'],
    ['gen-deny-6', fx.projectA.id, 'asset_gen_missing', flow.GEN_IMAGE_OWNER_VERSION],
    ['gen-deny-7', fx.projectB.id, flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION],
  ]
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  for (const [key, projectId, assetId, versionId] of denied) {
    const response = await flow.postGeneration(
      fx,
      projectId,
      body(key, { references: [ref('reference', assetId, versionId)] }),
    )
    assert.equal(response.status, 403, response.text)
    assert.deepEqual(response.body, { code: 'ASSET_FORBIDDEN', message: '素材不存在或无权访问' })
    assertNoInternalLeak(response, fx.ns)
  }
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
}

async function assertMalformedTextOutput(): Promise<void> {
  const failed = await flow.postGeneration(
    fx,
    fx.projectA.id,
    body('gen-bad-text-1', { profileKey: 'generation-text' }),
  )
  const textBody = flow.generationResponseOf(failed, 202)
  assert.equal(textBody.generation, null)
  assert.deepEqual(textBody.registered, [])
  assert.equal(textBody.invocation.status, 'failed')
  assert.deepEqual(textBody.invocation.error, { code: 'MODEL_GENERATION_OUTPUT_INVALID', retryable: false })
  assert.equal(textBody.invocation.output, null)
  assert.deepEqual(textBody.invocation.usage, flow.GENERATION_USAGE)
  assert.ok(!failed.text.includes('普通文本描述'))
}

async function assertMalformedOutputs(): Promise<void> {
  const cases: [string, string, number][] = [
    ['gen-bad-short-1', 'generation-short', 2],
    ['gen-bad-type-1', 'generation-bad-type', 1],
    ['gen-bad-version-1', 'generation-bad-version', 1],
    ['gen-bad-digest-1', 'generation-bad-digest', 1],
    ['gen-bad-dupe-1', 'generation-dupe-version', 2],
    ['gen-bad-gap-1', 'generation-gap', 1],
    ['gen-bad-duration-1', 'generation-duration', 1],
  ]
  for (const [key, profileKey, count] of cases) {
    const response = await flow.postGeneration(fx, fx.projectA.id, body(key, { profileKey, count }))
    assertApiError(response, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
    assertNoInternalLeak(response, fx.ns)
  }
}

before(async () => {
  fx = await flow.startGenerationFixture()
})

after(async () => {
  await fx?.close()
})

function seedBailianImage(profileKey: string) {
  seedLProfile(fx.harness.simulator, fx.ns, {
    profileKey,
    provider: 'bailian',
    credentialAlias: 'image-bailian',
    modelId: 'qwen-image-3.0',
    purpose: 'media.generate',
    capabilities: ['generation.image'],
    parameters: { prompt: { type: 'string', required: true } },
    generation: {
      kinds: ['image'],
      aspectRatios: ['1:1', '9:16'],
      resolutions: [],
      workflows: [],
      maxCount: 2,
      maxReferences: 1,
      referenceRoles: ['reference'],
    },
  })
}

async function imageUsage() {
  const summary = await fx.harness.request(usagePath(fx.sc, '/summary'), {
    cookie: fx.sc.group.account.cookie,
  })
  assert.equal(summary.status, 200, summary.text)
  const { ledgerEntries, reservations } = summary.body as SummaryView
  return { ledgerEntries, reservations }
}

test('IC-007 百炼图片按已发布的比例、张数和参考范围预检，成功和拒绝均不派单', async () => {
  const profileKey = 'image-bailian-published'
  const parameters = { prompt: '几何教具' }
  const { simulator } = fx.harness
  seedBailianImage(profileKey)
  const initialUsage = await imageUsage()
  const before = simulator.requests.length
  const operations = simulator.operations.length
  const image = ref('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)
  const check = (options: Record<string, unknown>) =>
    fx.harness.request(projectModelsPath(fx.sc, fx.projectA.id, '/generate/preflight'), {
      method: 'POST',
      cookie: fx.sc.group.account.cookie,
      body: body('gen-bailian-check', { profileKey, parameters, aspectRatio: '1:1', ...options }),
    })
  for (const [aspectRatio, count, references] of [
    ['1:1', 1, []],
    ['9:16', 2, [image]],
  ] as const) {
    const ok = await check({ aspectRatio, count, references })
    assert.equal(ok.status, 200, ok.text)
    assert.deepEqual(ok.body, {
      status: 'ok',
      preflight: {
        profileKey,
        configVersion: 1,
        kind: 'image',
        parameters,
        aspectRatio,
        count,
        references: references.map((item) => ({ ...item, mediaType: 'image/png' })),
      },
    })
  }
  await assertBailianRejections(check)
  assert.equal(simulator.operations.length, operations)
  assert.ok(
    simulator.requests
      .slice(before)
      .every((r) => r.method === 'GET' && r.path.startsWith('/v1/models/capabilities')),
  )
  assert.deepEqual(await imageUsage(), initialUsage)
})

async function assertBailianRejections(
  check: (options: Record<string, unknown>) => ReturnType<typeof flow.postGeneration>,
) {
  const image = ref('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)
  for (const options of [
    { aspectRatio: '4:3' },
    { count: 3 },
    { resolution: '720p' },
    { references: [image, image] },
    { workflow: { key: 'upscale', version: 'v1' } },
    { references: [{ ...image, role: 'mask' }] },
    { references: [{ ...image, realPerson: true }] },
    { references: [ref('reference', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION)] },
  ]) {
    assertApiError(
      await check(options),
      422,
      'MODEL_GENERATION_COMBINATION_UNSUPPORTED',
      '模型不支持该生成参数组合',
    )
  }
  assertApiError(
    await check({ parameters: { prompt: ' ' } }),
    400,
    'MODEL_INVALID_PARAMETERS',
    '模型参数不合法',
  )
  assertApiError(
    await check({ expectedModel: { modelId: 'qwen-image-3.0', configVersion: 2 } }),
    409,
    'MODEL_CONFIG_CHANGED',
    '模型配置已更新，请重新核价',
  )
}

test('MP-005-I 拒绝不支持的生成参数形态、组合与未授权参考素材', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  await assertInvalidGenerationShapes()
  await assertUnsupportedCombinations()
  await assertUnsupportedProvider()
  await assertDeniedReferences(assetsBefore)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('MP-005-I 畸形生成输出返回阻断或 502 且不登记任何产物', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const holdsBefore = gen.heldRequestCount(fx)
  await assertMalformedTextOutput()
  await assertMalformedOutputs()
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  assert.equal(gen.heldRequestCount(fx), holdsBefore)
})

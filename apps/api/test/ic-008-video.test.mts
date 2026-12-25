import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { ApiResponse } from './support/identity-http-client.mts'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { seedLProfile } from './support/mp-005-l-fixtures.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'
import type { SimGenerationConfig, SimParameterField } from './support/mp-005-simulator-types.mts'

type PreflightResponse = {
  status: string
  preflight: {
    profileKey: string
    configVersion: number
    kind: string
    parameters: Record<string, unknown>
    references: { role: string; assetId: string; versionId: string; mediaType: string }[]
    aspectRatio?: string
    count?: number
  }
}

const IC_VIDEO_PARAMS: Record<string, SimParameterField> = {
  prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
  negativePrompt: { type: 'string', required: false, maxLength: 400 },
  duration: { type: 'enum', required: false, enum: ['6', '10'], default: '6' },
  aspectRatio: { type: 'enum', required: false, enum: ['16:9', '9:16'], default: '16:9' },
  generateAudio: { type: 'boolean', required: false, default: false },
}

const IC_VIDEO_ROLES = [
  'reference',
  'first_frame',
  'last_frame',
  'video_reference',
  'audio_reference',
] as const

const VIDEO_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  resolutions: [],
  aspectRatios: ['16:9', '9:16'],
  maxCount: 2,
  referenceRoles: [...IC_VIDEO_ROLES],
  maxReferences: 4,
  workflows: [],
}

const LIMITED_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  resolutions: [],
  aspectRatios: ['16:9'],
  maxCount: 1,
  referenceRoles: ['first_frame'],
  maxReferences: 1,
  workflows: [],
}

let fx: flow.GenerationFixture
let viewerCookie: string

function preflight(
  projectId: string,
  body: unknown,
  options: { scenario?: flow.GenerationFixture['sc']; cookie?: string } = {},
): Promise<ApiResponse> {
  const scenario = options.scenario ?? fx.sc
  return fx.harness.request(projectModelsPath(scenario, projectId, '/generate/preflight'), {
    method: 'POST',
    body,
    cookie: options.cookie ?? scenario.group.account.cookie,
  })
}

function validBody(key: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    purpose: 'media.generate',
    profileKey: 'video-ic',
    idempotencyKey: key,
    parameters: {
      prompt: '合成海边日落镜头',
      negativePrompt: '合成负面词',
      duration: '6',
      aspectRatio: '9:16',
      generateAudio: true,
    },
    kind: 'video',
    aspectRatio: '9:16',
    count: 1,
    references: [
      flow.generationReference('first_frame', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
      flow.generationReference('last_frame', flow.GEN_IMAGE_SECOND, flow.GEN_IMAGE_SECOND_VERSION),
      flow.generationReference('video_reference', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION),
      flow.generationReference('audio_reference', flow.GEN_AUDIO, flow.GEN_AUDIO_VERSION),
    ],
    ...overrides,
  }
}

function assertNoPlatformExecution(requestsBefore: number, operationsBefore: number): void {
  const added = fx.harness.simulator.requests.slice(requestsBefore)
  for (const record of added) {
    assert.equal(record.method, 'GET', `预检不得触发 ${record.method} ${record.path}`)
    assert.ok(record.path.startsWith('/v1/models/capabilities'), `预检不得调用 ${record.path}`)
  }
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
}

async function seedIcProfiles(): Promise<void> {
  seedLProfile(fx.harness.simulator, fx.ns, {
    profileKey: 'video-ic',
    modelId: 'vendor-l-video-ic-v1',
    purpose: 'media.generate',
    capabilities: [
      'generation.video',
      ...IC_VIDEO_ROLES.map((role) => `generation.role.${role}`),
      'generation.max_references.4',
      'generation.max_count.2',
    ],
    parameters: IC_VIDEO_PARAMS,
    generation: VIDEO_GENERATION,
  })
  seedLProfile(fx.harness.simulator, fx.ns, {
    profileKey: 'video-limited',
    modelId: 'vendor-l-video-limited-v1',
    purpose: 'media.generate',
    capabilities: [
      'generation.video',
      'generation.role.first_frame',
      'generation.max_references.1',
      'generation.max_count.1',
    ],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 400 },
      aspectRatio: { type: 'enum', required: false, enum: ['16:9'], default: '16:9' },
    },
    generation: LIMITED_GENERATION,
  })
  for (const key of ['video-ic-disabled', 'video-ic-revoked', 'video-ic-expired']) {
    seedLProfile(fx.harness.simulator, fx.ns, {
      profileKey: key,
      modelId: `vendor-l-${key}-v1`,
      purpose: 'media.generate',
      capabilities: ['generation.video', 'generation.role.first_frame'],
      parameters: IC_VIDEO_PARAMS,
      generation: VIDEO_GENERATION,
    })
  }
  fx.harness.simulator.setProfileEnabled(fx.ns, 'video-ic-disabled', false)
  fx.harness.simulator.setAuthorization(fx.ns, 'video-ic-revoked', 'revoked', null)
  fx.harness.simulator.setAuthorization(fx.ns, 'video-ic-expired', 'active', '2020-01-01T00:00:00.000Z')
}

before(async () => {
  fx = await flow.startGenerationFixture()
  await seedIcProfiles()
  const viewer = await fx.harness.addViewer(fx.sc)
  viewerCookie = viewer.cookie
})

after(async () => {
  await fx?.close()
})

test('IC-008 预检按授权视频模型能力通过，不创建调用或占用', async () => {
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const holdsBefore = gen.heldRequestCount(fx)
  const response = await preflight(fx.projectA.id, validBody('ic-preflight-1'))
  assert.equal(response.status, 200, response.text)
  assertNoInternalLeak(response, fx.ns)
  const body = response.body as PreflightResponse
  assert.equal(body.status, 'ok')
  assert.equal(body.preflight.profileKey, 'video-ic')
  assert.equal(body.preflight.configVersion, 1)
  assert.equal(body.preflight.kind, 'video')
  assert.equal(body.preflight.aspectRatio, '9:16')
  assert.equal(body.preflight.count, 1)
  assert.deepEqual(body.preflight.parameters, {
    prompt: '合成海边日落镜头',
    negativePrompt: '合成负面词',
    duration: '6',
    aspectRatio: '9:16',
    generateAudio: true,
  })
  assert.deepEqual(
    body.preflight.references.map((item) => ({
      role: item.role,
      assetId: item.assetId,
      versionId: item.versionId,
      mediaType: item.mediaType,
    })),
    [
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
      {
        role: 'video_reference',
        assetId: flow.GEN_VIDEO,
        versionId: flow.GEN_VIDEO_VERSION,
        mediaType: 'video/mp4',
      },
      {
        role: 'audio_reference',
        assetId: flow.GEN_AUDIO,
        versionId: flow.GEN_AUDIO_VERSION,
        mediaType: 'audio/mpeg',
      },
    ],
  )
  assertNoPlatformExecution(requestsBefore, operationsBefore)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  assert.equal(gen.heldRequestCount(fx), holdsBefore)
})

test('IC-008 预检在提交前拒绝模型不支持的参考组合与选项', async () => {
  const duplicateFirstFrame = [
    flow.generationReference('first_frame', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
    flow.generationReference('first_frame', flow.GEN_IMAGE_SECOND, flow.GEN_IMAGE_SECOND_VERSION),
  ]
  const tooManyReferences = Array.from({ length: 5 }, () =>
    flow.generationReference('reference', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION),
  )
  const cases: [string, Record<string, unknown>][] = [
    [
      'limited-role',
      validBody('ic-combo-1', {
        profileKey: 'video-limited',
        parameters: { prompt: '合成受限模型', aspectRatio: '16:9' },
        aspectRatio: '16:9',
        references: [
          flow.generationReference('last_frame', flow.GEN_IMAGE_SECOND, flow.GEN_IMAGE_SECOND_VERSION),
        ],
      }),
    ],
    [
      'first-frame-media',
      validBody('ic-combo-2', {
        profileKey: 'video-limited',
        parameters: { prompt: '合成首帧类型', aspectRatio: '16:9' },
        aspectRatio: '16:9',
        references: [flow.generationReference('first_frame', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION)],
      }),
    ],
    ['duplicate-first-frame', validBody('ic-combo-3', { references: duplicateFirstFrame })],
    ['too-many-references', validBody('ic-combo-4', { references: tooManyReferences })],
    [
      'aspect-ratio',
      validBody('ic-combo-5', {
        parameters: { prompt: '合成比例' },
        aspectRatio: '4:3',
      }),
    ],
    ['count', validBody('ic-combo-6', { count: 3 })],
    [
      'kind',
      validBody('ic-combo-7', {
        kind: 'image',
        references: [],
        parameters: { prompt: '合成图片类型' },
      }),
    ],
  ]
  for (const [key, request] of cases) {
    const requestsBefore = fx.harness.simulator.requests.length
    const operationsBefore = fx.harness.simulator.operations.length
    const response = await preflight(fx.projectA.id, request)
    assertApiError(response, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
    assertNoInternalLeak(response, fx.ns)
    assertNoPlatformExecution(requestsBefore, operationsBefore)
    assert.ok(key.length > 0)
  }
})

test('IC-008 预检拒绝未知、缺失、类型或枚举不合法的参数', async () => {
  const cases: [string, Record<string, unknown>][] = [
    ['unknown', validBody('ic-param-1', { parameters: { prompt: '合成', seed: 1 } })],
    ['missing-required', validBody('ic-param-2', { parameters: { duration: '6' } })],
    ['wrong-type', validBody('ic-param-3', { parameters: { prompt: '合成', duration: 6 } })],
    ['unknown-enum', validBody('ic-param-4', { parameters: { prompt: '合成', duration: '7' } })],
    ['wrong-boolean', validBody('ic-param-5', { parameters: { prompt: '合成', generateAudio: 'yes' } })],
    ['too-long', validBody('ic-param-6', { parameters: { prompt: '合'.repeat(401) } })],
  ]
  for (const [, request] of cases) {
    const requestsBefore = fx.harness.simulator.requests.length
    const operationsBefore = fx.harness.simulator.operations.length
    const response = await preflight(fx.projectA.id, request)
    assertApiError(response, 400, 'MODEL_INVALID_PARAMETERS', '模型参数不合法')
    assertNoInternalLeak(response, fx.ns)
    assertNoPlatformExecution(requestsBefore, operationsBefore)
  }
})

test('IC-008 预检按模型状态拒绝缺失、停用、撤权与过期', async () => {
  const cases: [string, number, string, string][] = [
    ['video-missing', 404, 'MODEL_PROFILE_NOT_FOUND', '模型配置不存在'],
    ['video-ic-disabled', 403, 'MODEL_PROFILE_DISABLED', '模型已停用'],
    ['video-ic-revoked', 403, 'MODEL_AUTHORIZATION_REVOKED', '模型授权已撤销'],
    ['video-ic-expired', 403, 'MODEL_AUTHORIZATION_EXPIRED', '模型授权已过期'],
  ]
  for (const [profileKey, status, code, message] of cases) {
    const requestsBefore = fx.harness.simulator.requests.length
    const operationsBefore = fx.harness.simulator.operations.length
    const response = await preflight(fx.projectA.id, validBody(`ic-model-${profileKey}`, { profileKey }))
    assertApiError(response, status, code, message)
    assertNoInternalLeak(response, fx.ns)
    assertNoPlatformExecution(requestsBefore, operationsBefore)
  }
})

test('IC-008 预检保持项目、素材与角色隔离', async () => {
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const viewer = await preflight(fx.projectA.id, validBody('ic-auth-viewer'), { cookie: viewerCookie })
  assertApiError(viewer, 403, 'ROLE_FORBIDDEN', '当前角色无权执行该操作')
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)

  for (const [key, projectId, assetId, versionId] of [
    ['foreign', fx.projectA.id, flow.GEN_FOREIGN, flow.GEN_FOREIGN_VERSION],
    ['foreign-project', fx.projectB.id, flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION],
  ] as const) {
    const denied = await preflight(
      projectId,
      validBody(`ic-asset-${key}`, {
        references: [flow.generationReference('first_frame', assetId, versionId)],
      }),
    )
    assert.equal(denied.status, 403, denied.text)
    assert.deepEqual(denied.body, { code: 'ASSET_FORBIDDEN', message: '素材不存在或无权访问' })
    assertNoInternalLeak(denied, fx.ns)
  }
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('IC-008 生成成功后归档为版本化视频资产', async () => {
  const first = await flow.postGeneration(fx, fx.projectA.id, validBody('ic-generate-sync-1'))
  const response = flow.generationResponseOf(first, 202)
  assert.equal(response.invocation.status, 'succeeded')
  assert.equal(response.invocation.usage !== null, true)
  assert.equal(response.registered.length, 1)
  const registration = response.registered[0]
  assert.ok(registration)
  assert.equal(registration.assetName, '生成视频 1')
  assert.equal(registration.version.contentType, 'video/mp4')
  assert.equal(registration.version.versionNumber, 1)
  assert.match(registration.version.versionId, /^av_sim_[0-9a-f]{24}$/u)
  assert.match(registration.version.fileName, /\.mp4$/u)
  const assetsPath = `/v1/workbench/workspaces/${fx.sc.group.workspaceId}/workbenches/ic/projects/${fx.projectA.id}/assets`
  const listed = await fx.harness.request(assetsPath, { cookie: fx.sc.group.account.cookie })
  assert.equal(listed.status, 200, listed.text)
  const assets = (
    listed.body as {
      assets: { id: string; category: string; versionCount: number; currentVersion: { versionId: string } }[]
    }
  ).assets
  const archived = assets.find((item) => item.id === registration.assetId)
  assert.ok(archived)
  assert.equal(archived.category, 'video')
  assert.equal(archived.versionCount, 1)
  assert.equal(archived.currentVersion.versionId, registration.version.versionId)
  const detail = await fx.harness.request(`${assetsPath}/${encodeURIComponent(registration.assetId)}`, {
    cookie: fx.sc.group.account.cookie,
  })
  assert.equal(detail.status, 200, detail.text)
  const versions = (detail.body as { asset: { versions: { versionId: string }[] } }).asset.versions
  assert.deepEqual(
    versions.map((item) => item.versionId),
    [registration.version.versionId],
  )
})

test('IC-008 丢回执后查单重放不重复扣费与归档', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const operationsBefore = fx.harness.simulator.operations.length
  const holdsBefore = gen.heldRequestCount(fx)
  const lostBody = validBody('ic-generate-lost-1', {
    parameters: {
      prompt: '合成丢回执镜头',
      negativePrompt: '合成负面词',
      duration: '6',
      aspectRatio: '9:16',
      generateAudio: true,
    },
  })
  fx.harness.simulator.loseNextResponseAfterCommit()
  const lostRaw = await flow.postGeneration(fx, fx.projectA.id, lostBody)
  const lost = flow.generationResponseOf(lostRaw, 200)
  assert.equal(lost.replayed, true)
  assert.equal(lost.invocation.status, 'succeeded')
  assert.equal(lost.registered.length, 1)
  assert.equal(lost.registered[0]?.version.contentType, 'video/mp4')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(gen.heldRequestCount(fx), holdsBefore + 1)

  const replayRaw = await flow.postGeneration(fx, fx.projectA.id, lostBody)
  const replay = flow.generationResponseOf(replayRaw, 200)
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.registered, lost.registered)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore + 1)
  assert.equal(gen.heldRequestCount(fx), holdsBefore + 1)
})

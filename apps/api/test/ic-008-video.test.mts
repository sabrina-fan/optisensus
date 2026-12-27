import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'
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
    resolution?: string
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

const SEEDANCE_VIDEO_GENERATION: SimGenerationConfig = {
  kinds: ['video'],
  resolutions: ['480p', '720p', '1080p'],
  aspectRatios: ['9:16', '16:9'],
  maxCount: 1,
  referenceRoles: ['reference', 'first_frame', 'last_frame', 'video_reference', 'audio_reference'],
  maxReferences: 5,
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

const first = flow.generationReference('first_frame', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)
const last = flow.generationReference('last_frame', flow.GEN_IMAGE_SECOND, flow.GEN_IMAGE_SECOND_VERSION)
const clip = flow.generationReference('video_reference', flow.GEN_VIDEO, flow.GEN_VIDEO_VERSION)
const voice = flow.generationReference('audio_reference', flow.GEN_AUDIO, flow.GEN_AUDIO_VERSION)
const image = { ...first, role: 'reference' }

function seedVideo(provider: 'seedance' | 'happywan', declaration: 'roles' | 'video' | 'purpose' = 'video') {
  // The simulator's profile writer only accepts numeric ratios. Return the MP-005 capability wire shape.
  fx.harness.simulator.overrideNext(200, {
    contractVersion: '0.8.0',
    traceId: 'scene-test',
    profiles: [
      {
        displayName: '合成视频',
        configVersion: 1,
        available: true,
        unavailableReason: null,
        rateLimit: null,
        authorization: { state: 'active', authorized: true, expiresAt: null },
        provider,
        profileKey: 'scene-' + provider,
        modelId: 'synthetic-video',
        purpose: 'media.generate',
        capabilities: [
          'media.generate',
          ...(declaration === 'purpose' ? [] : ['generation.video']),
          ...(declaration === 'roles' ? IC_VIDEO_ROLES.map((role) => 'generation.role.' + role) : []),
        ],
        parameters: {
          prompt: { type: 'string', required: true },
          durationSec: { type: 'integer', required: true, min: -1, max: 60 },
          draft: { type: 'boolean' },
          fps: { type: 'integer', min: 1, max: 120 },
          omniReferenceTaskType: { type: 'enum', enum: ['auto', 'reference', 'edit', 'extend'] },
        },
        generation: {
          ...VIDEO_GENERATION,
          maxCount: 2,
          aspectRatios: ['adaptive', '9:16', '2:1'],
          resolutions: ['480p', '720p', '1080p', '1440p'],
        },
      },
    ],
  })
}

function scene(
  provider: string,
  references: Record<string, unknown>[],
  parameters: Record<string, unknown> = {},
  ratio = 'adaptive',
) {
  return validBody('scene-check', {
    profileKey: 'scene-' + provider,
    references,
    aspectRatio: ratio,
    resolution: '720p',
    parameters: { prompt: '合成镜头', durationSec: 5, ...parameters },
  })
}

test('IC-008 从 generation 声明读取首尾帧与 adaptive，无需重复声明比例参数', async () => {
  for (const provider of ['seedance', 'happywan'] as const) {
    seedVideo(provider)
    const response = await preflight(fx.projectA.id, scene(provider, [first, last]))
    assert.equal(response.status, 200, provider + response.text)
    assert.equal((response.body as PreflightResponse).preflight.aspectRatio, 'adaptive')
    assert.equal((response.body as PreflightResponse).preflight.resolution, '720p')
  }
})

async function budgetCounts() {
  const { workspaceId, account } = fx.sc.group
  const result = await fx.harness.request(
    '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/usage/summary',
    { cookie: account.cookie },
  )
  assert.equal(result.status, 200, result.text)
  const { counts } = result.body as { counts: { reservations: number; ledgerEntries: number } }
  return [counts.reservations, counts.ledgerEntries] as const
}

let seedanceBudget: Promise<void> | undefined
function ensureSeedanceBudget(): Promise<void> {
  if (seedanceBudget === undefined) {
    const { workspaceId, account } = fx.sc.group
    seedanceBudget = configureTestModelBudget(fx.harness.base, account, {
      workspaceId,
      workbench: 'ic',
      model: 'vendor-l-seedance-v1',
      operation: 'media.generate',
      terms: [{ unit: 'provider_fee_micros', estimateAmount: 100 }],
    })
  }
  return seedanceBudget
}

test('IC-008 HappyWan 省略比例时仍不得把帧与视频参考混送，不占预算不下单', async () => {
  const prior = await budgetCounts()
  const { requests, operations } = fx.harness.simulator
  const before = [requests.length, operations.length] as const
  seedVideo('happywan', 'roles')
  const response = await preflight(fx.projectA.id, {
    ...scene('happywan', [first, clip]),
    aspectRatio: undefined,
  })
  assertNoPlatformExecution(...before)
  assert.deepEqual(await budgetCounts(), prior)
  assertApiError(response, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
})

for (const provider of ['seedance', 'happywan'] as const) {
  test('IC-008 ' + provider + ' 逐项核对帧、全模态、编辑与延长，预检不预留也不执行', async () => {
    const prior = await budgetCounts()
    const before = [fx.harness.simulator.requests.length, fx.harness.simulator.operations.length] as const
    const errors: string[] = []
    const auto = { omniReferenceTaskType: 'auto' }
    const edit = { omniReferenceTaskType: 'edit', durationSec: -1 }
    const extend = { omniReferenceTaskType: 'extend' }
    const reference = { omniReferenceTaskType: 'reference' }
    const genericVideo = { ...clip, role: 'reference' }
    const authorized = { ...image, realPerson: true, assetUri: 'asset://approved' }
    const happy = provider === 'happywan'
    async function check(
      name: string,
      ok: boolean,
      refs: Record<string, unknown>[],
      params: Record<string, unknown> = {},
      ratio: string | null = 'adaptive',
    ) {
      seedVideo(provider)
      const request = scene(provider, refs, params)
      request.aspectRatio = ratio ?? undefined
      const response = await preflight(fx.projectA.id, request)
      if (response.status !== (ok ? 200 : 422)) errors.push(name + ' ' + response.status)
      else if (!ok)
        assertApiError(response, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
    }
    await check('首帧', true, [first])
    await check('单尾帧', happy, [last])
    await check('首帧自动', happy, [first], auto)
    await check('缺省比例', happy, [first], {}, null)
    await check('固定比例帧', false, [first, last], {}, '9:16')
    await check('帧指定全模态', false, [first], reference)
    for (const ref of [image, clip, voice, genericVideo]) await check('帧混参考', false, [first, ref])
    await check('人物视频、普通尾图和音色', true, [genericVideo, image, voice], reference, '9:16')
    await check('视频编辑', true, [genericVideo, image], edit)
    await check('编辑缺视频', false, [image], edit)
    await check('编辑时长', false, [clip], { ...edit, durationSec: 5 })
    await check('延长固定比例', false, [clip], extend, '9:16')
    await check('视频延长', true, [genericVideo], extend)
    await check('延长混图', !happy, [clip, image], extend)
    await check('文生视频', true, [], {}, '9:16')
    await check('无参考指定任务', false, [], reference)
    await check('真人授权不通用', !happy, [authorized])
    await check('缺真人授权', false, [{ ...image, realPerson: true }])
    await check('短片时长', happy, [clip], { durationSec: 2 })
    assertNoPlatformExecution(...before)
    assert.deepEqual(await budgetCounts(), prior)
    assert.deepEqual(errors, [])
  })
}

test('IC-008 已定价 Seedance 预检零预留，非法直接提交不占预算，合法送单仅一次', async () => {
  await ensureSeedanceBudget()
  const { simulator } = fx.harness
  const prior = await budgetCounts()
  const before = [simulator.requests.length, simulator.operations.length] as const
  const request = {
    ...scene('seedance', [clip], {}, '9:16'),
    profileKey: 'seedance-video',
    idempotencyKey: 'scene-funded',
  }
  const bad = await preflight(fx.projectA.id, { ...request, references: [first, clip] })
  assert.equal(bad.status, 422, bad.text)
  const badDirect = await flow.postGeneration(fx, fx.projectA.id, {
    ...request,
    idempotencyKey: 'scene-funded-invalid-direct',
    references: [first, clip],
  })
  assertApiError(badDirect, 422, 'MODEL_GENERATION_COMBINATION_UNSUPPORTED', '模型不支持该生成参数组合')
  assertNoPlatformExecution(...before)
  assert.deepEqual(await budgetCounts(), prior)
  const valid = await preflight(fx.projectA.id, request)
  assert.equal(valid.status, 200, valid.text)
  assertNoPlatformExecution(...before)
  assert.deepEqual(await budgetCounts(), prior)
  const accepted = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 202)
  assert.equal(accepted.invocation.status, 'succeeded')
  assert.equal(simulator.operations.length, before[1] + 1)
  const posts = simulator.requests
    .slice(before[0])
    .filter((item) => item.method === 'POST' && item.path === '/v1/models/invocations')
  assert.equal(posts.length, 1)
  const after = await budgetCounts()
  assert.equal(after[0], prior[0] + 1)
  assert.ok(after[1] > prior[1])
})

test('IC-008 仅声明 media.generate 的档案允许按 generation.kinds 预检视频', async () => {
  seedVideo('seedance', 'purpose')
  const response = await preflight(fx.projectA.id, scene('seedance', [first]))
  assert.equal(response.status, 200, response.text)
})

test('IC-008 档案放宽的选项不能覆盖供应商视频限制', async () => {
  const errors: string[] = []
  for (const provider of ['seedance', 'happywan'] as const) {
    const base = scene(provider, [clip])
    for (const [name, request] of Object.entries({
      draft: scene(provider, [clip], { draft: true }),
      fps: scene(provider, [clip], { fps: 30 }),
      duration: scene(provider, [clip], { durationSec: 46 }),
      resolution: { ...base, resolution: '1440p' },
      ratio: { ...base, aspectRatio: '2:1' },
      count: { ...base, count: 2 },
    })) {
      seedVideo(provider)
      const result = await preflight(fx.projectA.id, request)
      if (result.status !== 422) errors.push(provider + ' ' + name + ' ' + result.status)
    }
  }
  seedVideo('seedance')
  const draft = await preflight(fx.projectA.id, {
    ...scene('seedance', [clip], { draft: true }),
    resolution: '480p',
  })
  assert.equal(draft.status, 200, draft.text)
  assert.deepEqual(errors, [])
})

test('IC-008 原单重放跳过新单预检，不因当前档案收窄而拒绝或重复结算', async () => {
  await ensureSeedanceBudget()
  const { simulator } = fx.harness
  const request = {
    ...scene('seedance', [clip], {}, '9:16'),
    profileKey: 'seedance-video',
    idempotencyKey: 'scene-replay-after-narrowing',
  }
  const accepted = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 202)
  assert.equal(accepted.invocation.status, 'succeeded')
  const prior = await budgetCounts()
  const before = [simulator.requests.length, simulator.operations.length] as const
  simulator.publish(fx.ns, 'seedance-video', {
    generation: { ...SEEDANCE_VIDEO_GENERATION, resolutions: ['480p'] },
  })
  try {
    const replay = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 200)
    assert.equal(replay.replayed, true)
    assert.equal(replay.invocation.invocationId, accepted.invocation.invocationId)
    assert.equal(simulator.operations.length, before[1])
    assert.deepEqual(await budgetCounts(), prior)
  } finally {
    simulator.publish(fx.ns, 'seedance-video', { generation: SEEDANCE_VIDEO_GENERATION })
  }
})

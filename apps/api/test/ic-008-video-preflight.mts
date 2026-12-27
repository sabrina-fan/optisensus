import assert from 'node:assert/strict'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'
import {
  fx,
  viewerCookie,
  preflight,
  validBody,
  assertNoPlatformExecution,
  type PreflightResponse,
} from './ic-008-video-fixture.mts'

export async function verifyAuthorizedPreflight() {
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
}

export async function verifyUnsupportedCombinations() {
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
}

export async function verifyParameterErrors() {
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
}

export async function verifyModelAvailability() {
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
}

export async function verifyProjectIsolation() {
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
}

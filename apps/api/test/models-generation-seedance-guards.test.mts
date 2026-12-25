import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'

let fx: flow.GenerationFixture

const ref = flow.generationReference
const body = flow.generationBody

const AUTHORIZED_SEGMENT = {
  ...ref('reference', flow.GEN_IMAGE_EXTERNAL, flow.GEN_IMAGE_EXTERNAL_VERSION),
  realPerson: true,
  assetUri: 'asset://seedance-segment-01',
}

function guardRequest(
  idempotencyKey: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return body(idempotencyKey, {
    profileKey: 'seedance-video',
    kind: 'video',
    aspectRatio: '9:16',
    resolution: '720p',
    references: [AUTHORIZED_SEGMENT],
    parameters: { prompt: '合成分段校验', durationSec: 5 },
    ...overrides,
  })
}

function broadRequest(
  idempotencyKey: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return guardRequest(idempotencyKey, { profileKey: 'seedance-broad', ...overrides })
}

async function assertRejected(
  key: string,
  request: Record<string, unknown>,
  expected: {
    status: number
    code: string
    message: string
    platformCalls: number
  },
): Promise<void> {
  const requestsBefore = fx.harness.simulator.requests.length
  const operationsBefore = fx.harness.simulator.operations.length
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const holdsBefore = gen.heldRequestCount(fx)
  const response = await flow.postGeneration(fx, fx.projectA.id, request)
  assertApiError(response, expected.status, expected.code, expected.message)
  assertNoInternalLeak(response, fx.ns)
  assert.equal(fx.harness.simulator.requests.length - requestsBefore, expected.platformCalls, key)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore, key)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore, key)
  assert.equal(gen.heldRequestCount(fx), holdsBefore, key)
  if (expected.platformCalls === 1) {
    gen.assertSubmitEnvelope(
      gen.submitRecord(fx, requestsBefore),
      fx,
      request.profileKey as string,
      request.idempotencyKey as string,
    )
  }
}

function invalidShapeBodies(): Record<string, unknown>[] {
  return [
    guardRequest('gen-sd-invalid-1', { resolution: '0p' }),
    guardRequest('gen-sd-invalid-2', { resolution: 720 }),
    guardRequest('gen-sd-invalid-3', {
      references: [
        { ...ref('reference', flow.GEN_IMAGE_EXTERNAL, flow.GEN_IMAGE_EXTERNAL_VERSION), realPerson: 'yes' },
      ],
    }),
    guardRequest('gen-sd-invalid-4', {
      references: [
        {
          ...ref('reference', flow.GEN_IMAGE_EXTERNAL, flow.GEN_IMAGE_EXTERNAL_VERSION),
          assetUri: 'https://vendor.example/segment',
        },
      ],
    }),
    guardRequest('gen-sd-invalid-5', {
      references: [
        {
          ...AUTHORIZED_SEGMENT,
          extra: true,
        },
      ],
    }),
  ]
}

function resolutionBodies(): [string, Record<string, unknown>][] {
  const missing = guardRequest('gen-sd-res-missing')
  delete missing.resolution
  return [
    ['gen-sd-res-missing', missing],
    [
      'gen-sd-res-unconfigured',
      body('gen-sd-res-unconfigured', {
        profileKey: 'video-default',
        kind: 'video',
        aspectRatio: '9:16',
        resolution: '720p',
        references: [],
        parameters: {},
      }),
    ],
    ['gen-sd-res-outside-config', guardRequest('gen-sd-res-outside-config', { resolution: '1440p' })],
  ]
}

function providerUnsupportedBodies(): [string, Record<string, unknown>][] {
  return [
    ['gen-sd-pro-1', broadRequest('gen-sd-pro-1', { resolution: '1440p' })],
    ['gen-sd-pro-2', broadRequest('gen-sd-pro-2', { aspectRatio: '2:1' })],
    ['gen-sd-pro-3', broadRequest('gen-sd-pro-3', { count: 2 })],
    ['gen-sd-pro-4', broadRequest('gen-sd-pro-4', { parameters: { prompt: '合成', durationSec: 31 } })],
    ['gen-sd-pro-5', broadRequest('gen-sd-pro-5', { parameters: { prompt: '   ', durationSec: 5 } })],
    [
      'gen-sd-pro-6',
      broadRequest('gen-sd-pro-6', {
        parameters: { prompt: '合成', durationSec: 5, fps: 24 },
      }),
    ],
    [
      'gen-sd-pro-7',
      broadRequest('gen-sd-pro-7', {
        references: [ref('mask', flow.GEN_IMAGE_OWNER, flow.GEN_IMAGE_OWNER_VERSION)],
      }),
    ],
  ]
}

function missingParameterBodies(): [string, Record<string, unknown>][] {
  return [
    ['gen-sd-param-1', guardRequest('gen-sd-param-1', { parameters: { durationSec: 5 } })],
    ['gen-sd-param-2', guardRequest('gen-sd-param-2', { parameters: { prompt: '缺少时长' } })],
    ['gen-sd-param-3', guardRequest('gen-sd-param-3', { parameters: { prompt: '', durationSec: 5 } })],
  ]
}

before(async () => {
  fx = await flow.startGenerationFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-S 拒绝非法档位、授权字段与参考项形态且不触达中台', async () => {
  for (const request of invalidShapeBodies()) {
    await assertRejected(String(request.idempotencyKey), request, {
      status: 400,
      code: 'INVALID_INPUT',
      message: '请求参数不合法',
      platformCalls: 0,
    })
  }
})

test('MP-005-S 档位缺失、未配置或不在配置内时显式拒绝且不静默替换', async () => {
  for (const [key, request] of resolutionBodies()) {
    await assertRejected(key, request, {
      status: 422,
      code: 'MODEL_GENERATION_COMBINATION_UNSUPPORTED',
      message: '模型不支持该生成参数组合',
      platformCalls: 1,
    })
  }
})

test('MP-005-S 未授权真人素材与缺少授权素材引用时阻断提交', async () => {
  const denied = guardRequest('gen-sd-auth-1', {
    references: [
      {
        ...ref('reference', flow.GEN_RELEASED, flow.GEN_RELEASED_VERSION),
        realPerson: true,
        assetUri: 'asset://seedance-released',
      },
    ],
  })
  await assertRejected('gen-sd-auth-1', denied, {
    status: 403,
    code: 'ASSET_FORBIDDEN',
    message: '素材不存在或无权访问',
    platformCalls: 0,
  })
  const missingWithFlag = guardRequest('gen-sd-auth-2', {
    references: [
      {
        ...ref('reference', flow.GEN_IMAGE_EXTERNAL, flow.GEN_IMAGE_EXTERNAL_VERSION),
        realPerson: true,
      },
    ],
  })
  await assertRejected('gen-sd-auth-2', missingWithFlag, {
    status: 422,
    code: 'MODEL_GENERATION_AUTHORIZATION_REQUIRED',
    message: '模型生成缺少真人授权',
    platformCalls: 1,
  })
})

test('MP-005-S 供应商不支持的档位、比例、数量、参考或参数显式报告且不静默替换', async () => {
  for (const [key, request] of providerUnsupportedBodies()) {
    await assertRejected(key, request, {
      status: 422,
      code: 'MODEL_GENERATION_UNSUPPORTED',
      message: '模型供应商不支持该生成任务',
      platformCalls: 1,
    })
  }
  for (const [key, request] of missingParameterBodies()) {
    await assertRejected(key, request, {
      status: 400,
      code: 'MODEL_INVALID_PARAMETERS',
      message: '模型参数不合法',
      platformCalls: 1,
    })
  }
})

test('MP-005-S 不支持取消的 Seedance 任务显式返回 409 且任务保持原状态', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const holdsBefore = gen.heldRequestCount(fx)
  const request = guardRequest('gen-sd-nocancel-1', {
    profileKey: 'seedance-nocancel',
    resolution: '480p',
    parameters: { prompt: '不可取消', durationSec: 4 },
  })
  const pending = flow.generationResponseOf(await flow.postGeneration(fx, fx.projectA.id, request), 202)
  assert.equal(pending.invocation.status, 'pending')
  assert.match(pending.invocation.providerRequestId ?? '', /^provider-\d+$/u)
  const operationsBefore = fx.harness.simulator.operations.length
  const raw = await fx.harness.api(
    fx.sc,
    `/invocations/${encodeURIComponent(pending.invocation.invocationId)}/cancel`,
    { method: 'POST', body: {} },
  )
  assertApiError(raw, 409, 'MODEL_CANCEL_UNSUPPORTED', '供应商不支持取消')
  assertNoInternalLeak(raw, fx.ns)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  const persisted = fx.harness.simulator.invocation(fx.ns, pending.invocation.invocationId)
  assert.equal(persisted?.status, 'pending')
  assert.equal(persisted?.cancelRequested, false)
  assert.equal(persisted?.providerRequestId, pending.invocation.providerRequestId)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  assert.equal(gen.heldRequestCount(fx), holdsBefore)
})

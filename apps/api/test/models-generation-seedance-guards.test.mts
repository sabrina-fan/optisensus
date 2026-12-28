import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import * as flow from './support/mp-005-generation-flow.mts'
import * as gen from './support/mp-005-generation-asserts.mts'
import { assertApiError, assertNoInternalLeak } from './support/mp-005-test-support.mts'
import { FEE, usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'
import { fundVideo, videoPrice } from './support/ic-video-price.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'

const models = new Map([
  ['video-default', 'vendor-l-video-v1'],
  ['seedance-video', 'vendor-l-seedance-v1'],
  ['seedance-broad', 'vendor-l-seedance-broad-v1'],
  ['seedance-nocancel', 'vendor-l-seedance-no-cancel-async-v1'],
])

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

function bindModel(request: Record<string, unknown>) {
  const modelId = models.get(String(request.profileKey))
  assert.ok(modelId)
  return { ...request, expectedModel: { modelId, configVersion: 1 } }
}

function video(suffix: string, body?: unknown) {
  const path = projectModelsPath(fx.sc, fx.projectA.id, '/generate/video/' + suffix)
  return fx.harness.request(path, {
    cookie: fx.sc.group.account.cookie,
    ...(body !== undefined && { method: 'POST', body }),
  })
}

async function orderState() {
  const history = await video('orders')
  assert.equal(history.status, 200, history.text)
  const usage = await fx.harness.request(usagePath(fx.sc, '/summary'), { cookie: fx.sc.group.account.cookie })
  assert.equal(usage.status, 200, usage.text)
  const { orders } = history.body as { orders: { taskId: string; invocationId: string }[] }
  const { accounts, reservations, ledgerEntries } = usage.body as SummaryView
  return { orders, accounts, reservations, ledgerEntries }
}

async function assertNoOrder() {
  const state = await orderState()
  assert.deepEqual(state.orders, [])
  assert.deepEqual(state.reservations, [])
  assert.deepEqual(state.ledgerEntries, [])
  for (const entry of state.accounts) {
    assert.equal(entry.reservedAmount, 0)
    assert.equal(entry.settledAmount, 0)
  }
}

async function assertRejected(
  key: string,
  request: Record<string, unknown>,
  expected: {
    status: number
    code: string
    message: string
    readCapabilities: boolean
  },
): Promise<void> {
  const bound = bindModel(request)
  const submit = () => flow.postGeneration(fx, fx.projectA.id, { ...bound, confirmation: '0'.repeat(64) })
  for (const send of [() => video('quote', bound), submit]) {
    const requestsBefore = fx.harness.simulator.requests.length
    const operationsBefore = fx.harness.simulator.operations.length
    const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
    const holdsBefore = gen.heldRequestCount(fx)
    const response = await send()
    assertApiError(response, expected.status, expected.code, expected.message)
    assertNoInternalLeak(response, fx.ns)
    const calls = fx.harness.simulator.requests.slice(requestsBefore)
    assert.deepEqual(
      calls.map((r) => [r.method, r.path]),
      expected.readCapabilities ? [['GET', '/v1/models/capabilities']] : [],
      key,
    )
    if (expected.readCapabilities) assert.ok(calls[0]?.claims?.scope.split(/\s+/u).includes('model.read'))
    assert.equal(fx.harness.simulator.operations.length, operationsBefore, key)
    assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore, key)
    assert.equal(gen.heldRequestCount(fx), holdsBefore, key)
    await assertNoOrder()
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
  for (const [profileKey, model] of models) {
    videoPrice(fx.harness.simulator, profileKey, true)
    await fundVideo(fx.harness.base, fx.sc.group, model)
  }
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
      readCapabilities: false,
    })
  }
})

test('MP-005-S 档位缺失、未配置或不在配置内时显式拒绝且不静默替换', async () => {
  for (const [key, request] of resolutionBodies()) {
    await assertRejected(key, request, {
      status: 422,
      code: 'MODEL_GENERATION_COMBINATION_UNSUPPORTED',
      message: '模型不支持该生成参数组合',
      readCapabilities: true,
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
    readCapabilities: false,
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
    readCapabilities: true,
  })
})

test('MP-011 纯空白提示在中台核价前拒绝，直接提交也不预留', async () => {
  const request = broadRequest('gen-sd-pro-5', { parameters: { prompt: '   ', durationSec: 5 } })
  await assertRejected('gen-sd-pro-5', request, {
    status: 422,
    code: 'MODEL_GENERATION_UNSUPPORTED',
    message: '模型供应商不支持该生成任务',
    readCapabilities: true,
  })
})

test('MP-005-S 供应商不支持的档位、比例、数量、参考或参数显式报告且不静默替换', async () => {
  for (const [key, request] of providerUnsupportedBodies()) {
    await assertRejected(key, request, {
      status: 422,
      code: 'MODEL_GENERATION_UNSUPPORTED',
      message: '模型供应商不支持该生成任务',
      readCapabilities: true,
    })
  }
  for (const [key, request] of missingParameterBodies()) {
    await assertRejected(key, request, {
      status: 400,
      code: 'MODEL_INVALID_PARAMETERS',
      message: '模型参数不合法',
      readCapabilities: true,
    })
  }
})

async function confirmedSubmission(request: Record<string, unknown>) {
  const bound = bindModel(request)
  const { simulator } = fx.harness
  const start = simulator.requests.length
  const operations = simulator.operations.length
  const rejected = await flow.postGeneration(fx, fx.projectA.id, bound)
  assertApiError(rejected, 409, 'PRICE_CHANGED', '请先核对并确认视频费用')
  assert.equal(simulator.requests.length, start)
  const result = await video('quote', bound)
  assert.equal(result.status, 200, result.text)
  const { quote } = result.body as { quote: { estimate: number; confirmation: string } }
  assert.equal(quote.estimate, 100)
  assert.match(quote.confirmation, /^[a-f0-9]{64}$/u)
  await assertNoOrder()
  assert.equal(simulator.operations.length, operations)
  assert.deepEqual(
    simulator.requests.slice(start).map((r) => r.path),
    ['/v1/models/capabilities', '/v1/models/cost/quote'],
  )
  const raw = await flow.postGeneration(fx, fx.projectA.id, { ...bound, confirmation: quote.confirmation })
  const pending = flow.generationResponseOf(raw, 202)
  const sent = gen.assertSubmitEnvelope(
    gen.submitRecord(fx, start),
    fx,
    'seedance-nocancel',
    'gen-sd-nocancel-1',
  )
  assert.partialDeepStrictEqual(sent, {
    parameters: request.parameters,
    input: { generation: { resolution: '480p', aspectRatio: '9:16' } },
  })
  assert.equal(simulator.operations.length, operations + 1)
  return pending.invocation
}

test('MP-005-S 不支持取消的 Seedance 任务显式返回 409 且任务保持原状态', async () => {
  const assetsBefore = await gen.projectAssetCount(fx, fx.projectA.id)
  const holdsBefore = gen.heldRequestCount(fx)
  const request = guardRequest('gen-sd-nocancel-1', {
    profileKey: 'seedance-nocancel',
    resolution: '480p',
    parameters: { prompt: '不可取消', durationSec: 4 },
  })
  const pending = await confirmedSubmission(request)
  assert.equal(pending.status, 'pending')
  assert.match(pending.providerRequestId ?? '', /^provider-\d+$/u)
  const original = await orderState()
  assert.equal(original.orders.length, 1)
  assert.partialDeepStrictEqual(original.orders[0], {
    invocationId: pending.invocationId,
    resolution: '480p',
    idempotencyKey: 'gen-sd-nocancel-1',
    invocationStatus: 'pending',
  })
  assert.equal(original.reservations.length, 1)
  assert.equal(original.reservations[0]?.taskId, original.orders[0]?.taskId)
  assert.equal(
    original.accounts.find((a) => a.unit === FEE && a.model === models.get('seedance-nocancel'))
      ?.reservedAmount,
    100,
  )
  const operationsBefore = fx.harness.simulator.operations.length
  const raw = await video('cancel', { invocationId: pending.invocationId })
  assert.deepEqual(await orderState(), original)
  assertApiError(raw, 409, 'MODEL_CANCEL_UNSUPPORTED', '供应商不支持取消')
  assertNoInternalLeak(raw, fx.ns)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  const persisted = fx.harness.simulator.invocation(fx.ns, pending.invocationId)
  assert.equal(persisted?.status, 'pending')
  assert.equal(persisted?.cancelRequested, false)
  assert.equal(persisted?.providerRequestId, pending.providerRequestId)
  assert.equal(await gen.projectAssetCount(fx, fx.projectA.id), assetsBefore)
  assert.equal(gen.heldRequestCount(fx), holdsBefore)
})

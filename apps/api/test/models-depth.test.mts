import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  invalidInputBody,
  projectForbiddenBody,
  roleForbiddenBody,
} from './support/permissions-http-flow.mts'
import {
  DEPTH_OWNER_DIGEST,
  DEPTH_OWNER_VERSION,
  DEPTH_USAGE,
  assertApiError,
  assertBlockedDepth,
  assertDepthSubmitRecord,
  assertNoInternalLeak,
  assertReplayMatches,
  depthBody,
  depthResponseOf,
  expectedDepthOutput,
  postDepth,
  startDepthFixture,
  type DepthFixture,
} from './support/mp-005-depth-flow.mts'
import { invocationOf } from './support/mp-005-test-support.mts'

let fx: DepthFixture

const OWNER_SAMPLE = {
  assetVersionId: DEPTH_OWNER_VERSION,
  digest: DEPTH_OWNER_DIGEST,
  mediaType: 'video/mp4',
}

before(async () => {
  fx = await startDepthFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-D 云深度请求映射连续深度帧与授权样片版本', async () => {
  const response = await postDepth(fx, fx.projectA.id, depthBody('depth-1'))
  const body = depthResponseOf(response, 202)
  const expected = expectedDepthOutput(OWNER_SAMPLE, 3, 100)
  assert.equal(body.replayed, false)
  assert.deepEqual(body.depth, expected)
  assert.equal(body.invocation.status, 'succeeded')
  assert.equal(body.invocation.purpose, 'vision.depth')
  assert.equal(body.invocation.provider, 'http')
  assert.equal(body.invocation.modelId, 'vendor-l-depth-v1')
  assert.equal(body.invocation.profileKey, 'depth-default')
  assert.equal(body.invocation.credentialAlias, 'vendor-l')
  assert.deepEqual(body.invocation.parameters, {})
  assert.equal(body.invocation.stream, null)
  assert.equal(body.invocation.error, null)
  assert.ok(body.invocation.providerRequestId)
  assert.ok(body.invocation.completedAt)
  assert.deepEqual(body.invocation.usage, DEPTH_USAGE)
  assert.deepEqual(body.invocation.output, expected)
  assertNoInternalLeak(response, fx.ns)
  assertDepthSubmitRecord(fx.harness.simulator.requests.at(-1), {
    profileKey: 'depth-default',
    parameters: {},
    sample: OWNER_SAMPLE,
    frameCount: 3,
    frameIntervalMs: 100,
  })
})

test('MP-005-D 深度幂等重放返回原结果，换帧数或间隔返回冲突', async () => {
  const body = depthBody('depth-idem-1', { frameCount: 2, frameIntervalMs: 50 })
  const first = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 202)
  assert.equal(first.replayed, false)
  const operationsBefore = fx.harness.simulator.operations.length
  const replay = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 200)
  assertReplayMatches(first, replay)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  for (const override of [{ frameCount: 4 }, { frameIntervalMs: 200 }]) {
    const conflict = await postDepth(fx, fx.projectA.id, { ...body, ...override })
    assertApiError(conflict, 409, 'MODEL_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求')
  }
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('MP-005-D 供应商视频描述、缺帧、错序与非法规格输出均显式阻断', async () => {
  const cases: [string, string, string][] = [
    ['depth-block-text', 'depth-text', 'MODEL_DEPTH_FRAMES_INVALID'],
    ['depth-block-missing', 'depth-missing', 'MODEL_DEPTH_FRAMES_INVALID'],
    ['depth-block-gap', 'depth-gap', 'MODEL_DEPTH_FRAMES_INVALID'],
    ['depth-block-order', 'depth-order', 'MODEL_DEPTH_FRAMES_INVALID'],
    ['depth-block-values', 'depth-values', 'MODEL_DEPTH_OUTPUT_INVALID'],
    ['depth-block-dims', 'depth-dims', 'MODEL_DEPTH_OUTPUT_INVALID'],
  ]
  for (const [key, profileKey, code] of cases) {
    await assertBlockedDepth(fx, key, profileKey, code)
  }
})

test('MP-005-D 可配置百炼逐帧深度请求被显式阻断且不降级为视频描述', async () => {
  const operationsBefore = fx.harness.simulator.operations.length
  const requestsBefore = fx.harness.simulator.requests.length
  const body = depthBody('depth-bailian-1', { profileKey: 'depth-bailian' })
  const response = await postDepth(fx, fx.projectA.id, body)
  assertApiError(response, 422, 'MODEL_DEPTH_UNSUPPORTED', '模型供应商不支持逐帧深度输出')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assert.equal(fx.harness.simulator.requests.length, requestsBefore + 1)
  assertDepthSubmitRecord(fx.harness.simulator.requests.at(-1), {
    profileKey: 'depth-bailian',
    parameters: {},
    sample: OWNER_SAMPLE,
    frameCount: 3,
    frameIntervalMs: 100,
  })
  const repeated = await postDepth(fx, fx.projectA.id, body)
  assertApiError(repeated, 422, 'MODEL_DEPTH_UNSUPPORTED', '模型供应商不支持逐帧深度输出')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('MP-005-D 深度入口拒绝越权、释放、失效、删除、外部与图片样片', async () => {
  const requestsBefore = fx.harness.simulator.requests.length
  const denied: [string, string, string, string][] = [
    [fx.projectB.id, 'depth-deny-cross', 'asset_depth_owner', DEPTH_OWNER_VERSION],
    [fx.projectB.id, 'depth-deny-released', 'asset_depth_ref_released', 'pv_depth_ref_released'],
    [fx.projectB.id, 'depth-deny-stale', 'asset_depth_ref_stale', 'pv_depth_ref_stale'],
    [fx.projectA.id, 'depth-deny-deleted', 'asset_depth_deleted', 'pv_depth_deleted'],
    [fx.projectA.id, 'depth-deny-foreign', 'asset_depth_foreign', 'pv_depth_foreign'],
    [fx.projectA.id, 'depth-deny-version', 'asset_depth_owner', 'pv_depth_wrong'],
    [fx.projectA.id, 'depth-deny-missing', 'asset_depth_missing', DEPTH_OWNER_VERSION],
  ]
  for (const [projectId, key, assetId, versionId] of denied) {
    const response = await postDepth(fx, projectId, depthBody(key, { assetId, versionId }))
    assert.equal(response.status, 403, response.text)
    assert.deepEqual(response.body, { code: 'ASSET_FORBIDDEN', message: '素材不存在或无权访问' })
    assertNoInternalLeak(response, fx.ns)
  }
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
  const image = await postDepth(
    fx,
    fx.projectA.id,
    depthBody('depth-image-1', { assetId: 'asset_depth_image', versionId: 'pv_depth_image' }),
  )
  assert.equal(image.status, 400)
  assert.deepEqual(image.body, invalidInputBody)
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
})

test('MP-005-D 深度入口允许项目有效授权视频引用并传递引用版本与摘要', async () => {
  const operationsBefore = fx.harness.simulator.operations.length
  const response = await postDepth(
    fx,
    fx.projectB.id,
    depthBody('depth-ref-1', {
      assetId: 'asset_depth_ref_ok',
      versionId: 'pv_depth_ref_ok',
      frameCount: 2,
      frameIntervalMs: 250,
    }),
  )
  const body = depthResponseOf(response, 202)
  const sample = {
    assetVersionId: 'pv_depth_ref_ok',
    digest: 'd'.repeat(64),
    mediaType: 'video/webm',
  }
  assert.deepEqual(body.depth, expectedDepthOutput(sample, 2, 250))
  assert.equal(body.invocation.status, 'succeeded')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assertDepthSubmitRecord(fx.harness.simulator.requests.at(-1), {
    profileKey: 'depth-default',
    parameters: {},
    sample,
    frameCount: 2,
    frameIntervalMs: 250,
  })
})

test('MP-005-D 深度入口校验项目权限、角色、登录态与跨场景访问', async () => {
  const viewer = await fx.harness.addViewer(fx.sc)
  const requestsBefore = fx.harness.simulator.requests.length
  const body = depthBody('depth-auth-1')
  const viewerResponse = await postDepth(fx, fx.projectA.id, body, { cookie: viewer.cookie })
  assert.equal(viewerResponse.status, 403)
  assert.deepEqual(viewerResponse.body, roleForbiddenBody)
  const anonymous = await fx.harness.request(
    `/v1/workbench/workspaces/${fx.sc.group.workspaceId}/workbenches/${fx.sc.group.workbench}` +
      `/projects/${fx.projectA.id}/models/depth`,
    { method: 'POST', body },
  )
  assert.equal(anonymous.status, 401)
  assert.deepEqual(Object.keys(anonymous.body as object).sort(), ['code', 'message'])
  const foreignProject = await postDepth(fx, 'prj_missing_auth', body)
  assert.equal(foreignProject.status, 403)
  assert.deepEqual(foreignProject.body, projectForbiddenBody)
  const crossScenario = await postDepth(fx, fx.otherProject.id, body, {
    scenario: fx.otherSc,
    cookie: fx.sc.group.account.cookie,
  })
  assert.equal(crossScenario.status, 403)
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
})

test('MP-005-D 深度输入校验帧数、间隔、样片标识、参数与用途不匹配', async () => {
  const requestsBefore = fx.harness.simulator.requests.length
  const body = depthBody('depth-invalid-base')
  const invalidBodies: unknown[] = [
    { ...body, frameCount: 0 },
    { ...body, frameCount: 1001 },
    { ...body, frameCount: 1.5 },
    { ...body, frameCount: '3' },
    { ...body, frameIntervalMs: 0 },
    { ...body, frameIntervalMs: 60_001 },
    { ...body, frameIntervalMs: 2.5 },
    { ...body, parameters: [] },
    { ...body, assetId: 'bad id' },
    { ...body, versionId: '' },
    { ...body, extra: 'tamper' },
    { ...body, purpose: 'Text Depth' },
    { purpose: 'vision.depth', profileKey: 'depth-default', idempotencyKey: 'depth-invalid-1' },
  ]
  for (const invalid of invalidBodies) {
    const response = await postDepth(fx, fx.projectA.id, invalid)
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
    assertNoInternalLeak(response, fx.ns)
  }
  assert.equal(fx.harness.simulator.requests.length, requestsBefore)
  const operationsBefore = fx.harness.simulator.operations.length
  const mismatch = await postDepth(
    fx,
    fx.projectA.id,
    depthBody('depth-purpose-1', { purpose: 'vision.ocr' }),
  )
  assertApiError(mismatch, 400, 'MODEL_PURPOSE_MISMATCH', '模型用途不匹配')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('MP-005-D 中台成功但深度输出为视频描述、版本不符或帧数不符时返回 502', async () => {
  const base = depthResponseOf(await postDepth(fx, fx.projectA.id, depthBody('depth-override-base')), 202)
  assert.ok(base.depth)
  const operationsBefore = fx.harness.simulator.operations.length
  const malformedOutputs: unknown[] = [
    { text: '合成普通视频描述' },
    { ...base.depth, sample: { ...base.depth.sample, assetVersionId: 'pv_other' } },
    { ...base.depth, frameCount: 2, frames: base.depth.frames.slice(0, 2) },
  ]
  for (const [index, output] of malformedOutputs.entries()) {
    fx.harness.simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: `trace-depth-override-0${index + 1}`,
      replayed: false,
      invocation: { ...base.invocation, output },
    })
    const response = await postDepth(fx, fx.projectA.id, depthBody(`depth-malformed-${index + 1}`))
    assertApiError(response, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
    assert.ok(!response.text.includes('普通视频描述'))
    assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  }
  const lookedUp = invocationOf(
    await fx.harness.api(fx.sc, `/invocations/${base.invocation.invocationId}`),
    200,
  )
  assert.equal(lookedUp.status, 'succeeded')
})

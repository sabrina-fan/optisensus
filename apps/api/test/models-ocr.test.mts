import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import type { ApiResponse } from './support/identity-http-client.mts'
import type { ProjectIdentity } from './support/projects-http-flow.mts'
import { seedLAsset } from '../../../infrastructure/database/support/mp-005-assets.mts'
import { seedLProfiles } from './support/mp-005-l-fixtures.mts'
import {
  projectModelsPath,
  startModelHarness,
  type ModelHarness,
  type ModelScenario,
} from './support/mp-005-harness.mts'
import {
  assertApiError,
  assertNoInternalLeak,
  type InvocationView,
  type SubmitBody,
} from './support/mp-005-test-support.mts'
import {
  invalidInputBody,
  projectForbiddenBody,
  roleForbiddenBody,
} from './support/permissions-http-flow.mts'

type OcrLine = {
  frameTimeMs: number
  text: string
  box: number[]
  confidence: number | null
}

type OcrView = { frameTimeMs: number; lines: OcrLine[] }

type OcrResponse = {
  status: string
  replayed: boolean
  invocation: InvocationView
  ocr: OcrView | null
}

let harness: ModelHarness
let assets: ConnectedBusinessClient
let sc: ModelScenario
let otherSc: ModelScenario
let ns: string
let projectA: ProjectIdentity
let projectB: ProjectIdentity
let otherProject: ProjectIdentity

const OWNER_ASSET = 'asset_ocr_owner'
const OWNER_VERSION = 'pv_ocr_owner'
const DIGEST = 'b'.repeat(64)
const OCR_USAGE = {
  inputTokens: 30,
  outputTokens: 12,
  totalTokens: 42,
  providerFeeMicros: 55,
}

function ocrBody(key: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    purpose: 'vision.ocr',
    profileKey: 'ocr-default',
    idempotencyKey: key,
    parameters: {},
    assetId: OWNER_ASSET,
    versionId: OWNER_VERSION,
    frameTimeMs: 1200,
    minConfidence: 0.8,
    ...overrides,
  }
}

function postOcr(
  projectId: string,
  body: unknown,
  options: { scenario?: ModelScenario; cookie?: string } = {},
): Promise<ApiResponse> {
  const scenario = options.scenario ?? sc
  return harness.request(projectModelsPath(scenario, projectId, '/ocr'), {
    method: 'POST',
    body,
    cookie: options.cookie ?? scenario.group.account.cookie,
  })
}

function ocrResponseOf(response: ApiResponse, status: number): OcrResponse {
  assert.equal(response.status, status, response.text)
  const body = response.body as OcrResponse
  assert.equal(body.status, 'ok')
  return body
}

function assertLines(ocr: OcrView | null, frameTimeMs: number): void {
  assert.ok(ocr)
  assert.equal(ocr.frameTimeMs, frameTimeMs)
  assert.deepEqual(ocr.lines, [
    {
      frameTimeMs,
      text: '合成字幕',
      box: [0.1, 0.2, 0.3, 0.1],
      confidence: 0.92,
    },
    {
      frameTimeMs,
      text: '第二句',
      box: [0.2, 0.5, 0.4, 0.12],
      confidence: 0.88,
    },
  ])
}

async function assertBlockedOcr(
  key: string,
  profileKey: string,
  errorCode: string,
  overrides: Record<string, unknown> = {},
): Promise<void> {
  const operationsBefore = harness.simulator.operations.length
  const body = ocrBody(key, { profileKey, ...overrides })
  const response = ocrResponseOf(await postOcr(projectA.id, body), 202)
  assert.equal(response.replayed, false)
  assert.equal(response.ocr, null)
  assert.equal(response.invocation.status, 'failed')
  assert.equal(response.invocation.error?.code, errorCode)
  assert.equal(response.invocation.error?.retryable, false)
  assert.equal(response.invocation.output, null)
  assert.equal(response.invocation.stream, null)
  assert.deepEqual(response.invocation.usage, OCR_USAGE)
  assert.ok(response.invocation.providerRequestId)
  assert.ok(response.invocation.completedAt)
  assert.equal(response.invocation.profileKey, profileKey)
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
  const replayOperations = harness.simulator.operations.length
  const replay = ocrResponseOf(await postOcr(projectA.id, body), 200)
  assert.equal(replay.replayed, true)
  assert.equal(replay.ocr, null)
  assert.equal(replay.invocation.invocationId, response.invocation.invocationId)
  assert.equal(replay.invocation.error?.code, errorCode)
  assert.equal(harness.simulator.operations.length, replayOperations)
}

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  otherSc = await harness.newScenario('cy')
  ns = sc.group.namespace
  seedLProfiles(harness.simulator, ns)
  assets = await connectGeneratedClient('business', harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  projectA = await harness.createProject(sc, 'OCR 授权项目甲')
  projectB = await harness.createProject(sc, 'OCR 授权项目乙')
  otherProject = await harness.createProject(otherSc, 'OCR 外部项目')
  const base = { workspaceId: sc.group.workspaceId, ownerNamespace: ns, projectId: projectA.id }
  await seedLAsset(assets, {
    ...base,
    assetId: OWNER_ASSET,
    versionId: OWNER_VERSION,
    digest: DIGEST,
    contentType: 'IMAGE/JPEG; charset=binary',
  })
  for (const kind of ['ok', 'released', 'stale']) {
    await seedLAsset(assets, {
      ...base,
      assetId: `asset_ref_${kind}`,
      versionId: `pv_ref_${kind}`,
      reference: {
        projectId: projectB.id,
        state: kind === 'released' ? 'released' : 'active',
        ...(kind === 'stale' ? { platformVersionId: 'pv_ref_stale_old' } : {}),
      },
    })
  }
  await seedLAsset(assets, {
    ...base,
    assetId: 'asset_deleted',
    versionId: 'pv_deleted',
    status: 'deleted',
  })
  await seedLAsset(assets, {
    workspaceId: otherSc.group.workspaceId,
    ownerNamespace: otherSc.group.namespace,
    projectId: otherProject.id,
    assetId: 'asset_foreign',
    versionId: 'pv_foreign',
  })
})

after(async () => {
  await assets?.$disconnect().catch(() => undefined)
  await harness?.close()
})

test('MP-005-O 同一授权样片两帧经网关核验百炼 OCR 文字、位置、置信度和画面时间', async () => {
  const firstResponse = await postOcr(projectA.id, ocrBody('ocr-frame-1', { frameTimeMs: 1200 }))
  const first = ocrResponseOf(firstResponse, 202)
  assert.equal(first.replayed, false)
  assertLines(first.ocr, 1200)
  assert.equal(first.invocation.status, 'succeeded')
  assert.equal(first.invocation.provider, 'bailian')
  assert.equal(first.invocation.modelId, 'vendor-l-ocr-v1')
  assert.equal(first.invocation.profileKey, 'ocr-default')
  assert.equal(first.invocation.stream, null)
  assert.equal(first.invocation.error, null)
  assert.deepEqual(first.invocation.parameters, { language: 'zh' })
  assert.deepEqual(first.invocation.output, first.ocr)
  assert.deepEqual(first.invocation.usage, OCR_USAGE)
  assertNoInternalLeak(firstResponse, ns)
  const recordsBefore = harness.simulator.requests.length
  const secondResponse = await postOcr(projectA.id, ocrBody('ocr-frame-2', { frameTimeMs: 2400 }))
  const second = ocrResponseOf(secondResponse, 202)
  assertLines(second.ocr, 2400)
  assert.equal(second.invocation.status, 'succeeded')
  assert.equal(harness.simulator.requests.length, recordsBefore + 1)
  const firstRecord = harness.simulator.requests.at(-2)
  const secondRecord = harness.simulator.requests.at(-1)
  assert.ok(firstRecord)
  assert.ok(secondRecord)
  for (const record of [firstRecord, secondRecord]) {
    assert.equal(record.method, 'POST')
    assert.equal(record.path, '/v1/models/invocations')
    const body = record.body as SubmitBody
    assert.deepEqual((body.input as { ocr: unknown }).ocr, {
      sample: {
        assetVersionId: OWNER_VERSION,
        digest: DIGEST,
        mediaType: 'image/jpeg',
      },
      frameTimeMs: record === firstRecord ? 1200 : 2400,
      minConfidence: 0.8,
    })
  }
})

test('MP-005 OCR 幂等重放返回原结果与样片快照，换参返回冲突且不重复调用', async () => {
  const body = ocrBody('ocr-frame-1', { frameTimeMs: 1200 })
  const operationsBefore = harness.simulator.operations.length
  const replay = ocrResponseOf(await postOcr(projectA.id, body), 200)
  assert.equal(replay.replayed, true)
  assertLines(replay.ocr, 1200)
  assert.equal(replay.invocation.status, 'succeeded')
  assert.equal(harness.simulator.operations.length, operationsBefore)
  const conflict = await postOcr(
    projectA.id,
    ocrBody('ocr-frame-1', { frameTimeMs: 2400, minConfidence: 0.9 }),
  )
  assertApiError(conflict, 409, 'MODEL_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求')
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 无字帧返回空行列表，不生成虚假字幕', async () => {
  const response = await postOcr(
    projectA.id,
    ocrBody('ocr-blank-1', { profileKey: 'ocr-blank', frameTimeMs: 3600 }),
  )
  const body = ocrResponseOf(response, 202)
  assert.deepEqual(body.ocr, { frameTimeMs: 3600, lines: [] })
  assert.deepEqual(body.invocation.output, { frameTimeMs: 3600, lines: [] })
  assert.equal(body.invocation.status, 'succeeded')
  assert.equal(body.invocation.error, null)
  assert.deepEqual(body.invocation.stream, null)
  assert.ok(!response.text.includes('合成字幕'))
  assert.ok(!response.text.includes('第二句'))
})

test('MP-005 OCR 低置信度、字段缺失、越界框与画面时间不符保留阻断', async () => {
  await assertBlockedOcr('ocr-low-1', 'ocr-default', 'MODEL_OCR_QUALITY_INSUFFICIENT', {
    minConfidence: 0.95,
  })
  await assertBlockedOcr('ocr-missing-1', 'ocr-missing', 'MODEL_OCR_OUTPUT_INVALID')
  await assertBlockedOcr('ocr-badbox-1', 'ocr-badbox', 'MODEL_OCR_OUTPUT_INVALID')
  await assertBlockedOcr('ocr-mismatch-1', 'ocr-mismatch', 'MODEL_OCR_OUTPUT_INVALID')
})

test('MP-005 OCR 保留显式未知置信度，混合行不丢失，缺失或非法置信度阻断整帧', async () => {
  const base = ocrResponseOf(await postOcr(projectA.id, ocrBody('ocr-null-base')), 202)
  const row = { frameTimeMs: 1200, text: '合成字幕', box: [0.1, 0.2, 0.3, 0.1] }
  const unknown = { ...row, confidence: null }
  const known = { ...row, text: '第二句', confidence: 0.8 }
  const submit = (key: string, lines: unknown[]) => {
    harness.simulator.overrideNext(202, {
      contractVersion: SIM005_VERSION,
      traceId: 'trace-' + key,
      replayed: false,
      invocation: { ...base.invocation, output: { frameTimeMs: 1200, lines } },
    })
    return postOcr(projectA.id, ocrBody(key))
  }
  for (const [i, lines] of [[unknown], [known, unknown]].entries()) {
    const response = ocrResponseOf(await submit('ocr-null-' + i, lines), 202)
    assert.deepEqual(response.ocr, { frameTimeMs: 1200, lines })
  }
  const invalid = [
    row,
    { ...row, confidence: '0.9' },
    { ...row, confidence: -0.1 },
    { ...row, confidence: 1.1 },
    { ...unknown, box: [0.9, 0.2, 0.3, 0.1] },
  ]
  for (const [i, bad] of invalid.entries()) {
    const response = await submit('ocr-invalid-' + i, [known, bad])
    assertApiError(response, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
    assert.ok(!response.text.includes('合成字幕'))
    assert.ok(!response.text.includes('第二句'))
  }
})

test('MP-005 中台成功但 OCR 输出畸形时返回 502 且不返回字幕', async () => {
  const baseResponse = await postOcr(projectA.id, ocrBody('ocr-override-base', { frameTimeMs: 4800 }))
  const base = ocrResponseOf(baseResponse, 202)
  const operationsBefore = harness.simulator.operations.length
  harness.simulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-ocr-override-01',
    replayed: false,
    invocation: {
      ...base.invocation,
      output: { frameTimeMs: 4801, lines: [] },
    },
  })
  const malformed = await postOcr(projectA.id, ocrBody('ocr-malformed-1', { frameTimeMs: 4800 }))
  assertApiError(malformed, 502, 'PLATFORM_RESPONSE_INVALID', '中台响应异常，请稍后重试')
  assert.ok(!malformed.text.includes('lines'))
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 OCR 拒绝跨项目、已释放、失效、删除与外部样片且不触达中台', async () => {
  const requestsBefore = harness.simulator.requests.length
  const operationsBefore = harness.simulator.operations.length
  const denied: [string, string, string, string][] = [
    [projectB.id, 'ocr-deny-cross', OWNER_ASSET, OWNER_VERSION],
    [projectB.id, 'ocr-deny-released', 'asset_ref_released', 'pv_ref_released'],
    [projectB.id, 'ocr-deny-stale', 'asset_ref_stale', 'pv_ref_stale'],
    [projectA.id, 'ocr-deny-deleted', 'asset_deleted', 'pv_deleted'],
    [projectA.id, 'ocr-deny-foreign', 'asset_foreign', 'pv_foreign'],
    [projectA.id, 'ocr-deny-version', OWNER_ASSET, 'pv_wrong'],
    [projectA.id, 'ocr-deny-missing', 'asset_missing', OWNER_VERSION],
  ]
  for (const [projectId, key, assetId, versionId] of denied) {
    const response = await postOcr(projectId, ocrBody(key, { assetId, versionId }))
    assert.equal(response.status, 403, response.text)
    assert.deepEqual(response.body, {
      code: 'ASSET_FORBIDDEN',
      message: '素材不存在或无权访问',
    })
    assertNoInternalLeak(response, ns)
  }
  assert.equal(harness.simulator.requests.length, requestsBefore)
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 OCR 允许项目有效授权引用样片并向中台传递版本、摘要与画面时间', async () => {
  const operationsBefore = harness.simulator.operations.length
  const allowed = await postOcr(
    projectB.id,
    ocrBody('ocr-ref-ok-1', {
      assetId: 'asset_ref_ok',
      versionId: 'pv_ref_ok',
      frameTimeMs: 5200,
    }),
  )
  const body = ocrResponseOf(allowed, 202)
  assertLines(body.ocr, 5200)
  assert.equal(harness.simulator.operations.length, operationsBefore + 1)
  const record = harness.simulator.requests.at(-1)
  assert.ok(record)
  assert.deepEqual((record.body as SubmitBody).input.ocr, {
    sample: {
      assetVersionId: 'pv_ref_ok',
      digest: 'a'.repeat(64),
      mediaType: 'image/jpeg',
    },
    frameTimeMs: 5200,
    minConfidence: 0.8,
  })
})

test('MP-005 OCR 入口校验项目权限、角色、登录态与请求体，非法请求不触达中台', async () => {
  const viewer = await harness.addViewer(sc)
  const requestsBefore = harness.simulator.requests.length
  const body = ocrBody('ocr-auth-1')
  const viewerResponse = await postOcr(projectA.id, body, { cookie: viewer.cookie })
  assert.equal(viewerResponse.status, 403)
  assert.deepEqual(viewerResponse.body, roleForbiddenBody)
  const anonymous = await harness.request(projectModelsPath(sc, projectA.id, '/ocr'), {
    method: 'POST',
    body,
  })
  assert.equal(anonymous.status, 401)
  assert.deepEqual(Object.keys(anonymous.body as object).sort(), ['code', 'message'])
  const foreignProject = await postOcr('prj_missing_auth', body)
  assert.equal(foreignProject.status, 403)
  assert.deepEqual(foreignProject.body, projectForbiddenBody)
  const crossScenario = await postOcr(otherProject.id, body, {
    scenario: otherSc,
    cookie: sc.group.account.cookie,
  })
  assert.equal(crossScenario.status, 403)
  assert.equal(harness.simulator.requests.length, requestsBefore)
  const invalidBodies: unknown[] = [
    { ...body, minConfidence: 1.2 },
    { ...body, frameTimeMs: -1 },
    { ...body, parameters: [] },
    { ...body, assetId: 'bad id' },
    { ...body, extra: 'tamper' },
    { purpose: 'vision.ocr', profileKey: 'ocr-default', idempotencyKey: 'ocr-auth-2' },
  ]
  for (const invalid of invalidBodies) {
    const response = await postOcr(projectA.id, invalid)
    assert.equal(response.status, 400, response.text)
    assert.deepEqual(response.body, invalidInputBody)
    assertNoInternalLeak(response, ns)
  }
  assert.equal(harness.simulator.requests.length, requestsBefore)
})

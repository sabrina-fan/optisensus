import SwaggerParser from '@apidevtools/swagger-parser'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  RECEIPT_TABLE,
  checkRequiredHeaders,
  checkTwoRepoContracts,
  classifyReceipt,
  compareJobAndExecution,
  createContractValidators,
  nextReceiptAction,
  validateAgainstSchema,
} from '../frame-baseline/receipts.mts'

import type { OpenApiDocument } from '../frame-baseline/receipts.mts'
import {
  UNKNOWN_FIELD,
  auditReceiptGaps,
  buildOfflineReconciliationTemplate,
} from '../frame-baseline/gaps.mts'

const EXPECTED_V010_SHA256 = '1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512'
const localPath = 'contracts/mp-003/openapi.json'
const doc = (await SwaggerParser.validate(localPath, {
  resolve: { external: false },
})) as unknown as OpenApiDocument
const ajv = new Ajv2020({ formats: fullFormats, allErrors: true })
const validators = createContractValidators(ajv, doc)
const submitExample = docExample('FrameRequest', 'timestamp')
const context = (submitExample as { context: object }).context

function docExample(schema: string, name: string): Record<string, unknown> {
  const paths = doc.paths as unknown as {
    '/v1/media/frame-jobs': {
      post: {
        requestBody: {
          content: { 'application/json': { examples: Record<string, { value: Record<string, unknown> }> } }
        }
      }
    }
  }
  void schema
  return structuredClone(
    paths['/v1/media/frame-jobs'].post.requestBody.content['application/json'].examples[name]!.value,
  )
}

test('两仓 0.1.0 OpenAPI、请求版本常量与固定摘要一致', () => {
  const report = checkTwoRepoContracts({
    localBytes: readFileSync(localPath),
    providerBytes: readFileSync(localPath),
    pin: JSON.parse(readFileSync('contracts/mp-003/pin.json', 'utf8')),
    localDoc: doc,
    providerDoc: doc,
  })
  expect(report.version).toBe('0.1.0')
  expect(report.sha256).toBe(EXPECTED_V010_SHA256)
  expect(report.requestVersions).toEqual({ FrameRequest: '0.1.0', Lookup: '0.1.0' })
  expect(report.differences).toEqual([])

  const tampered = checkTwoRepoContracts({
    localBytes: readFileSync(localPath),
    providerBytes: Buffer.concat([readFileSync(localPath), Buffer.from(' ')]),
    pin: JSON.parse(readFileSync('contracts/mp-003/pin.json', 'utf8')),
    localDoc: doc,
    providerDoc: { ...doc, info: { version: '0.1.1' } },
  })
  expect(tampered.differences.map((d) => d.field)).toEqual(expect.arrayContaining(['bytes', 'info.version']))
})

test('提交 750 ms 返回 202，按原键查或按 ID 查返回 200，业务 jobId 与 executionId 分列', () => {
  expect(validateAgainstSchema(validators.FrameRequest!, submitExample)).toEqual({ ok: true, errors: [] })
  const submit = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 202, {
    executionId: 'exec-001',
  })
  expect(submit).toMatchObject({
    kind: 'accepted',
    httpStatus: 202,
    executionId: 'exec-001',
    terminal: false,
    stage: 'accepted',
  })
  expect(nextReceiptAction(submit)).toMatchObject({ action: 'lookup-by-id', autoRetryWithNewKey: false })

  const byKey = classifyReceipt(validators, '/v1/executions/lookup', 'post', 200, {
    executionId: 'exec-001',
    status: 'queued',
    progress: 0,
  })
  const byId = classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, {
    executionId: 'exec-001',
    status: 'running',
    progress: 40,
  })
  expect(byKey.kind).toBe('execution')
  expect(byId.kind).toBe('execution')
  expect(byId).toMatchObject({ status: 'running', progress: 40, terminal: false })

  // 业务 MediaPort 的 jobId 与中台 executionId 分列，重复受理沿用同一 executionId
  const pair = compareJobAndExecution({
    businessJobId: 'job-cy-001',
    firstAccept: { executionId: 'exec-001' },
    repeatedAccept: { executionId: 'exec-001' },
    lookedUp: { executionId: 'exec-001', status: 'succeeded', progress: 100 },
  })
  expect(pair).toEqual({
    businessJobId: 'job-cy-001',
    executionId: 'exec-001',
    distinctColumns: true,
    duplicateReusedExecution: true,
    consistent: true,
    issues: [],
  })
  const conflict = compareJobAndExecution({
    businessJobId: 'job-cy-001',
    firstAccept: { executionId: 'exec-001' },
    repeatedAccept: { executionId: 'exec-002' },
    lookedUp: { executionId: 'exec-002', status: 'queued', progress: 0 },
  })
  expect(conflict.duplicateReusedExecution).toBe(false)
  expect(conflict.consistent).toBe(false)
})

test('五种状态与进度、产物、错误绑定，取消 202 仍需查终态', () => {
  const examples = (
    doc.paths['/v1/executions/{id}'] as unknown as {
      get: {
        responses: {
          '200': { content: { 'application/json': { examples: Record<string, { value: object }> } } }
        }
      }
    }
  ).get.responses['200'].content['application/json'].examples
  const statuses = ['queued', 'running', 'succeeded', 'failed', 'cancelled'].map((s) =>
    classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, examples[s]!.value),
  )
  expect(statuses.map((r) => [r.status, r.terminal])).toEqual([
    ['queued', false],
    ['running', false],
    ['succeeded', true],
    ['failed', true],
    ['cancelled', true],
  ])
  expect(statuses[2]).toMatchObject({
    status: 'succeeded',
    progress: 100,
    hasOutput: true,
    hasError: false,
  })
  expect(statuses[3]).toMatchObject({ status: 'failed', hasOutput: false, hasError: true })

  // running progress=100 不能视为成功
  const fakeDone = classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, {
    executionId: 'run-001',
    status: 'running',
    progress: 100,
  })
  expect(fakeDone).toMatchObject({ status: 'running', progress: 100, terminal: false })

  const cancelAccepted = classifyReceipt(validators, '/v1/executions/{id}/cancel', 'post', 202, {
    executionId: 'run-001',
  })
  expect(cancelAccepted).toMatchObject({
    kind: 'accepted',
    stage: 'cancel-accepted',
    terminal: false,
  })
  expect(nextReceiptAction(cancelAccepted).action).toBe('lookup-by-id')

  // 取消请求后先成功完成：200 succeeded 是终态，不能当作已取消
  const finishedFirst = classifyReceipt(
    validators,
    '/v1/executions/{id}',
    'get',
    200,
    examples.succeeded!.value,
  )
  expect(nextReceiptAction(finishedFirst).action).toBe('stop')
})

test('请求拒绝缺时间、负数、小数、字符串与非 HTTPS 授权', () => {
  for (const bad of [undefined, -1, 1.5, '750']) {
    expect(validateAgainstSchema(validators.FrameRequest!, { ...submitExample, timeMs: bad }).ok).toBe(false)
  }
  const transfer = (submitExample as { transfer: { readGrants: object[]; writeGrant: object } }).transfer
  for (const url of ['http://cos.example.invalid/a.mp4', 'file:///tmp/a.mp4', '/tmp/a.mp4']) {
    expect(
      validateAgainstSchema(validators.FrameRequest!, {
        ...submitExample,
        transfer: { ...transfer, readGrants: [{ ...transfer.readGrants[0], url }] },
      }).ok,
    ).toBe(false)
    expect(
      validateAgainstSchema(validators.FrameRequest!, {
        ...submitExample,
        transfer: { ...transfer, writeGrant: { ...transfer.writeGrant, url } },
      }).ok,
    ).toBe(false)
  }
})

test('拒绝取消带产物、非 202/200 错误码与缺归属头', () => {
  const badExecution = classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, {
    executionId: 'run-001',
    status: 'cancelled',
    progress: 40,
    output: { byteSize: 1024, sha256: 'b'.repeat(64), contentType: 'image/png' },
  })
  expect(badExecution.kind).toBe('invalid')
  expect(badExecution.terminal).toBe(false)
  const cancelWithOutput = classifyReceipt(validators, '/v1/executions/{id}/cancel', 'post', 202, {
    executionId: 'run-001',
    output: { byteSize: 1, sha256: 'b'.repeat(64), contentType: 'image/png' },
  })
  expect(cancelWithOutput.kind).toBe('invalid')

  const e503 = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 503, {
    code: 'UNAVAILABLE',
    traceId: 'trace-1',
    retryable: true,
  })
  expect(e503).toMatchObject({ kind: 'problem', code: 'UNAVAILABLE', retryable: true })
  expect(nextReceiptAction(e503)).toMatchObject({ action: 'lookup-by-key', autoRetryWithNewKey: false })
  const e404 = classifyReceipt(validators, '/v1/executions/lookup', 'post', 404, {
    code: 'NOT_FOUND',
    traceId: 'trace-1',
    retryable: false,
  })
  expect(nextReceiptAction(e404).autoRetryWithNewKey).toBe(false)
  expect(nextReceiptAction(e404).requiresAuthoritativeNotAccepted).toBe(true)

  expect(context).toHaveProperty('traceId')
  const okHeaders = {
    'X-TENANT-ID': 'tenant-1',
    'X-NAMESPACE': 'wb:cy',
    'X-ACTOR-ID': 'user-1',
    'X-TRACE-ID': 'trace-1',
  }
  expect(checkRequiredHeaders(doc, '/v1/executions/{id}', 'get', okHeaders).ok).toBe(true)
  const missingOne = { ...okHeaders }
  delete (missingOne as Record<string, string | undefined>)['X-ACTOR-ID']
  expect(checkRequiredHeaders(doc, '/v1/executions/{id}', 'get', missingOne)).toMatchObject({
    ok: false,
    missing: ['X-ACTOR-ID'],
  })
})

test('缺口清单覆盖整数 timeMs、lookup 缺操作、成功字段不足、探测/续签/用量与封闭对象', () => {
  const gaps = auditReceiptGaps(doc)
  const byId = new Map(gaps.map((g) => [g.id, g]))
  for (const id of [
    'integer-timeMs-precision',
    'lookup-missing-operation',
    'success-lacks-frame-and-version',
    'probe-renew-usage-operations',
    'closed-objects-require-versioned-extension',
    'business-jobId-not-in-contract',
    'idempotency-scope-and-grant-expired',
  ]) {
    expect(byId.get(id)?.present, id).toBe(true)
  }
  expect(byId.get('integer-timeMs-precision')!.detail).toContain('125/3')
  // 0.2.0 草案关闭部分缺口（精确点、lookup 操作、Output 实际 PTS/版本、usageId），用于对照而非替代 0.1.0
  const v2 = JSON.parse(readFileSync('contracts/mp-003-v2/openapi.json', 'utf8'))
  const v2Gaps = new Map(auditReceiptGaps(v2).map((g) => [g.id, g]))
  expect(v2Gaps.get('integer-timeMs-precision')!.present).toBe(false)
  expect(v2Gaps.get('lookup-missing-operation')!.present).toBe(false)
  expect(v2Gaps.get('success-lacks-frame-and-version')!.present).toBe(false)
  expect(v2Gaps.get('probe-renew-usage-operations')!.present).toBe(true)
  expect(v2Gaps.get('business-jobId-not-in-contract')!.present).toBe(true)
  // 0.2.0 的 DisplayPoint 是 allOf 组合对象（未直接写 additionalProperties），但核心请求/回执仍封闭，扩展限制仍在
  expect(v2Gaps.get('closed-objects-require-versioned-extension')!.present).toBe(true)
  const openCore = structuredClone(v2)
  openCore.components.schemas.FrameRequest.additionalProperties = true
  openCore.components.schemas.Lookup.additionalProperties = true
  openCore.components.schemas.Execution.additionalProperties = true
  openCore.components.schemas.Output.additionalProperties = true
  const openGaps = new Map(auditReceiptGaps(openCore).map((g) => [g.id, g]))
  expect(openGaps.get('closed-objects-require-versioned-extension')!.present).toBe(false)
})

test('离线对照模板缺项一律标未知，真实逐单由 11 补齐，交付表可复用', () => {
  const row = buildOfflineReconciliationTemplate({
    businessJobId: 'job-cy-001',
    contractVersion: '0.1.0',
    assetVersionId: 'asset-v1',
  })
  expect(row.version).toBe('0.1.0')
  expect(row.assetVersionId).toBe('asset-v1')
  expect(row.businessJobId).toBe('job-cy-001')
  expect(row.executionId).toBe(UNKNOWN_FIELD)
  expect(row.actualPtsAndTimeBase).toBe(UNKNOWN_FIELD)
  expect(row.imageEvidenceLocation).toBe(UNKNOWN_FIELD)
  expect(row.usageEvidenceLocation).toBe(UNKNOWN_FIELD)
  expect(row.realPerOrderStatus).toContain('11')
  expect(row.forensicLocations.version).toContain('Execution')
  expect(row.forensicLocations.image).toContain('sha256')
  expect(RECEIPT_TABLE.length).toBeGreaterThanOrEqual(10)
})

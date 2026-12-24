import SwaggerParser from '@apidevtools/swagger-parser'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  UNKNOWN_FIELD,
  auditReceiptGaps,
  buildOfflineReconciliationTemplate,
} from '../frame-baseline/gaps.mts'
import {
  RECEIPT_TABLE,
  createContractValidators,
  validateAgainstSchema,
} from '../frame-baseline/receipts.mts'
import { ajv, doc } from './frame-receipts-fixture.mts'

import type { OpenApiDocument } from '../frame-baseline/receipts.mts'

test('缺口审计按精确路径段与 schema 属性判定，不硬编码版本结论', () => {
  const fakePaths = structuredClone(doc)
  fakePaths.paths['/v2/probes'] = { post: {} }
  fakePaths.paths['/v2/renewals'] = { post: {} }
  fakePaths.paths['/v2/usages'] = { get: {} }
  const fakeOps = new Map(auditReceiptGaps(fakePaths).map((g) => [g.id, g]))
  expect(fakeOps.get('probe-renew-usage-operations')!.present).toBe(true)
  const exactPaths = structuredClone(fakePaths)
  exactPaths.paths['/v2/probe'] = { post: {} }
  exactPaths.paths['/v2/renew'] = { post: {} }
  exactPaths.paths['/v2/usage'] = { get: {} }
  const exactOps = new Map(auditReceiptGaps(exactPaths).map((g) => [g.id, g]))
  expect(exactOps.get('probe-renew-usage-operations')!.present).toBe(false)

  const v2Doc = JSON.parse(readFileSync('contracts/mp-003-v2/openapi.json', 'utf8'))
  const v2Gap = auditReceiptGaps(v2Doc).find((g) => g.id === 'idempotency-scope-and-grant-expired')!
  expect(v2Gap.present).toBe(true)
  expect(v2Gap.detail).toContain('GRANT_EXPIRED')
  expect(v2Gap.detail).not.toContain('操作字段缺失')
  const resolved = structuredClone(v2Doc)
  resolved.paths['/v2/executions/{id}/renew'] = { post: {} }
  resolved.components.responses.Status200.content['application/json'].examples.failed.value.error.retryable =
    true
  const resolvedGap = auditReceiptGaps(resolved).find((g) => g.id === 'idempotency-scope-and-grant-expired')!
  expect(resolvedGap.present).toBe(false)
})

type ExampleMap = Record<string, { value: object }>
type V2Operation = {
  requestBody?: { content: { 'application/json': { examples: ExampleMap } } }
  responses?: Record<string, { content?: { 'application/json': { examples?: ExampleMap } } }>
}
type V2Paths = Record<string, Record<string, V2Operation>>

function v2PathsOf(v2: OpenApiDocument): V2Paths {
  return v2.paths as unknown as V2Paths
}

function requestExamples(paths: V2Paths, path: string): ExampleMap | undefined {
  return paths[path]?.post?.requestBody?.content['application/json'].examples
}

function responseExamples(paths: V2Paths, path: string, method: string, status: string) {
  return paths[path]?.[method]?.responses?.[status]?.content?.['application/json']?.examples
}

function expectRequestExamplesValid(
  v2Validators: ReturnType<typeof createContractValidators>,
  paths: V2Paths,
): void {
  for (const [name, path] of [
    ['ProbeRequest', '/v2/media/probe'],
    ['RenewRequest', '/v2/executions/{id}/renew'],
  ] as const) {
    const example = Object.values(requestExamples(paths, path) ?? {})[0]!.value
    expect(validateAgainstSchema(v2Validators[name]!, example).ok).toBe(true)
  }
}

function expectResponseExamplesValid(
  v2Validators: ReturnType<typeof createContractValidators>,
  paths: V2Paths,
): void {
  const usage = responseExamples(paths, '/v2/usage/{usageId}', 'get', '200')!
  for (const entry of Object.values(usage)) {
    expect(validateAgainstSchema(v2Validators.Usage!, entry.value).ok).toBe(true)
  }
  const exec = responseExamples(paths, '/v2/executions/{id}', 'get', '200')!
  for (const status of ['queued', 'running', 'succeeded', 'failed', 'cancelled']) {
    expect(validateAgainstSchema(v2Validators.Execution!, exec[status]!.value).ok).toBe(true)
  }
  const cancel = responseExamples(paths, '/v2/executions/{id}/cancel', 'post', '202')!
  expect(validateAgainstSchema(v2Validators.Accepted!, cancel.accepted!.value).ok).toBe(true)
}

test('0.2.0 草案 OpenAPI 结构与请求响应样例通过校验', async () => {
  const v2 = (await SwaggerParser.validate('contracts/mp-003-v2/openapi.json', {
    resolve: { external: false },
  })) as unknown as OpenApiDocument
  expect(v2.info.version).toBe('0.2.0')
  const v2Validators = createContractValidators(ajv, v2)
  const paths = v2PathsOf(v2)
  const submit = requestExamples(paths, '/v2/media/frame-jobs')!
  const lookup = requestExamples(paths, '/v2/executions/lookup')!
  expect(validateAgainstSchema(v2Validators.FrameRequest!, submit.timestamp!.value).ok).toBe(true)
  expect(validateAgainstSchema(v2Validators.FrameRequest!, submit.tailPngJm!.value).ok).toBe(true)
  expect(validateAgainstSchema(v2Validators.FrameRequest!, submit.headPngIc!.value).ok).toBe(true)
  expect(validateAgainstSchema(v2Validators.Lookup!, lookup.lookup!.value).ok).toBe(true)
  expectRequestExamplesValid(v2Validators, paths)
  expectResponseExamplesValid(v2Validators, paths)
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
  expect(v2Gaps.get('probe-renew-usage-operations')!.present).toBe(false)
  expect(v2Gaps.get('business-jobId-not-in-contract')!.present).toBe(true)
  // 0.2.0 参数化后核心请求/回执仍封闭，扩展限制仍在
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

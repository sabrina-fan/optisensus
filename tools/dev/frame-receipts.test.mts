import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  checkRequiredHeaders,
  checkTwoRepoContracts,
  classifyReceipt,
  compareJobAndExecution,
  createContractValidators,
  nextReceiptAction,
  validateAgainstSchema,
} from '../frame-baseline/receipts.mts'
import {
  EXPECTED_V010_SHA256,
  ajv,
  context,
  doc,
  docExample,
  localPath,
  submitExample,
  validators,
} from './frame-receipts-fixture.mts'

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

test('拒绝数组体、非法错误状态码与 Problem.code 与 HTTP 状态不匹配的回执', () => {
  expect(classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 202, []).kind).toBe('invalid')
  const successStatusWithProblem = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 200, {
    code: 'UNAVAILABLE',
    traceId: 'trace-1',
    retryable: true,
  })
  expect(successStatusWithProblem.kind).toBe('invalid')
  const get409 = classifyReceipt(validators, '/v1/executions/{id}', 'get', 409, {
    code: 'IDEMPOTENCY_CONFLICT',
    traceId: 'trace-1',
    retryable: false,
  })
  expect(get409.kind).toBe('invalid')
  const lookup409 = classifyReceipt(validators, '/v1/executions/lookup', 'post', 409, {
    code: 'IDEMPOTENCY_CONFLICT',
    traceId: 'trace-1',
    retryable: false,
  })
  expect(lookup409.kind).toBe('invalid')
  const codeMismatch = classifyReceipt(validators, '/v1/executions/{id}', 'get', 403, {
    code: 'UNAUTHENTICATED',
    traceId: 'trace-1',
    retryable: false,
  })
  expect(codeMismatch.kind).toBe('invalid')
})

test('400/401/403 即使带 retryable=true 也转人工核对，仅 503 查原键', () => {
  for (const [status, code] of [
    [400, 'INVALID_REQUEST'],
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
  ] as const) {
    const r = classifyReceipt(validators, '/v1/executions/{id}', 'get', status, {
      code,
      traceId: 'trace-1',
      retryable: true,
    })
    expect(r).toMatchObject({ kind: 'problem', code, retryable: true })
    expect(nextReceiptAction(r)).toMatchObject({
      action: 'manual-review',
      autoRetryWithNewKey: false,
    })
  }
  const e503 = classifyReceipt(validators, '/v1/executions/{id}', 'get', 503, {
    code: 'UNAVAILABLE',
    traceId: 'trace-1',
    retryable: true,
  })
  expect(nextReceiptAction(e503).action).toBe('lookup-by-key')
})

test('拒绝 tail 带 timeMs、空 readGrants 与终态缺产物、错进度或错误', () => {
  const tail = docExample('FrameRequest', 'tail')
  expect(validateAgainstSchema(validators.FrameRequest!, { ...tail, timeMs: 0 }).ok).toBe(false)
  const transfer = (submitExample as { transfer: { readGrants: object[] } }).transfer
  expect(
    validateAgainstSchema(validators.FrameRequest!, {
      ...submitExample,
      transfer: { ...transfer, readGrants: [] },
    }).ok,
  ).toBe(false)
  const missingContext = structuredClone(submitExample) as { context: Record<string, unknown> }
  delete missingContext.context.actorId
  expect(validateAgainstSchema(validators.FrameRequest!, missingContext).ok).toBe(false)

  const output = { byteSize: 1, sha256: 'b'.repeat(64), contentType: 'image/png' }
  for (const body of [
    { executionId: 'run-001', status: 'succeeded', progress: 100 },
    { executionId: 'run-001', status: 'succeeded', progress: 99, output },
    { executionId: 'run-001', status: 'failed', progress: 40 },
  ]) {
    expect(classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, body).kind).toBe('invalid')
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

test('Schema 引用改写只作用于 $ref，保留描述、常量与示例原值', () => {
  const refDoc = structuredClone(doc)
  refDoc.components.schemas.RefText = {
    type: 'object',
    additionalProperties: false,
    required: ['label'],
    properties: {
      label: { type: 'string', const: '#/components/schemas/Output' },
    },
  }
  const refValidators = createContractValidators(ajv, refDoc)
  expect(validateAgainstSchema(refValidators.RefText!, { label: '#/components/schemas/Output' })).toEqual({
    ok: true,
    errors: [],
  })
  expect(validateAgainstSchema(validators.FrameRequest!, submitExample).ok).toBe(true)
})

test('回执分类透传 Ajv 错误明细并提取 failed 的 error.retryable', () => {
  const badAccepted = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 202, {})
  expect(badAccepted.kind).toBe('invalid')
  expect(badAccepted.errors.some((e) => e.includes('executionId'))).toBe(true)
  const badProblem = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 400, {
    code: 'INVALID_REQUEST',
    traceId: 'trace-1',
    retryable: 'yes',
  })
  expect(badProblem.kind).toBe('invalid')
  expect(badProblem.errors.some((e) => e.includes('retryable'))).toBe(true)
  const failed = classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, {
    executionId: 'run-001',
    status: 'failed',
    progress: 40,
    error: { code: 'GRANT_EXPIRED', traceId: 'trace-1', retryable: true },
  })
  expect(failed).toMatchObject({ kind: 'execution', status: 'failed', hasError: true, retryable: true })
  const failedExample = (
    doc.paths['/v1/executions/{id}'] as unknown as {
      get: {
        responses: {
          '200': { content: { 'application/json': { examples: Record<string, { value: object }> } } }
        }
      }
    }
  ).get.responses['200'].content['application/json'].examples.failed!.value
  expect(classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, failedExample).retryable).toBe(false)
})

test('业务 jobId 与 executionId 相同或为空时拒绝分列结论', () => {
  const same = compareJobAndExecution({
    businessJobId: 'same-1',
    firstAccept: { executionId: 'same-1' },
    repeatedAccept: { executionId: 'same-1' },
    lookedUp: { executionId: 'same-1', status: 'queued', progress: 0 },
  })
  expect(same.distinctColumns).toBe(false)
  expect(same.consistent).toBe(false)
  expect(same.issues.length).toBeGreaterThan(0)
  const empty = compareJobAndExecution({
    businessJobId: 'job-1',
    firstAccept: { executionId: '' },
    repeatedAccept: { executionId: '' },
    lookedUp: { executionId: '', status: 'queued', progress: 0 },
  })
  expect(empty.distinctColumns).toBe(false)
  expect(empty.consistent).toBe(false)
  expect(empty.issues.length).toBeGreaterThan(0)
})

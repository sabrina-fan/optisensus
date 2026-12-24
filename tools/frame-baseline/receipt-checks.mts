import { Ajv2020 } from 'ajv/dist/2020.js'
import { fullFormats } from 'ajv-formats/dist/formats.js'
import { auditReceiptGaps, buildOfflineReconciliationTemplate } from './gaps.mts'
import {
  ERROR_TABLE,
  RECEIPT_TABLE,
  REQUEST_TABLE,
  checkRequiredHeaders,
  checkTwoRepoContracts,
  classifyReceipt,
  compareJobAndExecution,
  createContractValidators,
  nextReceiptAction,
  validateAgainstSchema,
  type ClassifiedReceipt,
  type CompiledSchema,
  type OpenApiDocument,
} from './receipts.mts'

const EXPECTED_V010_SHA256 = '1d9466932d9f5bd00bc6104e1d1150226799fdeaf2e0f1af96f4c3441598a512'
export const RECEIPT_TABLES = { request: REQUEST_TABLE, receipt: RECEIPT_TABLE, error: ERROR_TABLE }

interface CheckCase {
  name: string
  pass: boolean
  detail: unknown
}
interface ExampleCarrier {
  value: Record<string, unknown>
}
type Validators = Record<string, CompiledSchema>

function caseOf(name: string, pass: boolean, detail: unknown): CheckCase {
  return { name, pass, detail }
}

function deref(node: unknown, root: OpenApiDocument): unknown {
  if (!node || typeof node !== 'object' || !('$ref' in node)) return node
  const ref = (node as { $ref: string }).$ref.replace(/^#\//, '').split('/')
  let cur: unknown = root
  for (const seg of ref) cur = (cur as Record<string, unknown>)[seg]
  return cur
}

function examplesOf(body: unknown, doc: OpenApiDocument): Record<string, ExampleCarrier> {
  const resolved = deref(body, doc) as
    | { content?: { 'application/json'?: { examples?: Record<string, ExampleCarrier> } } }
    | undefined
  const examples = resolved?.content?.['application/json']?.examples
  if (!examples) throw new Error('OpenAPI 缺少 application/json examples')
  return examples
}

function utf8(b: Uint8Array): string {
  return Buffer.from(b).toString('utf8')
}

function requestAndHeaderCases(
  doc: OpenApiDocument,
  frameValidator: CompiledSchema,
  submit: Record<string, unknown> & {
    transfer: { readGrants: Record<string, unknown>[]; writeGrant: Record<string, unknown> }
  },
): CheckCase[] {
  const badTimes = [undefined, -1, 1.5, '750'].map((timeMs) => ({ ...submit, timeMs }))
  const nonHttpsUrls = ['http://cos.example.invalid/a.mp4', 'file:///tmp/a.mp4', '/tmp/a.mp4']
  const badGrants = nonHttpsUrls.flatMap((url) => [
    { ...submit, transfer: { ...submit.transfer, readGrants: [{ ...submit.transfer.readGrants[0], url }] } },
    { ...submit, transfer: { ...submit.transfer, writeGrant: { ...submit.transfer.writeGrant, url } } },
  ])
  const okHeaders = {
    'X-TENANT-ID': 'tenant-1',
    'X-NAMESPACE': 'wb:cy',
    'X-ACTOR-ID': 'user-1',
    'X-TRACE-ID': 'trace-1',
  }
  const missingOne = { ...okHeaders }
  delete (missingOne as Record<string, string | undefined>)['X-NAMESPACE']
  const headerCheck = checkRequiredHeaders(doc, '/v1/executions/{id}', 'get', missingOne)
  return [
    caseOf('提交 750 ms 样例通过', validateAgainstSchema(frameValidator, submit).ok, true),
    caseOf(
      '拒绝缺时间、负数、小数、字符串 timeMs',
      badTimes.every((r) => !validateAgainstSchema(frameValidator, r).ok),
      badTimes.map((r) => r.timeMs),
    ),
    caseOf(
      '拒绝非 HTTPS/file/本地路径授权',
      badGrants.every((r) => !validateAgainstSchema(frameValidator, r).ok),
      nonHttpsUrls,
    ),
    caseOf(
      'GET 与 cancel 四个 X-* 头齐全通过',
      checkRequiredHeaders(doc, '/v1/executions/{id}', 'get', okHeaders).ok &&
        checkRequiredHeaders(doc, '/v1/executions/{id}/cancel', 'post', okHeaders).ok,
      okHeaders,
    ),
    caseOf('缺 X-NAMESPACE 头被拒', !headerCheck.ok, headerCheck),
  ]
}

function lookupCases(validators: Validators, lk: Record<string, unknown>): CheckCase[] {
  const withOp = { ...lk, operation: 'media.frame' }
  const rejected = validateAgainstSchema(validators.Lookup!, withOp)
  return [
    caseOf('0.1.0 Lookup 合法样例通过', validateAgainstSchema(validators.Lookup!, lk).ok, lk),
    caseOf('0.1.0 Lookup 传 operation 被拒（封闭对象）', !rejected.ok, rejected.errors),
  ]
}

function statusComboCases(validators: Validators, getExamples: Record<string, ExampleCarrier>): CheckCase[] {
  return ['queued', 'running', 'succeeded', 'failed', 'cancelled'].map((s) => {
    const r = classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, getExamples[s]!.value)
    const terminal = s === 'succeeded' || s === 'failed' || s === 'cancelled'
    return caseOf(`状态 ${s} 分类与终态组合正确`, terminalShapeOk(r, s, terminal), r)
  })
}

function terminalShapeOk(r: ClassifiedReceipt, s: string, terminal: boolean): boolean {
  if (r.kind !== 'execution' || r.status !== s || r.terminal !== terminal) return false
  return s !== 'succeeded' || (r.progress === 100 && r.hasOutput && !r.hasError)
}

function acceptedAndCancelCases(validators: Validators): CheckCase[] {
  const submit202 = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 202, {
    executionId: 'run-001',
  })
  const cancel202 = classifyReceipt(validators, '/v1/executions/{id}/cancel', 'post', 202, {
    executionId: 'run-001',
  })
  const output = { byteSize: 1, sha256: 'b'.repeat(64), contentType: 'image/png' }
  const badCancel = classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, {
    executionId: 'run-001',
    status: 'cancelled',
    progress: 40,
    output,
  })
  const badCancel202 = classifyReceipt(validators, '/v1/executions/{id}/cancel', 'post', 202, {
    executionId: 'run-001',
    output,
  })
  const running100 = classifyReceipt(validators, '/v1/executions/{id}', 'get', 200, {
    executionId: 'run-001',
    status: 'running',
    progress: 100,
  })
  return [
    caseOf(
      '提交 202 受理非终态、按 ID 查单',
      submit202.stage === 'accepted' &&
        !submit202.terminal &&
        nextReceiptAction(submit202).action === 'lookup-by-id',
      nextReceiptAction(submit202),
    ),
    caseOf(
      '取消 202 仍需查终态',
      cancel202.stage === 'cancel-accepted' &&
        !cancel202.terminal &&
        nextReceiptAction(cancel202).action === 'lookup-by-id',
      nextReceiptAction(cancel202),
    ),
    caseOf(
      '拒绝取消带产物及取消受理回执带产物',
      badCancel.kind === 'invalid' && badCancel202.kind === 'invalid',
      null,
    ),
    caseOf(
      'progress=100 但 running 不是成功终态',
      !running100.terminal && running100.status === 'running',
      running100,
    ),
  ]
}

function errorCodeCases(validators: Validators): CheckCase[] {
  const p503 = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 503, {
    code: 'UNAVAILABLE',
    traceId: 'trace-1',
    retryable: true,
  })
  const p404 = classifyReceipt(validators, '/v1/executions/lookup', 'post', 404, {
    code: 'NOT_FOUND',
    traceId: 'trace-1',
    retryable: false,
  })
  const p409 = classifyReceipt(validators, '/v1/media/frame-jobs', 'post', 409, {
    code: 'IDEMPOTENCY_CONFLICT',
    traceId: 'trace-1',
    retryable: false,
  })
  const a503 = nextReceiptAction(p503)
  const a404 = nextReceiptAction(p404)
  const a409 = nextReceiptAction(p409)
  const ok =
    a503.action === 'lookup-by-key' &&
    a404.requiresAuthoritativeNotAccepted &&
    a409.action === 'manual-review' &&
    !a404.autoRetryWithNewKey
  return [caseOf('503 retryable=true 先查原键；404/409 不换键重投', ok, { a503, a404, a409 })]
}

interface ContractFiles {
  localV1: Uint8Array
  providerV1: Uint8Array
  localV2: Uint8Array
  providerV2: Uint8Array
  pinV1: { version: string; sha256: string }
  pinV2: { version: string; sha256: string }
}

function compareContracts(files: ContractFiles) {
  const doc010 = JSON.parse(utf8(files.localV1)) as OpenApiDocument
  const doc020 = JSON.parse(utf8(files.localV2)) as OpenApiDocument
  const contract010 = checkTwoRepoContracts({
    localBytes: files.localV1,
    providerBytes: files.providerV1,
    pin: files.pinV1,
    localDoc: doc010,
    providerDoc: JSON.parse(utf8(files.providerV1)) as OpenApiDocument,
  })
  const contract020 = checkTwoRepoContracts({
    localBytes: files.localV2,
    providerBytes: files.providerV2,
    pin: files.pinV2,
    localDoc: doc020,
    providerDoc: JSON.parse(utf8(files.providerV2)) as OpenApiDocument,
  })
  return { doc010, doc020, contract010, contract020 }
}

function receiptBehaviorCases(doc010: OpenApiDocument, validators: Validators): CheckCase[] {
  const submitExamples = examplesOf(doc010.paths['/v1/media/frame-jobs']?.post?.requestBody, doc010)
  const getExamples = examplesOf(doc010.paths['/v1/executions/{id}']?.get?.responses?.['200'], doc010)
  const lookupExample = examplesOf(doc010.paths['/v1/executions/lookup']?.post?.requestBody, doc010)
  const submit = submitExamples.timestamp!.value as Record<string, unknown> & {
    transfer: { readGrants: Record<string, unknown>[]; writeGrant: Record<string, unknown> }
  }
  const pair = compareJobAndExecution({
    businessJobId: 'job-cy-001',
    firstAccept: { executionId: 'run-001' },
    repeatedAccept: { executionId: 'run-001' },
    lookedUp: getExamples.succeeded!.value as { executionId: string; status: string; progress: number },
  })
  return [
    ...requestAndHeaderCases(doc010, validators.FrameRequest!, submit),
    ...statusComboCases(validators, getExamples),
    ...acceptedAndCancelCases(validators),
    ...errorCodeCases(validators),
    ...lookupCases(validators, lookupExample.lookup!.value),
    caseOf('业务 jobId 与中台 executionId 分列且重复受理沿用', pair.consistent, pair),
  ]
}

export function runReceiptChecks(files: ContractFiles) {
  const { doc010, doc020, contract010, contract020 } = compareContracts(files)
  const ajv = new Ajv2020({ formats: fullFormats, allErrors: true })
  const validators = createContractValidators(ajv, doc010)
  return {
    contract010,
    contract020,
    expectedV010Sha256: EXPECTED_V010_SHA256,
    matchesExpectedV010Sha256: contract010.sha256 === EXPECTED_V010_SHA256,
    tables: RECEIPT_TABLES,
    gaps010: auditReceiptGaps(doc010),
    gaps020: auditReceiptGaps(doc020),
    cases: receiptBehaviorCases(doc010, validators),
    offlineTemplate: buildOfflineReconciliationTemplate({
      businessJobId: 'job-cy-001',
      contractVersion: '0.1.0',
      assetVersionId: 'asset-cy-001',
    }),
  }
}

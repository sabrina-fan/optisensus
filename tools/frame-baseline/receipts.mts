import { createHash } from 'node:crypto'
export { ERROR_TABLE, RECEIPT_TABLE, REQUEST_TABLE } from './tables.mts'

type JsonObject = Record<string, unknown>
interface SchemaError {
  instancePath: string
  message?: string | undefined
}
export type CompiledSchema = ((data: unknown) => boolean) & { errors?: SchemaError[] | null }
export interface AjvCompiler {
  compile(schema: JsonObject): CompiledSchema
}
interface ResponseContent {
  schema?: JsonObject
  examples?: Record<string, { value?: JsonObject }>
}
interface ResponseSpec {
  $ref?: string
  content?: Record<string, ResponseContent>
}
interface OperationSpec {
  parameters?: { name: string; in: string; required?: boolean }[]
  requestBody?: {
    content: Record<string, { schema: JsonObject; examples?: Record<string, { value: JsonObject }> }>
  }
  responses?: Record<string, ResponseSpec>
}
export interface OpenApiDocument {
  info: { version: string }
  paths: Record<string, Record<string, OperationSpec>>
  components: {
    schemas: Record<string, JsonObject>
    responses?: Record<string, ResponseSpec>
  }
}

type ReceiptKind = 'accepted' | 'execution' | 'problem' | 'invalid'
type ReceiptStage = 'accepted' | 'cancel-accepted' | 'query' | 'problem' | 'invalid'
export interface ClassifiedReceipt {
  kind: ReceiptKind
  httpStatus: number
  stage: ReceiptStage
  executionId: string | null
  status: string | null
  progress: number | null
  terminal: boolean
  hasOutput: boolean
  hasError: boolean
  code: string | null
  retryable: boolean | null
  errors: string[]
}
export interface NextAction {
  action: 'lookup-by-id' | 'lookup-by-key' | 'stop' | 'manual-review' | 'reject'
  autoRetryWithNewKey: false
  requiresAuthoritativeNotAccepted: boolean
  reason: string
}
const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled'])

function rewriteSchemaRefs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rewriteSchemaRefs)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        k === '$ref' && typeof v === 'string'
          ? v.replaceAll('#/components/schemas/', '#/$defs/')
          : rewriteSchemaRefs(v),
      ]),
    )
  }
  return value
}

export function createContractValidators(ajv: AjvCompiler, doc: OpenApiDocument) {
  const defs = rewriteSchemaRefs(doc.components.schemas) as JsonObject
  const out: Record<string, CompiledSchema> = {}
  for (const name of Object.keys(doc.components.schemas))
    out[name] = ajv.compile({ $defs: defs, $ref: `#/$defs/${name}` })
  OPERATION_CONTRACTS.set(out, buildOperationContracts(doc))
  return out
}

export function validateAgainstSchema(validate: CompiledSchema, value: unknown) {
  const ok = validate(value)
  const errors = (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim())
  return { ok, errors: ok ? [] : errors }
}

export function checkRequiredHeaders(
  doc: OpenApiDocument,
  path: string,
  method: string,
  headers: Record<string, string>,
) {
  const op = doc.paths[path]?.[method.toLowerCase()]
  const required = (op?.parameters ?? []).filter((p) => p.in === 'header' && p.required).map((p) => p.name)
  const lower = new Set(Object.keys(headers).map((k) => k.toLowerCase()))
  const missing = required.filter((name) => !lower.has(name.toLowerCase()))
  return { required, missing, ok: missing.length === 0 }
}

function contractVersionOf(schema: JsonObject | undefined): string {
  const props = (schema?.properties ?? {}) as JsonObject
  const cv = (props.contractVersion ?? {}) as JsonObject
  return typeof cv.const === 'string' || typeof cv.const === 'number' ? String(cv.const) : 'non-scalar'
}

export function checkTwoRepoContracts(input: {
  localBytes: Uint8Array
  providerBytes: Uint8Array
  pin: { version: string; sha256: string }
  localDoc: OpenApiDocument
  providerDoc: OpenApiDocument
}) {
  const differences: { field: string; local: string; provider: string }[] = []
  const localSha = createHash('sha256').update(input.localBytes).digest('hex')
  const providerSha = createHash('sha256').update(input.providerBytes).digest('hex')
  const push = (field: string, local: string, provider: string) => {
    if (local !== provider) differences.push({ field, local, provider })
  }
  if (!Buffer.from(input.localBytes).equals(Buffer.from(input.providerBytes)))
    differences.push({ field: 'bytes', local: localSha, provider: providerSha })
  push('info.version', input.localDoc.info.version, input.providerDoc.info.version)
  push('pin.version', input.localDoc.info.version, input.pin.version)
  push('pin.sha256', localSha, input.pin.sha256)
  const localVersions = {
    FrameRequest: contractVersionOf(input.localDoc.components.schemas.FrameRequest),
    Lookup: contractVersionOf(input.localDoc.components.schemas.Lookup),
  }
  const provVersions = {
    FrameRequest: contractVersionOf(input.providerDoc.components.schemas.FrameRequest),
    Lookup: contractVersionOf(input.providerDoc.components.schemas.Lookup),
  }
  push('FrameRequest.contractVersion', localVersions.FrameRequest, provVersions.FrameRequest)
  push('Lookup.contractVersion', localVersions.Lookup, provVersions.Lookup)
  push('FrameRequest.pinVersion', localVersions.FrameRequest, input.pin.version)
  push('Lookup.pinVersion', localVersions.Lookup, input.pin.version)
  return {
    version: input.localDoc.info.version,
    sha256: localSha,
    byteIdentical: Buffer.from(input.localBytes).equals(Buffer.from(input.providerBytes)),
    requestVersions: localVersions,
    differences,
  }
}

function baseReceipt(
  kind: ReceiptKind,
  httpStatus: number,
  patch: Partial<ClassifiedReceipt>,
): ClassifiedReceipt {
  return {
    kind,
    httpStatus,
    stage: 'invalid',
    executionId: null,
    status: null,
    progress: null,
    terminal: false,
    hasOutput: false,
    hasError: false,
    code: null,
    retryable: null,
    errors: [],
    ...patch,
  }
}

function invalidReceipt(httpStatus: number, errors: string[], hasOutput = false): ClassifiedReceipt {
  return baseReceipt('invalid', httpStatus, { stage: 'invalid', hasOutput, errors })
}

function classifyAccepted(
  httpStatus: number,
  data: JsonObject,
  validators: Record<string, CompiledSchema>,
  isCancel: boolean,
): ClassifiedReceipt {
  const v = validators.Accepted
  if (!v) return invalidReceipt(httpStatus, ['缺少 Accepted 校验器'], Object.hasOwn(data, 'output'))
  const checked = validateAgainstSchema(v, data)
  if (!checked.ok)
    return invalidReceipt(
      httpStatus,
      ['Accepted 结构不合法', ...checked.errors],
      Object.hasOwn(data, 'output'),
    )
  return baseReceipt('accepted', httpStatus, {
    stage: isCancel ? 'cancel-accepted' : 'accepted',
    executionId: String(data.executionId),
  })
}

function classifyProblem(
  validators: Record<string, CompiledSchema>,
  httpStatus: number,
  data: JsonObject,
): ClassifiedReceipt {
  const v = validators.Problem
  if (!v) return invalidReceipt(httpStatus, ['缺少 Problem 校验器'])
  const checked = validateAgainstSchema(v, data)
  if (!checked.ok) return invalidReceipt(httpStatus, ['Problem 结构不合法', ...checked.errors])
  return baseReceipt('problem', httpStatus, {
    stage: 'problem',
    code: String(data.code),
    retryable: Boolean(data.retryable),
  })
}

function classifyExecution(
  validators: Record<string, CompiledSchema>,
  httpStatus: number,
  data: JsonObject,
): ClassifiedReceipt {
  const v = validators.Execution
  const checked = v ? validateAgainstSchema(v, data) : { ok: false, errors: ['缺少 Execution 校验器'] }
  if (!checked.ok) return invalidReceipt(httpStatus, checked.errors, Object.hasOwn(data, 'output'))
  const status = String(data.status)
  const error = status === 'failed' ? (data.error as JsonObject | undefined) : undefined
  return baseReceipt('execution', httpStatus, {
    stage: 'query',
    executionId: String(data.executionId),
    status,
    progress: Number(data.progress),
    terminal: TERMINAL_STATUSES.has(status),
    hasOutput: Object.hasOwn(data, 'output'),
    hasError: Object.hasOwn(data, 'error'),
    retryable: error && typeof error.retryable === 'boolean' ? error.retryable : null,
  })
}

function expectedHttpStatus(path: string, method: string): number | null {
  const m = method.toLowerCase()
  if (path === '/v1/media/frame-jobs' && m === 'post') return 202
  if (path.endsWith('/cancel') && m === 'post') return 202
  if (path === '/v1/executions/lookup' && m === 'post') return 200
  if (path === '/v1/executions/{id}' && m === 'get') return 200
  return null
}

interface ErrorRule {
  code: string
  retryable: boolean
}
interface OperationContract {
  expected: number
  errors: Map<number, ErrorRule>
}
const OPERATION_CONTRACTS = new WeakMap<Record<string, CompiledSchema>, Map<string, OperationContract>>()

function operationKey(method: string, path: string): string {
  return `${method.toLowerCase()} ${path}`
}

function resolveResponse(doc: OpenApiDocument, spec: ResponseSpec | undefined): ResponseSpec | undefined {
  if (!spec) return undefined
  if (spec.$ref?.startsWith('#/components/responses/'))
    return doc.components.responses?.[spec.$ref.slice('#/components/responses/'.length)]
  return spec
}

function responseExamples(doc: OpenApiDocument, spec: ResponseSpec | undefined) {
  return resolveResponse(doc, spec)?.content?.['application/json']?.examples
}

function errorRuleOf(doc: OpenApiDocument, spec: ResponseSpec | undefined): ErrorRule | undefined {
  const failure = responseExamples(doc, spec)?.failure?.value
  if (typeof failure?.code !== 'string' || typeof failure?.retryable !== 'boolean') return undefined
  return { code: failure.code, retryable: failure.retryable }
}

function operationErrors(
  doc: OpenApiDocument,
  responses: Record<string, ResponseSpec> | undefined,
): Map<number, ErrorRule> {
  const errors = new Map<number, ErrorRule>()
  for (const [statusText, spec] of Object.entries(responses ?? {})) {
    const status = Number(statusText)
    if (!Number.isInteger(status) || status < 400) continue
    const rule = errorRuleOf(doc, spec)
    if (rule) errors.set(status, rule)
  }
  return errors
}

function buildOperationContracts(doc: OpenApiDocument): Map<string, OperationContract> {
  const contracts = new Map<string, OperationContract>()
  for (const [path, methods] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const expected = expectedHttpStatus(path, method)
      if (expected === null) continue
      contracts.set(operationKey(method, path), {
        expected,
        errors: operationErrors(doc, op.responses),
      })
    }
  }
  return contracts
}

const bodyObject = (body: unknown): JsonObject | undefined =>
  body && typeof body === 'object' && !Array.isArray(body) ? (body as JsonObject) : undefined

const isCancelPost = (path: string, method: string) =>
  path.endsWith('/cancel') && method.toLowerCase() === 'post'

function classifyError(
  validators: Record<string, CompiledSchema>,
  httpStatus: number,
  data: JsonObject,
  allowed: ErrorRule | undefined,
): ClassifiedReceipt {
  if (!allowed) return invalidReceipt(httpStatus, [`HTTP ${httpStatus} 不是该操作契约允许的错误状态`])
  const problem = classifyProblem(validators, httpStatus, data)
  if (problem.kind !== 'problem') return problem
  if (problem.code !== allowed.code)
    return invalidReceipt(httpStatus, [
      `Problem.code 与 HTTP ${httpStatus} 不匹配：期望 ${allowed.code}，实际 ${problem.code}`,
    ])
  return problem
}

export function classifyReceipt(
  validators: Record<string, CompiledSchema>,
  path: string,
  method: string,
  httpStatus: number,
  body: unknown,
): ClassifiedReceipt {
  const contract = OPERATION_CONTRACTS.get(validators)?.get(operationKey(method, path))
  const expected = contract?.expected ?? expectedHttpStatus(path, method)
  const data = bodyObject(body)
  if (!expected || !data) return invalidReceipt(httpStatus, ['未知操作或空回执'])
  if (httpStatus !== expected)
    return classifyError(validators, httpStatus, data, contract?.errors.get(httpStatus))
  if (expected === 202) return classifyAccepted(httpStatus, data, validators, isCancelPost(path, method))
  return classifyExecution(validators, httpStatus, data)
}

export function nextReceiptAction(receipt: ClassifiedReceipt): NextAction {
  const base = { autoRetryWithNewKey: false as const }
  if (receipt.kind === 'accepted')
    return {
      ...base,
      action: 'lookup-by-id',
      requiresAuthoritativeNotAccepted: false,
      reason:
        receipt.stage === 'cancel-accepted'
          ? '取消 202 只表示受理取消，须查单到终态'
          : '提交 202 已受理，按 executionId 轮询查终态',
    }
  if (receipt.kind === 'execution' && receipt.status) {
    if (receipt.terminal)
      return {
        ...base,
        action: 'stop',
        requiresAuthoritativeNotAccepted: false,
        reason: `已达终态 ${receipt.status}`,
      }
    return {
      ...base,
      action: 'lookup-by-id',
      requiresAuthoritativeNotAccepted: false,
      reason: '仍在处理中，继续查原 executionId',
    }
  }
  if (receipt.kind === 'problem') {
    if (receipt.httpStatus === 404)
      return {
        ...base,
        action: 'lookup-by-key',
        requiresAuthoritativeNotAccepted: true,
        reason: '单次 404 不能证明未受理，不得换键重投',
      }
    if (receipt.httpStatus === 503)
      return {
        ...base,
        action: 'lookup-by-key',
        requiresAuthoritativeNotAccepted: true,
        reason: '可重试错误先按原幂等键查单确认是否已受理',
      }
    return {
      ...base,
      action: 'manual-review',
      requiresAuthoritativeNotAccepted: false,
      reason: `不可自动重试错误 ${receipt.code ?? ''}`,
    }
  }
  return {
    ...base,
    action: 'reject',
    requiresAuthoritativeNotAccepted: false,
    reason: '回执不符合契约，冻结发布并人工核对',
  }
}

export function compareJobAndExecution(input: {
  businessJobId: string
  firstAccept: { executionId: string }
  repeatedAccept: { executionId: string }
  lookedUp: { executionId: string; status: string; progress: number }
}) {
  const executionId = input.firstAccept.executionId
  const duplicateReusedExecution = executionId === input.repeatedAccept.executionId
  const distinctColumns = Boolean(input.businessJobId && executionId && input.businessJobId !== executionId)
  const issues: string[] = []
  if (!duplicateReusedExecution) issues.push('重复受理未沿用原 executionId')
  if (!executionId.trim()) issues.push('executionId 不能为空')
  if (input.lookedUp.executionId !== executionId) issues.push('查单 executionId 与受理回执不一致')
  if (!input.businessJobId.trim()) issues.push('业务 jobId 不能为空')
  else if (input.businessJobId === executionId) issues.push('业务 jobId 与中台 executionId 必须分列且不同')
  return {
    businessJobId: input.businessJobId,
    executionId,
    distinctColumns,
    duplicateReusedExecution,
    consistent: issues.length === 0,
    issues,
  }
}

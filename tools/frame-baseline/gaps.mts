import type { OpenApiDocument } from './receipts.mts'

export const UNKNOWN_FIELD = '未知'

export interface GapEntry {
  id: string
  title: string
  present: boolean
  detail: string
  forensicLocation: string
}
export interface ReconciliationRow {
  businessJobId: string
  executionId: string
  version: string
  assetVersionId: string
  actualPtsAndTimeBase: string
  imageEvidenceLocation: string
  usageEvidenceLocation: string
  realPerOrderStatus: string
  forensicLocations: {
    version: string
    actualPtsAndTimeBase: string
    image: string
    usage: string
  }
}
type JsonObject = Record<string, unknown>

function hasPathSegment(doc: OpenApiDocument, segment: string): boolean {
  return Object.keys(doc.paths).some((p) => p.split('/').includes(segment))
}

function refSchemaName(value: unknown): string {
  if (!value || typeof value !== 'object') return 'Output'
  const ref = (value as JsonObject).$ref
  return typeof ref === 'string' ? (ref.split('/').pop() ?? 'Output') : 'Output'
}

function gapPrecision(doc: OpenApiDocument): GapEntry {
  const timeProp = ((doc.components.schemas.FrameRequest?.properties ?? {}) as JsonObject).timeMs as
    | JsonObject
    | undefined
  const present = timeProp?.type === 'integer'
  return {
    id: 'integer-timeMs-precision',
    title: '整数 timeMs 精度缺口',
    present,
    detail: present
      ? '0.1.0 timeMs 仅非负整数毫秒；24 fps 第二帧起点 125/3 ms≈41.6667 ms 无法表达，截 41 误取帧 0，向下取整不可跨帧'
      : 'point 以 MediaTime（pts 与有理数时基）表达精确展示时刻，消除整数毫秒截断',
    forensicLocation: 'FrameRequest.timeMs / FrameRequest.point（DisplayPoint→MediaTime）',
  }
}

function gapLookup(doc: OpenApiDocument): GapEntry {
  const lookupProps = (doc.components.schemas.Lookup?.properties ?? {}) as JsonObject
  const present = !Object.hasOwn(lookupProps, 'operation')
  return {
    id: 'lookup-missing-operation',
    title: 'lookup 缺 operation 维度',
    present,
    detail:
      '架构第 16 章幂等范围含操作，当前 Lookup 仅 contractVersion、context、idempotencyKey' +
      (present ? '' : '，本版本含 operation'),
    forensicLocation: 'Lookup.required 与 components.schemas.Lookup.properties',
  }
}

function gapOutput(doc: OpenApiDocument): GapEntry {
  const execProps = (doc.components.schemas.Execution?.properties ?? {}) as JsonObject
  const outName = refSchemaName(execProps.output)
  const outProps = (doc.components.schemas[outName]?.properties ?? {}) as JsonObject
  const present = !Object.hasOwn(outProps, 'actual') || !Object.hasOwn(execProps, 'assetVersionId')
  return {
    id: 'success-lacks-frame-and-version',
    title: '成功产物仅有字节数、摘要和类型',
    present,
    detail: `Output 字段为 ${Object.keys(outProps).join(',')}；${present ? '缺对象版本、源版本、实际 PTS、时基、源素材版本，字节数与摘要不能反推命中帧' : '含 actual 与 assetVersionId'}`,
    forensicLocation: `components.schemas.${outName} 与 Execution.properties`,
  }
}

function gapOperations(doc: OpenApiDocument): GapEntry {
  const present =
    !hasPathSegment(doc, 'probe') || !hasPathSegment(doc, 'renew') || !hasPathSegment(doc, 'usage')
  return {
    id: 'probe-renew-usage-operations',
    title: '探测、续签和用量缺口',
    present,
    detail: `当前 paths：${Object.keys(doc.paths).join(', ')}；无媒体探测、执行中 Grant 续签、预览授权和 MP-010 用量查询操作`,
    forensicLocation: 'openapi.json paths 与 failed 样例 error.code=GRANT_EXPIRED(retryable=false)',
  }
}

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined
}

function responseExample(doc: OpenApiDocument, status: string, name: string): JsonObject | undefined {
  return doc.components.responses?.[status]?.content?.['application/json']?.examples?.[name]?.value
}

function failedErrorExample(doc: OpenApiDocument): JsonObject | undefined {
  return asObject(responseExample(doc, 'Status200', 'failed')?.error)
}

function missingIdempotencyOperation(doc: OpenApiDocument): boolean {
  const lookupProps = (doc.components.schemas.Lookup?.properties ?? {}) as JsonObject
  return !Object.hasOwn(lookupProps, 'operation')
}

function grantExpiredError(doc: OpenApiDocument): JsonObject | undefined {
  const failedError = failedErrorExample(doc)
  return failedError?.code === 'GRANT_EXPIRED' ? failedError : undefined
}

function gapIdempotencyAndGrant(doc: OpenApiDocument): GapEntry {
  const grantExpired = grantExpiredError(doc)
  const parts: string[] = []
  if (missingIdempotencyOperation(doc))
    parts.push('context 明列 clientId/environment/tenantId/namespace，操作字段缺失')
  if (grantExpired?.retryable === false) parts.push('GRANT_EXPIRED retryable=false')
  if (grantExpired !== undefined && !hasPathSegment(doc, 'renew')) parts.push('未定义执行中换 Grant 流程')
  const present = parts.length > 0
  return {
    id: 'idempotency-scope-and-grant-expired',
    title: '幂等范围与 GRANT_EXPIRED 续签语义',
    present,
    detail: present
      ? parts.join('；')
      : '幂等范围已含 operation，失败样例未保留 GRANT_EXPIRED retryable=false 且已定义续签操作',
    forensicLocation: 'Lookup.properties.operation、Status200 failed 样例 error 与 paths 续签操作',
  }
}

export function auditReceiptGaps(doc: OpenApiDocument): GapEntry[] {
  const schemas = doc.components.schemas
  const execProps = (schemas.Execution?.properties ?? {}) as JsonObject
  const coreNames = ['FrameRequest', 'Lookup', 'Execution', 'Output'] as const
  const closedCount = coreNames.filter((name) => schemas[name]?.additionalProperties === false).length
  const closed = closedCount === coreNames.length
  const allClosed = Object.values(schemas).every((s) => s.additionalProperties === false)
  return [
    gapPrecision(doc),
    gapLookup(doc),
    gapOutput(doc),
    gapOperations(doc),
    {
      id: 'closed-objects-require-versioned-extension',
      title: '封闭对象扩展须另核兼容版本与 SDK',
      present: closed,
      detail: `核心请求/回执 ${coreNames.join('/')} 中 ${closedCount}/${coreNames.length} 个 additionalProperties=false（全 schema 直接封闭=${allClosed}；0.2.0 的 DisplayPoint 为 allOf 组合对象）：直接加字段会被校验拒绝，必须发新版本契约、固定摘要、样例与 SDK`,
      forensicLocation: 'FrameRequest/Lookup/Execution/Output.additionalProperties 与 pin.json',
    },
    {
      id: 'business-jobId-not-in-contract',
      title: '业务 jobId 不在 MP-003 回执中',
      present: !Object.hasOwn(execProps, 'jobId'),
      detail:
        '业务 MediaPort 的 jobId 与平台 executionId 分离，需业务侧持久保存映射，不能从中台回执反查业务单',
      forensicLocation: 'Execution.required=[executionId,status,progress] 与业务任务表映射',
    },
    gapIdempotencyAndGrant(doc),
  ]
}

export function buildOfflineReconciliationTemplate(input: {
  businessJobId: string
  contractVersion: string
  assetVersionId: string
}): ReconciliationRow {
  return {
    businessJobId: input.businessJobId,
    executionId: UNKNOWN_FIELD,
    version: input.contractVersion,
    assetVersionId: input.assetVersionId,
    actualPtsAndTimeBase: UNKNOWN_FIELD,
    imageEvidenceLocation: UNKNOWN_FIELD,
    usageEvidenceLocation: UNKNOWN_FIELD,
    realPerOrderStatus: '未联调（真实逐单记录由 CY-007/11 → QA-FRAME 补齐）',
    forensicLocations: {
      version:
        'FrameRequest/Execution 无版本回显：取 pin.json、openapi.json info.version 与契约常量；对象版本取 MP-002 登记',
      actualPtsAndTimeBase:
        '0.1.0 回执无此字段：需服务端解码日志/探测回执（0.2.0 草案 Output.actual={pts,timeBaseNumerator,timeBaseDenominator}）',
      image:
        '输出 COS 对象元数据与 MP-002 持有记录；按下载 frame.jpg 字节核 sha256 与字节数（Output.byteSize/sha256/contentType）',
      usage: 'MP-010 用量记录与业务账本预留/结算流水，按 executionId/traceId 关联（0.1.0 无 usageId）',
    },
  }
}

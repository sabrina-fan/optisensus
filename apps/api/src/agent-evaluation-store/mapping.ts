import type {
  EvaluationBatch,
  EvaluationCase,
  EvaluationMessage,
  EvaluationMetrics,
  EvaluationRecord,
  EvaluationRecordStatus,
  EvaluationReviewVerdict,
  EvaluationExportStatus,
  EvaluationToolEvidence,
  EvaluationUsage,
  EvaluationVersions,
  Row,
} from './types.js'

function str(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string') return value
  throw new Error(`评测记录字段 ${key} 损坏`)
}

function strOrNull(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`评测记录字段 ${key} 损坏`)
}

function int(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  throw new Error(`评测记录字段 ${key} 损坏`)
}

function intOrNull(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return int(row, key)
}

function bool(row: Row, key: string): boolean {
  const value = row[key]
  if (typeof value === 'boolean') return value
  throw new Error(`评测记录字段 ${key} 损坏`)
}

function dateIso(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  throw new Error(`评测记录时间字段 ${key} 损坏`)
}

function dateOrNull(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return dateIso(row, key)
}

function recordOf(value: unknown, key: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`评测记录字段 ${key} 损坏`)
  }
  return value as Record<string, unknown>
}

function arrayOf(value: unknown, key: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`评测记录字段 ${key} 损坏`)
  return value
}

function stringArray(row: Row, key: string): string[] {
  const value = arrayOf(row[key], key)
  if (value.some((item) => typeof item !== 'string')) throw new Error(`评测记录字段 ${key} 损坏`)
  return value as string[]
}

function messagesOf(value: unknown): EvaluationMessage[] {
  return arrayOf(value, 'messages').map((entry) => {
    const record = recordOf(entry, 'messages')
    if ((record.role !== 'user' && record.role !== 'assistant') || typeof record.content !== 'string') {
      throw new Error('评测记录消息损坏')
    }
    return { role: record.role, content: record.content }
  })
}

function toolEvidenceOf(value: unknown): EvaluationToolEvidence[] {
  return arrayOf(value, 'toolEvidence').map((entry) => {
    const record = recordOf(entry, 'toolEvidence')
    if (typeof record.name !== 'string' || (record.kind !== 'read' && record.kind !== 'write')) {
      throw new Error('评测工具证据损坏')
    }
    return {
      callId: typeof record.callId === 'string' ? record.callId : '',
      name: record.name,
      kind: record.kind,
      arguments: recordOf(record.arguments, 'toolEvidence.arguments'),
      result: recordOf(record.result, 'toolEvidence.result'),
    }
  })
}

function versionsOf(value: unknown): EvaluationVersions {
  const record = recordOf(value, 'versions')
  if (
    typeof record.purpose !== 'string' ||
    typeof record.profileKey !== 'string' ||
    typeof record.configVersion !== 'number' ||
    typeof record.provider !== 'string' ||
    typeof record.modelId !== 'string'
  ) {
    throw new Error('评测版本信息损坏')
  }
  return {
    purpose: record.purpose,
    profileKey: record.profileKey,
    configVersion: record.configVersion,
    provider: record.provider,
    modelId: record.modelId,
  }
}

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function nullableNonNegativeNumber(value: unknown): number | null | undefined {
  return value === null ? null : nonNegativeNumber(value)
}

function usageOf(value: unknown): EvaluationUsage {
  const record = recordOf(value, 'usage')
  const inputTokens = nullableNonNegativeNumber(record.inputTokens)
  const outputTokens = nullableNonNegativeNumber(record.outputTokens)
  const totalTokens = nullableNonNegativeNumber(record.totalTokens)
  const providerFeeMicros = nullableNonNegativeNumber(record.providerFeeMicros)
  if (
    inputTokens === undefined ||
    outputTokens === undefined ||
    totalTokens === undefined ||
    providerFeeMicros === undefined
  ) {
    throw new Error('评测用量信息损坏')
  }
  return { inputTokens, outputTokens, totalTokens, providerFeeMicros }
}

function recordStatusOf(value: unknown): EvaluationRecordStatus {
  if (value === 'completed' || value === 'failed') return value
  throw new Error('评测记录状态损坏')
}

function exportStatusOf(value: unknown): EvaluationExportStatus {
  if (value === 'pending' || value === 'exported') return value
  throw new Error('评测导出状态损坏')
}

function verdictOf(value: unknown): EvaluationReviewVerdict | null {
  if (value === null || value === undefined) return null
  if (value === 'approved' || value === 'needs_revision') return value
  throw new Error('评测复核结论损坏')
}

export function batchView(row: Row): EvaluationBatch {
  return {
    id: str(row, 'id'),
    workspaceId: str(row, 'workspaceId'),
    ownerNamespace: str(row, 'ownerNamespace'),
    workbench: 'ic',
    userId: str(row, 'userId'),
    name: str(row, 'name'),
    purpose: str(row, 'purpose'),
    profileKey: str(row, 'profileKey'),
    parameters: recordOf(row.parameters, 'parameters'),
    allowedTools: stringArray(row, 'allowedTools'),
    allowedNodeIds: stringArray(row, 'allowedNodeIds'),
    exportApproved: bool(row, 'exportApproved'),
    caseCount: int(row, 'caseCount'),
    createdAt: dateIso(row, 'createdAt'),
    updatedAt: dateIso(row, 'updatedAt'),
  }
}

export function caseView(row: Row): EvaluationCase {
  const document = row.document
  return {
    id: str(row, 'id'),
    batchId: str(row, 'batchId'),
    workspaceId: str(row, 'workspaceId'),
    ownerNamespace: str(row, 'ownerNamespace'),
    workbench: 'ic',
    userId: str(row, 'userId'),
    caseKey: str(row, 'caseKey'),
    messages: messagesOf(row.messages),
    criteria: strOrNull(row, 'criteria'),
    document: document === null || document === undefined ? null : recordOf(document, 'document'),
    contentApproved: bool(row, 'contentApproved'),
    createdAt: dateIso(row, 'createdAt'),
  }
}

export function recordView(row: Row): EvaluationRecord {
  return {
    id: str(row, 'id'),
    batchId: str(row, 'batchId'),
    caseKey: str(row, 'caseKey'),
    workspaceId: str(row, 'workspaceId'),
    ownerNamespace: str(row, 'ownerNamespace'),
    workbench: 'ic',
    userId: str(row, 'userId'),
    traceId: str(row, 'traceId'),
    invocationId: strOrNull(row, 'invocationId'),
    recordStatus: recordStatusOf(row.recordStatus),
    errorCode: strOrNull(row, 'errorCode'),
    sample: recordOf(row.sample, 'sample'),
    criteria: strOrNull(row, 'criteria'),
    reply: str(row, 'reply'),
    toolEvidence: toolEvidenceOf(row.toolEvidence),
    versions: versionsOf(row.versions),
    usage: usageOf(row.usage),
    reviewVerdict: verdictOf(row.reviewVerdict),
    reviewScore: intOrNull(row, 'reviewScore'),
    reviewComment: strOrNull(row, 'reviewComment'),
    reviewedAt: dateOrNull(row, 'reviewedAt'),
    reviewRevision: int(row, 'reviewRevision'),
    exportStatus: exportStatusOf(row.exportStatus),
    exportAttempts: int(row, 'exportAttempts'),
    lastExportError: strOrNull(row, 'lastExportError'),
    exportedAt: dateOrNull(row, 'exportedAt'),
    baseExported: bool(row, 'baseExported'),
    exportedReviewRevision: int(row, 'exportedReviewRevision'),
    createdAt: dateIso(row, 'createdAt'),
    updatedAt: dateIso(row, 'updatedAt'),
  }
}

export function metricsOf(value: {
  batches: number
  cases: number
  records: number
  completed: number
  failed: number
  pendingExport: number
  exported: number
  reviewed: number
}): EvaluationMetrics {
  return { ...value }
}

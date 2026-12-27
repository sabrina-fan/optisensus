import { parseCanvasDocument, type CanvasDocument } from '../canvas/index.js'
import type {
  AssistantAuditView,
  AssistantChangeDetail,
  AssistantChangeStatus,
  AssistantChangeView,
  AssistantDiff,
  AssistantGrantRecord,
  AssistantGrantView,
  AssistantOperation,
  AssistantScope,
} from '../canvas-assistant/index.js'
import { diffDocuments } from '../canvas-assistant/index.js'

export type Row = Record<string, unknown>

export type ChangeTargetInput = {
  scope: AssistantScope
  canvasId: string
  changeId: string
}

export function scopeWhere(scope: AssistantScope) {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    userId: scope.userId,
  }
}

function stringField(row: Row, key: string): string {
  const value = row[key]
  if (typeof value === 'string' && value.length > 0) return value
  throw new Error(`画布助手记录字段 ${key} 损坏`)
}

function optionalStringField(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`画布助手记录字段 ${key} 损坏`)
}

function intField(row: Row, key: string): number {
  const value = row[key]
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  throw new Error(`画布助手记录字段 ${key} 损坏`)
}

function optionalIntField(row: Row, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  return intField(row, key)
}

function dateField(row: Row, key: string): string {
  const value = row[key]
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  throw new Error(`画布助手记录时间字段 ${key} 损坏`)
}

function optionalDateField(row: Row, key: string): string | null {
  const value = row[key]
  return value === null || value === undefined ? null : dateField(row, key)
}

function jsonStringArray(value: unknown, key: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`画布助手记录字段 ${key} 损坏`)
  }
  return value as string[]
}

function jsonRecord(value: unknown, key: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`画布助手记录字段 ${key} 损坏`)
  }
  return value as Record<string, unknown>
}

function operationView(value: unknown): AssistantOperation[] {
  if (!Array.isArray(value)) throw new Error('画布助手变更操作记录损坏')
  return value.map((item) => {
    const record = jsonRecord(item, 'operations')
    const kind = record.kind === 'read' ? 'read' : 'write'
    return {
      tool: String(record.tool),
      kind,
      targetIds: Array.isArray(record.targetIds) ? record.targetIds.map(String) : [],
      summary: String(record.summary),
      ...(typeof record.suggestedProjectTitle === 'string'
        ? { suggestedProjectTitle: record.suggestedProjectTitle }
        : {}),
    }
  })
}

function statusField(row: Row): AssistantChangeStatus {
  const value = row.status
  if (value === 'pending' || value === 'applied' || value === 'rejected' || value === 'undone') return value
  throw new Error('画布助手变更状态损坏')
}

function outcomeField(row: Row): 'ok' | 'denied' | 'error' {
  const value = row.outcome
  if (value === 'ok' || value === 'denied' || value === 'error') return value
  throw new Error('画布助手审计结果损坏')
}

export function grantRecordView(row: Row): AssistantGrantRecord {
  return {
    id: stringField(row, 'id'),
    workspaceId: stringField(row, 'workspaceId'),
    ownerNamespace: stringField(row, 'ownerNamespace'),
    workbench: 'ic',
    userId: stringField(row, 'userId'),
    canvasId: stringField(row, 'canvasId'),
    tokenHash: stringField(row, 'tokenHash'),
    allowedTools: jsonStringArray(row.allowedTools, 'allowedTools'),
    allowedNodeIds: jsonStringArray(row.allowedNodeIds, 'allowedNodeIds'),
    status: row.status === 'revoked' ? 'revoked' : 'active',
    revision: intField(row, 'revision'),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
    revokedAt: optionalDateField(row, 'revokedAt'),
  }
}

export function grantView(record: AssistantGrantRecord): AssistantGrantView {
  return {
    id: record.id,
    canvasId: record.canvasId,
    allowedTools: record.allowedTools,
    allowedNodeIds: record.allowedNodeIds,
    status: record.status,
    revision: record.revision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    revokedAt: record.revokedAt,
  }
}

function previewOf(row: Row): AssistantDiff {
  return diffDocuments(row.beforeDocument, row.afterDocument)
}

export function changeView(row: Row): AssistantChangeView {
  return {
    id: stringField(row, 'id'),
    canvasId: stringField(row, 'canvasId'),
    grantId: stringField(row, 'grantId'),
    baseVersion: intField(row, 'baseVersion'),
    status: statusField(row),
    summary: stringField(row, 'summary'),
    operations: operationView(row.operations),
    preview: previewOf(row),
    appliedVersion: optionalIntField(row, 'appliedVersion'),
    createdAt: dateField(row, 'createdAt'),
    updatedAt: dateField(row, 'updatedAt'),
    confirmedAt: optionalDateField(row, 'confirmedAt'),
    undoneAt: optionalDateField(row, 'undoneAt'),
  }
}

function documentField(row: Row, key: string): CanvasDocument {
  return parseCanvasDocument(row[key])
}

export function changeDetail(row: Row): AssistantChangeDetail {
  return {
    ...changeView(row),
    beforeDocument: documentField(row, 'beforeDocument'),
    afterDocument: documentField(row, 'afterDocument'),
  }
}

export function auditView(row: Row): AssistantAuditView {
  const details = { ...jsonRecord(row.details, 'details') }
  delete details.titleReceipt
  delete details.binding
  delete details.receipt
  delete details.fingerprint
  return {
    id: stringField(row, 'id'),
    canvasId: stringField(row, 'canvasId'),
    grantId: optionalStringField(row, 'grantId'),
    changeId: optionalStringField(row, 'changeId'),
    action: stringField(row, 'action'),
    outcome: outcomeField(row),
    toolName: optionalStringField(row, 'toolName'),
    reason: optionalStringField(row, 'reason'),
    details,
    traceId: optionalStringField(row, 'traceId'),
    createdAt: dateField(row, 'createdAt'),
  }
}

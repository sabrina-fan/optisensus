import type {
  SoundExportRecord,
  SoundRenderResult,
  SoundRevisionRecord,
  SoundRevisionSummary,
  SoundScope,
  SoundSnapshot,
} from './sound/types.js'

type Row = Record<string, unknown>

function objectOf(value: unknown, field: string): Row {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Row
  throw new Error(`音效记录缺少 ${field}`)
}

function textOf(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) throw new Error(`音效记录缺少 ${field}`)
  return value
}

function intOf(row: Row, field: string): number {
  const value = row[field]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`音效记录字段无效 ${field}`)
  }
  return value
}

function bytesOf(value: unknown): number {
  const parsed = typeof value === 'bigint' ? Number(value) : typeof value === 'number' ? value : Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error('音效导出字节数无效')
  return parsed
}

function isoOf(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('音效记录缺少时间')
}

function scopeOf(row: Row): SoundScope {
  const workbench = textOf(row, 'workbench')
  if (workbench !== 'cy') throw new Error('音效记录工作台无效')
  return {
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench,
    projectId: textOf(row, 'projectId'),
  }
}

function snapshotOf(value: unknown): SoundSnapshot {
  const raw = objectOf(value, 'snapshotJson')
  if (raw.formatVersion !== 1) throw new Error('音效快照版本无效')
  return raw as unknown as SoundSnapshot
}

function summaryOf(value: unknown): SoundRevisionSummary {
  const raw = objectOf(value, 'summaryJson')
  if (typeof raw.revision !== 'number' || typeof raw.description !== 'string') {
    throw new Error('音效修订摘要无效')
  }
  return raw as unknown as SoundRevisionSummary
}

export function soundRevisionRecord(row: Row): SoundRevisionRecord {
  const summary = summaryOf(row.summaryJson)
  const revision = intOf(row, 'revision')
  if (summary.revision !== revision) throw new Error('音效修订摘要与版本不一致')
  const editorRevision = intOf(row, 'editorRevision')
  return {
    id: textOf(row, 'id'),
    scope: scopeOf(row),
    revision,
    editorRevision,
    snapshot: snapshotOf(row.snapshotJson),
    summary,
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoOf(row.createdAt),
  }
}

export function soundRevisionRow(record: SoundRevisionRecord): Row {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    revision: record.revision,
    editorRevision: record.editorRevision,
    planDigest: record.snapshot.planDigest,
    snapshotJson: record.snapshot,
    summaryJson: record.summary,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

export function soundExportRecord(row: Row): SoundExportRecord {
  const result = objectOf(row.resultJson, 'resultJson') as unknown as SoundRenderResult
  const planDigest = textOf(row, 'planDigest')
  if (result.planDigest !== planDigest) throw new Error('音效导出摘要与结果不一致')
  return {
    id: textOf(row, 'id'),
    scope: scopeOf(row),
    revision: intOf(row, 'revision'),
    revisionId: textOf(row, 'revisionId'),
    editorRevision: intOf(row, 'editorRevision'),
    planDigest,
    outputVersionId: textOf(row, 'outputVersionId'),
    outputSha256: textOf(row, 'outputSha256'),
    outputBytes: bytesOf(row.outputBytes),
    fileName: textOf(row, 'fileName'),
    result,
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoOf(row.createdAt),
  }
}

export function soundExportRow(record: SoundExportRecord): Row {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    revisionId: record.revisionId,
    revision: record.revision,
    editorRevision: record.editorRevision,
    planDigest: record.planDigest,
    outputVersionId: record.outputVersionId,
    outputSha256: record.outputSha256,
    outputBytes: BigInt(record.outputBytes),
    fileName: record.fileName,
    resultJson: record.result,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

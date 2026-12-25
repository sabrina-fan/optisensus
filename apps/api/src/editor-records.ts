import type {
  EditorPauseTrimAnalysisRecord,
  EditorPauseTrimCutPoint,
  EditorPauseTrimEvidence,
  EditorPauseTrimOptions,
  EditorRevisionRecord,
  EditorRevisionSummary,
  EditorScope,
  EditorSnapshot,
} from './editor/types.js'

export type EditorRow = Record<string, unknown>

function objectValue(value: unknown, field: string): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  throw new Error(`工程修订记录缺少 ${field}`)
}

function textValue(row: EditorRow, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`工程修订记录缺少 ${field}`)
  }
  return value
}

function numberValue(row: EditorRow, field: string): number {
  const value = row[field]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`工程修订记录缺少 ${field}`)
  }
  return value
}

function isoValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('工程修订记录缺少时间')
}

function scopeOf(row: EditorRow): EditorScope {
  const workbench = textValue(row, 'workbench')
  if (workbench !== 'cy') throw new Error('工程修订记录工作台无效')
  return {
    workspaceId: textValue(row, 'workspaceId'),
    ownerNamespace: textValue(row, 'ownerNamespace'),
    workbench,
    projectId: textValue(row, 'projectId'),
  }
}

function snapshotOf(value: unknown): EditorSnapshot {
  const raw = objectValue(value, 'snapshotJson')
  if (raw.formatVersion !== 1) throw new Error('工程修订快照版本无效')
  objectValue(raw.source, 'snapshot.source')
  objectValue(raw.audio, 'snapshot.audio')
  if (!Array.isArray(raw.replacements) || !Array.isArray(raw.subtitles)) {
    throw new Error('工程修订快照缺少轨道')
  }
  return raw as unknown as EditorSnapshot
}

function summaryOf(value: unknown): EditorRevisionSummary {
  const raw = objectValue(value, 'summaryJson')
  if (typeof raw.revision !== 'number' || typeof raw.description !== 'string') {
    throw new Error('工程修订摘要无效')
  }
  return raw as unknown as EditorRevisionSummary
}

export function editorRevisionRecord(row: EditorRow): EditorRevisionRecord {
  const summary = summaryOf(row.summaryJson)
  const revision = numberValue(row, 'revision')
  if (summary.revision !== revision) throw new Error('工程修订摘要与版本不一致')
  return {
    id: textValue(row, 'id'),
    scope: scopeOf(row),
    revision,
    snapshot: snapshotOf(row.snapshotJson),
    summary,
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
  }
}

export function editorRevisionRow(record: EditorRevisionRecord): EditorRow {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    revision: record.revision,
    snapshotJson: record.snapshot,
    summaryJson: record.summary,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

function pauseCutPoints(value: unknown): EditorPauseTrimCutPoint[] {
  if (!Array.isArray(value)) throw new Error('停顿分析记录缺少剪辑点')
  return value as EditorPauseTrimCutPoint[]
}

export function editorPauseAnalysisRecord(row: EditorRow): EditorPauseTrimAnalysisRecord {
  const scope = scopeOf(row)
  return {
    id: textValue(row, 'id'),
    scope: {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
      projectId: scope.projectId,
    },
    sourceAssetId: textValue(row, 'sourceAssetId'),
    sourceVersionId: textValue(row, 'sourceVersionId'),
    sourceDurationMs: numberValue(row, 'sourceDurationMs'),
    speechAnalysisId: textValue(row, 'speechAnalysisId'),
    options: objectValue(row.optionsJson, 'optionsJson') as EditorPauseTrimOptions,
    evidence: objectValue(row.evidenceJson, 'evidenceJson') as unknown as EditorPauseTrimEvidence,
    cutPoints: pauseCutPoints(row.cutPointsJson),
    createdByUserId: textValue(row, 'createdByUserId'),
    createdAt: isoValue(row.createdAt),
  }
}

export function editorPauseAnalysisRow(record: EditorPauseTrimAnalysisRecord): EditorRow {
  return {
    id: record.id,
    workspaceId: record.scope.workspaceId,
    ownerNamespace: record.scope.ownerNamespace,
    workbench: record.scope.workbench,
    projectId: record.scope.projectId,
    sourceAssetId: record.sourceAssetId,
    sourceVersionId: record.sourceVersionId,
    sourceDurationMs: record.sourceDurationMs,
    speechAnalysisId: record.speechAnalysisId,
    optionsJson: record.options,
    evidenceJson: record.evidence,
    cutPointsJson: record.cutPoints,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

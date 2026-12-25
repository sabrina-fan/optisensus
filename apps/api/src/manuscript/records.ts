import type { ManuscriptRevisionRecord, ManuscriptRevisionSummary, ManuscriptSnapshot } from './types.ts'

export type ManuscriptRevisionRow = Record<string, unknown>

type RawRecord = ManuscriptRevisionRow

function objectValue(value: unknown, field: string): RawRecord {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as RawRecord
  }
  throw new Error(`原稿修订记录缺少 ${field}`)
}

function textValue(row: RawRecord, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`原稿修订记录缺少 ${field}`)
  }
  return value
}

function numberValue(row: RawRecord, field: string): number {
  const value = row[field]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`原稿修订记录缺少 ${field}`)
  }
  return value
}

function isoValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('原稿修订记录缺少时间')
}

function snapshotOf(value: unknown): ManuscriptSnapshot {
  const raw = objectValue(value, 'snapshotJson')
  if (raw.formatVersion !== 1) throw new Error('原稿修订快照版本无效')
  objectValue(raw.source, 'snapshot.source')
  objectValue(raw.timeline, 'snapshot.timeline')
  objectValue(raw.alignment, 'snapshot.alignment')
  objectValue(raw.punctuation, 'snapshot.punctuation')
  if (!Array.isArray(raw.recognizedCues) || !Array.isArray(raw.cues) || !Array.isArray(raw.insertions)) {
    throw new Error('原稿修订快照缺少校对数据')
  }
  return raw as unknown as ManuscriptSnapshot
}

function summaryOf(value: unknown): ManuscriptRevisionSummary {
  const raw = objectValue(value, 'summaryJson')
  if (typeof raw.revision !== 'number' || typeof raw.description !== 'string') {
    throw new Error('原稿修订摘要无效')
  }
  return raw as unknown as ManuscriptRevisionSummary
}

export function manuscriptRecordOf(raw: ManuscriptRevisionRow): ManuscriptRevisionRecord {
  const summary = summaryOf(raw.summaryJson)
  const revision = numberValue(raw, 'revision')
  if (summary.revision !== revision) throw new Error('原稿修订摘要与版本不一致')
  const workbench = textValue(raw, 'workbench')
  if (workbench !== 'cy') throw new Error('原稿修订记录工作台无效')
  return {
    id: textValue(raw, 'id'),
    scope: {
      workspaceId: textValue(raw, 'workspaceId'),
      ownerNamespace: textValue(raw, 'ownerNamespace'),
      workbench,
      projectId: textValue(raw, 'projectId'),
    },
    revision,
    snapshot: snapshotOf(raw.snapshotJson),
    summary,
    createdByUserId: textValue(raw, 'createdByUserId'),
    createdAt: isoValue(raw.createdAt),
  }
}

export function manuscriptRevisionRow(record: ManuscriptRevisionRecord): RawRecord {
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

import type {
  ExportItemRecord,
  ExportItemView,
  ExportRecord,
  ExportRecordView,
  HandoffRecord,
  HandoffView,
} from './types.js'

export function exportItemViewOf(item: ExportItemRecord): ExportItemView {
  return {
    id: item.id,
    kind: item.kind,
    status: item.status,
    fileName: item.fileName,
    contentType: item.contentType,
    byteSize: item.byteSize,
    sha256: item.sha256,
    platformVersionId: item.platformVersionId,
    errorCode: item.errorCode,
    errorMessage: item.errorMessage,
    attemptCount: item.attemptCount,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}

export function exportViewOf(record: ExportRecord): ExportRecordView {
  return {
    id: record.id,
    projectId: record.projectId,
    revision: record.revision,
    ...(record.output ? { output: record.output } : {}),
    createdAt: record.createdAt,
    createdByUserId: record.createdByUserId,
    summary: record.summary,
    snapshot: record.snapshot,
    items: record.items.map(exportItemViewOf),
  }
}

function relationOf(record: HandoffRecord, projectId: string): HandoffView['relation'] | null {
  const source = record.sourceProjectId === projectId
  const target = record.targetProjectId === projectId
  if (source && target) return 'both'
  if (source) return 'source'
  if (target) return 'target'
  return null
}

export function handoffViewOf(record: HandoffRecord, projectId: string): HandoffView {
  const relation = relationOf(record, projectId)
  if (!relation) throw new Error('工程交接与当前工程无关')
  return {
    id: record.id,
    sourceKind: record.sourceKind,
    sourceId: record.sourceId,
    sourceVersion: record.sourceVersion,
    sourceTitle: record.sourceTitle,
    sourceProjectId: record.sourceProjectId,
    sourceAsset: record.sourceAsset,
    targetProjectId: record.targetProjectId,
    targetProjectName: record.targetProjectName,
    metadata: record.metadata,
    createdAt: record.createdAt,
    createdByUserId: record.createdByUserId,
    relation,
  }
}

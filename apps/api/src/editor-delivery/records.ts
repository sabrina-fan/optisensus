import type { EditorAssetRef, EditorRevisionSummary, EditorSnapshot } from '../editor/types.js'
import type {
  ExportItemKind,
  ExportItemRecord,
  ExportItemStatus,
  ExportRecord,
  HandoffMetadata,
  HandoffRecord,
} from './types.js'

type Row = Record<string, unknown>

function missing(field: string): never {
  throw new Error(`工程交接记录缺少 ${field}`)
}

function objectOf(value: unknown, field: string): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return missing(field)
}

function textOf(row: Row, field: string): string {
  const value = row[field]
  if (typeof value !== 'string' || value.length === 0) missing(field)
  return value as string
}

function textOrNull(row: Row, field: string): string | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  return typeof value === 'string' ? value : missing(field)
}

function intOf(row: Row, field: string): number {
  const value = row[field]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) missing(field)
  return value as number
}

function isoOf(value: unknown, field: string): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return missing(field)
}

function bigintOrNull(row: Row, field: string): number | null {
  const value = row[field]
  if (value === null || value === undefined) return null
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  return missing(field)
}

function assetOf(value: unknown): EditorAssetRef {
  const raw = objectOf(value, 'sourceAssetJson')
  if (
    typeof raw.assetId !== 'string' ||
    typeof raw.versionId !== 'string' ||
    typeof raw.name !== 'string' ||
    (raw.kind !== 'image' && raw.kind !== 'video') ||
    typeof raw.contentType !== 'string' ||
    typeof raw.fileName !== 'string' ||
    typeof raw.sha256 !== 'string' ||
    typeof raw.byteSize !== 'number'
  ) {
    return missing('sourceAssetJson')
  }
  return raw as unknown as EditorAssetRef
}

function metadataOf(value: unknown): HandoffMetadata {
  const raw = objectOf(value, 'metadataJson')
  if (raw.module !== 'auto-edit' && raw.module !== 'book-draft') missing('metadataJson')
  const metadata: HandoffMetadata = { module: raw.module }
  if (raw.book !== undefined) {
    const book = objectOf(raw.book, 'metadataJson.book')
    if (
      typeof book.bookId !== 'string' ||
      typeof book.title !== 'string' ||
      typeof book.version !== 'number' ||
      typeof book.pageCount !== 'number' ||
      typeof book.coverPage !== 'number'
    ) {
      missing('metadataJson.book')
    }
    metadata.book = {
      bookId: book.bookId,
      title: book.title,
      version: book.version,
      pageCount: book.pageCount,
      coverPage: book.coverPage,
    }
  }
  readBookTiming(raw, metadata)
  return metadata
}

export function handoffRecord(row: Row): HandoffRecord {
  const sourceKind = textOf(row, 'sourceKind')
  if (sourceKind !== 'auto-edit' && sourceKind !== 'book-draft') missing('sourceKind')
  const workbench = textOf(row, 'workbench')
  if (workbench !== 'cy') missing('workbench')
  const sourceAsset = assetOf(row.sourceAssetJson)
  if (sourceAsset.assetId !== textOf(row, 'sourceAssetId')) missing('sourceAssetId')
  if (sourceAsset.versionId !== textOf(row, 'sourceVersionId')) missing('sourceVersionId')
  return {
    id: textOf(row, 'id'),
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench,
    sourceKind,
    sourceId: textOf(row, 'sourceId'),
    sourceVersion: intOf(row, 'sourceVersion'),
    sourceTitle: textOf(row, 'sourceTitle'),
    sourceProjectId: textOf(row, 'sourceProjectId'),
    sourceAsset,
    targetProjectId: textOf(row, 'targetProjectId'),
    targetProjectName: textOf(row, 'targetProjectName'),
    metadata: metadataOf(row.metadataJson),
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoOf(row.createdAt, 'createdAt'),
  }
}

export function handoffRow(record: HandoffRecord): Row {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    sourceKind: record.sourceKind,
    sourceId: record.sourceId,
    sourceVersion: record.sourceVersion,
    sourceTitle: record.sourceTitle,
    sourceProjectId: record.sourceProjectId,
    sourceAssetId: record.sourceAsset.assetId,
    sourceVersionId: record.sourceAsset.versionId,
    sourceFileName: record.sourceAsset.fileName,
    sourceAssetJson: record.sourceAsset,
    targetProjectId: record.targetProjectId,
    targetProjectName: record.targetProjectName,
    metadataJson: record.metadata,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

export function exportItemRecord(row: Row): ExportItemRecord {
  const kind = textOf(row, 'kind')
  if (kind !== 'video' && kind !== 'subtitle' && kind !== 'project') missing('kind')
  const status = textOf(row, 'status')
  if (status !== 'pending' && status !== 'ready' && status !== 'failed') missing('status')
  const workbench = textOf(row, 'workbench')
  if (workbench !== 'cy') missing('workbench')
  return {
    id: textOf(row, 'id'),
    exportId: textOf(row, 'exportId'),
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench,
    projectId: textOf(row, 'projectId'),
    kind: kind as ExportItemKind,
    status: status as ExportItemStatus,
    fileName: textOf(row, 'fileName'),
    contentType: textOf(row, 'contentType'),
    byteSize: bigintOrNull(row, 'byteSize'),
    sha256: textOrNull(row, 'sha256'),
    platformVersionId: textOrNull(row, 'platformVersionId'),
    errorCode: textOrNull(row, 'errorCode'),
    errorMessage: textOrNull(row, 'errorMessage'),
    attemptCount: intOf(row, 'attemptCount'),
    createdAt: isoOf(row.createdAt, 'createdAt'),
    updatedAt: isoOf(row.updatedAt, 'updatedAt'),
  }
}

export function exportItemRow(record: ExportItemRecord): Row {
  return {
    id: record.id,
    exportId: record.exportId,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    kind: record.kind,
    status: record.status,
    fileName: record.fileName,
    contentType: record.contentType,
    byteSize: record.byteSize === null ? null : BigInt(record.byteSize),
    sha256: record.sha256,
    platformVersionId: record.platformVersionId,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    attemptCount: record.attemptCount,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
  }
}

function readOutput(value: unknown) {
  const output = objectOf(value, 'videoOutput')
  const resolution = textOf(output, 'resolution')
  if (resolution !== '720p' && resolution !== '1080p') missing('resolution')
  return { resolution, width: intOf(output, 'width'), height: intOf(output, 'height') } as const
}

export function exportRecord(row: Row, items: readonly Row[]): ExportRecord {
  const workbench = textOf(row, 'workbench')
  if (workbench !== 'cy') missing('workbench')
  const { videoOutput, ...data } = objectOf(row.snapshotJson, 'snapshotJson')
  const snapshot = data as unknown as EditorSnapshot
  const summary = objectOf(row.summaryJson, 'summaryJson') as unknown as EditorRevisionSummary
  return {
    id: textOf(row, 'id'),
    workspaceId: textOf(row, 'workspaceId'),
    ownerNamespace: textOf(row, 'ownerNamespace'),
    workbench,
    projectId: textOf(row, 'projectId'),
    revision: intOf(row, 'revision'),
    snapshot,
    ...(videoOutput === undefined ? {} : { output: readOutput(videoOutput) }),
    summary,
    createdByUserId: textOf(row, 'createdByUserId'),
    createdAt: isoOf(row.createdAt, 'createdAt'),
    items: items.map(exportItemRecord).sort(byKindOrder),
  }
}

export function exportRow(record: Omit<ExportRecord, 'items'>): Row {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    projectId: record.projectId,
    revision: record.revision,
    snapshotJson: record.output ? { ...record.snapshot, videoOutput: record.output } : record.snapshot,
    summaryJson: record.summary,
    createdByUserId: record.createdByUserId,
    createdAt: new Date(record.createdAt),
  }
}

const KIND_ORDER: Readonly<Record<ExportItemKind, number>> = { video: 0, subtitle: 1, project: 2 }

function byKindOrder(left: ExportItemRecord, right: ExportItemRecord): number {
  return KIND_ORDER[left.kind] - KIND_ORDER[right.kind]
}

function readBookTiming(raw: Row, metadata: HandoffMetadata) {
  if (raw.bookShotEnds !== undefined) {
    if (
      raw.module !== 'book-draft' ||
      !Array.isArray(raw.bookShotEnds) ||
      !raw.bookShotEnds.every((end: unknown): end is number => Number.isSafeInteger(end))
    )
      missing('metadataJson.bookShotEnds')
    metadata.bookShotEnds = raw.bookShotEnds
  }
}

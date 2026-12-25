import { numberValue, text, type Row } from './jm-store-segment-records.js'
import type { CropRegion, JmReferenceRole, JmReferenceStatus, TrimRange } from './jm/reference-policy.js'
import type {
  JmAppearanceBudgetView,
  JmAppearanceCopyRecord,
  JmReferenceHistoryEntry,
  JmReferenceProcessedRecord,
  JmReferenceScope,
  JmReferenceSourceRecord,
  JmReferenceUploadRecord,
  JmReferenceView,
  JmTaskReferenceRecord,
  JmWardrobeExtractionRecord,
} from './jm/reference-types.js'
import type { JmWorkbench } from './jm/types.js'
import type { JmProjectScope } from './jm-store-scope-types.js'

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  throw new Error('JM 参考素材数字损坏')
}

function asRow(raw: unknown, message: string): Row {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(message)
  return raw as Row
}

function nullableText(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  throw new Error(`JM 参考素材字段 ${key} 损坏`)
}

function dateValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  throw new Error('JM 参考素材时间损坏')
}

function sourceFromRow(raw: unknown): JmReferenceSourceRecord {
  const row = asRow(raw, 'JM 参考素材来源损坏')
  const kind = row.kind === 'attach' ? 'attach' : 'upload'
  return {
    kind,
    platformVersionId: text(row, 'platform_version_id'),
    sha256: text(row, 'sha256'),
    byteSize: numberValue(row, 'byte_size'),
    contentType: text(row, 'content_type'),
    fileName: text(row, 'file_name'),
    width: nullableNumber(row.width),
    height: nullableNumber(row.height),
  }
}

function processedFromRow(raw: unknown): JmReferenceProcessedRecord {
  const row = asRow(raw, 'JM 参考素材处理版本损坏')
  const cropRaw = row.crop
  const trimRaw = row.trim
  const audio = row.audio
  if (audio !== null && audio !== undefined && typeof audio !== 'boolean') {
    throw new Error('JM 参考素材音轨损坏')
  }
  const version = row.version
  if (typeof version !== 'string') throw new Error('JM 参考素材处理版本号损坏')
  return {
    kind: row.kind === 'video' ? 'video' : 'image',
    platformVersionId: text(row, 'platform_version_id'),
    sha256: text(row, 'sha256'),
    byteSize: numberValue(row, 'byte_size'),
    contentType: text(row, 'content_type'),
    fileName: text(row, 'file_name'),
    width: nullableNumber(row.width),
    height: nullableNumber(row.height),
    holderId: text(row, 'holder_id'),
    audio: audio ?? null,
    version,
    crop: (cropRaw ?? null) as CropRegion | null,
    trim: (trimRaw ?? null) as TrimRange | null,
  }
}

export function sourceToRow(source: JmReferenceSourceRecord): Row {
  return {
    kind: source.kind,
    platform_version_id: source.platformVersionId,
    sha256: source.sha256,
    byte_size: source.byteSize,
    content_type: source.contentType,
    file_name: source.fileName,
    width: source.width,
    height: source.height,
  }
}

export function processedToRow(processed: JmReferenceProcessedRecord): Row {
  return {
    kind: processed.kind,
    platform_version_id: processed.platformVersionId,
    sha256: processed.sha256,
    byte_size: processed.byteSize,
    content_type: processed.contentType,
    file_name: processed.fileName,
    width: processed.width,
    height: processed.height,
    holder_id: processed.holderId,
    audio: processed.audio,
    version: processed.version,
    crop: processed.crop,
    trim: processed.trim,
  }
}

function historyEventOf(value: unknown): JmReferenceHistoryEntry['event'] {
  if (value !== 'bound' && value !== 'replaced' && value !== 'removed' && value !== 'copied_from') {
    throw new Error('JM 参考素材历史事件损坏')
  }
  return value
}

function staleSegmentIndexesOf(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.map((value) => {
    if (typeof value !== 'number') throw new Error('JM 参考素材失效分段损坏')
    return value
  })
}

function historyOptionalsFromRow(entry: Row): Partial<JmReferenceHistoryEntry> {
  const result: Partial<JmReferenceHistoryEntry> = {}
  if (entry.previous_revision !== undefined && entry.previous_revision !== null) {
    result.previousRevision = numberValue(entry, 'previous_revision')
  }
  const staleSegmentIndexes = staleSegmentIndexesOf(entry.stale_segment_indexes)
  if (staleSegmentIndexes !== undefined) result.staleSegmentIndexes = staleSegmentIndexes
  if (typeof entry.source_task_id === 'string') result.sourceTaskId = entry.source_task_id
  if (entry.source_revision !== undefined && entry.source_revision !== null) {
    result.sourceRevision = numberValue(entry, 'source_revision')
  }
  return result
}

function historyEntryFromRow(entryRaw: unknown): JmReferenceHistoryEntry {
  const entry = asRow(entryRaw, 'JM 参考素材历史条目损坏')
  const event = historyEventOf(entry.event)
  return {
    event,
    revision: numberValue(entry, 'revision'),
    platformVersionId: text(entry, 'platform_version_id'),
    at: text(entry, 'at'),
    ...historyOptionalsFromRow(entry),
  }
}

function historyFromRow(raw: unknown): JmReferenceHistoryEntry[] {
  if (!Array.isArray(raw)) throw new Error('JM 参考素材历史损坏')
  return raw.map(historyEntryFromRow)
}

export function historyToRow(history: readonly JmReferenceHistoryEntry[]): Row[] {
  return history.map((entry) => ({
    event: entry.event,
    revision: entry.revision,
    platform_version_id: entry.platformVersionId,
    at: entry.at,
    ...(entry.previousRevision === undefined ? {} : { previous_revision: entry.previousRevision }),
    ...(entry.staleSegmentIndexes === undefined
      ? {}
      : { stale_segment_indexes: [...entry.staleSegmentIndexes] }),
    ...(entry.sourceTaskId === undefined ? {} : { source_task_id: entry.sourceTaskId }),
    ...(entry.sourceRevision === undefined ? {} : { source_revision: entry.sourceRevision }),
  }))
}

function viewFromRow(raw: unknown): JmReferenceView {
  const row = asRow(raw, 'JM 参考素材视图损坏')
  const role = text(row, 'role')
  if (role !== 'person' && role !== 'product' && role !== 'wardrobe') {
    throw new Error('JM 参考素材角色损坏')
  }
  const status = text(row, 'status') === 'removed' ? 'removed' : 'active'
  const processed = processedFromRow(row.processed)
  const { holderId: _holderId, ...processedView } = processed
  return {
    role,
    revision: numberValue(row, 'revision'),
    status,
    source: sourceFromRow(row.source),
    processed: processedView,
    history: historyFromRow(row.history),
  }
}

export function toReferenceRecord(row: Row): JmTaskReferenceRecord {
  const role = text(row, 'role')
  if (role !== 'person' && role !== 'product' && role !== 'wardrobe') {
    throw new Error('JM 参考素材角色损坏')
  }
  const status = text(row, 'status')
  if (status !== 'active' && status !== 'removed') throw new Error('JM 参考素材状态损坏')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    role: role as JmReferenceRole,
    revision: numberValue(row, 'revision'),
    status: status as JmReferenceStatus,
    source: sourceFromRow(row.source),
    processed: processedFromRow(row.processed),
    history: historyFromRow(row.history),
    createdByUserId: text(row, 'createdByUserId'),
    updatedByUserId: text(row, 'updatedByUserId'),
    createdAt: dateValue(row.createdAt),
    updatedAt: dateValue(row.updatedAt),
  }
}

export function toUploadRecord(row: Row): JmReferenceUploadRecord {
  const role = text(row, 'role')
  if (role !== 'person' && role !== 'product' && role !== 'wardrobe') {
    throw new Error('JM 参考上传角色损坏')
  }
  const status = text(row, 'status')
  if (status !== 'pending' && status !== 'registered') throw new Error('JM 参考上传状态损坏')
  return {
    id: text(row, 'id'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    role,
    fileName: text(row, 'fileName'),
    contentType: text(row, 'contentType'),
    byteSize: numberValue(row, 'byteSize'),
    status,
    platformVersionId: nullableText(row, 'platformVersionId'),
    sha256: nullableText(row, 'sha256'),
    createdByUserId: text(row, 'createdByUserId'),
    createdAt: dateValue(row.createdAt),
    updatedAt: dateValue(row.updatedAt),
  }
}

export function toWardrobeRecord(row: Row): JmWardrobeExtractionRecord {
  return {
    id: text(row, 'id'),
    cacheKey: text(row, 'cacheKey'),
    taskId: text(row, 'taskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    userId: text(row, 'userId'),
    sourceVersionId: text(row, 'sourceVersionId'),
    sourceSha256: text(row, 'sourceSha256'),
    cropVersion: text(row, 'cropVersion'),
    cropRegion: asRow(row.cropRegion, 'JM 首段上衣裁切区域损坏') as CropRegion,
    platformVersionId: text(row, 'platformVersionId'),
    holderId: text(row, 'holderId'),
    imageSha256: text(row, 'imageSha256'),
    byteSize: numberValue(row, 'byteSize'),
    width: numberValue(row, 'width'),
    height: numberValue(row, 'height'),
    quality: asRow(row.quality, 'JM 首段上衣质量损坏') as Record<string, unknown>,
    executionId: text(row, 'executionId'),
    extractedAt: dateValue(row.extractedAt),
    createdAt: dateValue(row.createdAt),
    updatedAt: dateValue(row.updatedAt),
  }
}

function copyViewOf(raw: unknown): JmReferenceView[] {
  if (!Array.isArray(raw)) return []
  return raw.map((entry) => viewFromRow(entry))
}

export function toCopyRecord(row: Row): JmAppearanceCopyRecord {
  const budget = asRow(row.budget, 'JM 换装复制预算损坏') as JmAppearanceBudgetView
  const segmentMap = Array.isArray(row.segmentMap)
    ? (row.segmentMap as JmAppearanceCopyRecord['segmentMap'])
    : []
  return {
    id: text(row, 'id'),
    sourceTaskId: text(row, 'sourceTaskId'),
    targetTaskId: text(row, 'targetTaskId'),
    workspaceId: text(row, 'workspaceId'),
    ownerNamespace: text(row, 'ownerNamespace'),
    workbench: 'jm',
    projectId: text(row, 'projectId'),
    createdByUserId: text(row, 'createdByUserId'),
    sourceReferences: copyViewOf(row.sourceReferences),
    targetReferences: copyViewOf(row.targetReferences),
    promptHistory: Array.isArray(row.promptHistory) ? (row.promptHistory as Record<string, unknown>[]) : [],
    budget,
    segmentMap,
    createdAt: dateValue(row.createdAt),
    updatedAt: dateValue(row.updatedAt),
  }
}

export function referenceMatchesVersion(record: JmTaskReferenceRecord, versionId: string): boolean {
  return record.source.platformVersionId === versionId || record.processed.platformVersionId === versionId
}

export function projectScopeOf(scope: JmReferenceScope): JmProjectScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench as JmWorkbench,
    projectId: scope.projectId,
  }
}

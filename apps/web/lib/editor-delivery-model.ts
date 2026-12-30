import { parseEditorState } from './editor-model.ts'
import type {
  DeliveryExport,
  ExportResolution,
  DeliveryExportItem,
  DeliveryExportItemKind,
  DeliveryExportItemStatus,
  DeliverySourceKind,
  HandoffBook,
  HandoffForm,
  HandoffMetadata,
  HandoffPayload,
  HandoffRelation,
  HandoffResult,
  HandoffView,
} from './editor-delivery-types.ts'
import type { EditorAssetRef, EditorRevisionSummary, EditorSnapshot } from './editor-types.ts'

type RecordValue = Record<string, unknown>

function recordOf(value: unknown, field: string): RecordValue {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as RecordValue
  }
  throw new Error(`工程交接响应异常：${field}`)
}

function arrayOf(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`工程交接响应异常：${field}`)
  return value
}

function textOf(record: RecordValue, field: string): string {
  const value = record[field]
  if (typeof value !== 'string') throw new Error(`工程交接响应异常：${field}`)
  return value
}

function nullableTextOf(record: RecordValue, field: string): string | null {
  const value = record[field]
  if (value === null) return null
  if (typeof value !== 'string') throw new Error(`工程交接响应异常：${field}`)
  return value
}

function nullableIntOf(record: RecordValue, field: string): number | null {
  const value = record[field]
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`工程交接响应异常：${field}`)
  }
  return value
}

function intOf(record: RecordValue, field: string): number {
  const value = record[field]
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`工程交接响应异常：${field}`)
  }
  return value
}

function boolOf(record: RecordValue, field: string): boolean {
  const value = record[field]
  if (typeof value !== 'boolean') throw new Error(`工程交接响应异常：${field}`)
  return value
}

function sourceKindOf(value: unknown): DeliverySourceKind {
  if (value === 'auto-edit' || value === 'book-draft') return value
  throw new Error('工程交接响应异常：sourceKind')
}

function exportItemKindOf(value: unknown): DeliveryExportItemKind {
  if (value === 'video' || value === 'subtitle' || value === 'project') return value
  throw new Error('工程交接响应异常：kind')
}

function exportItemStatusOf(value: unknown): DeliveryExportItemStatus {
  if (value === 'pending' || value === 'ready' || value === 'failed') return value
  throw new Error('工程交接响应异常：status')
}

function relationOf(value: unknown): HandoffRelation {
  if (value === 'source' || value === 'target' || value === 'both') return value
  throw new Error('工程交接响应异常：relation')
}

function assetOf(value: unknown): EditorAssetRef {
  const raw = recordOf(value, 'sourceAsset')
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
    throw new Error('工程交接响应异常：sourceAsset')
  }
  return raw as unknown as EditorAssetRef
}

function bookOf(value: unknown): HandoffBook {
  const raw = recordOf(value, 'metadata.book')
  return {
    bookId: textOf(raw, 'bookId'),
    title: textOf(raw, 'title'),
    version: intOf(raw, 'version'),
    pageCount: intOf(raw, 'pageCount'),
    coverPage: intOf(raw, 'coverPage'),
  }
}

function validBookEnds(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((end, index) => Number.isSafeInteger(end) && end > (index ? value[index - 1] : 0))
  )
}

function metadataOf(value: unknown, sourceKind: DeliverySourceKind): HandoffMetadata {
  const raw = recordOf(value, 'metadata')
  if (sourceKindOf(raw.module) !== sourceKind) throw new Error('工程交接响应异常：metadata.module')
  const ends = raw.bookShotEnds
  const timed = sourceKind === 'book-draft' && validBookEnds(ends)
  return {
    module: sourceKind,
    ...(timed ? { bookShotEnds: ends } : {}),
    ...(raw.book === undefined ? {} : { book: bookOf(raw.book) }),
  }
}

function handoffOf(value: unknown): HandoffView {
  const raw = recordOf(value, 'handoff')
  const sourceKind = sourceKindOf(raw.sourceKind)
  return {
    id: textOf(raw, 'id'),
    sourceKind,
    sourceId: textOf(raw, 'sourceId'),
    sourceVersion: intOf(raw, 'sourceVersion'),
    sourceTitle: textOf(raw, 'sourceTitle'),
    sourceProjectId: textOf(raw, 'sourceProjectId'),
    sourceAsset: assetOf(raw.sourceAsset),
    targetProjectId: textOf(raw, 'targetProjectId'),
    targetProjectName: textOf(raw, 'targetProjectName'),
    metadata: metadataOf(raw.metadata, sourceKind),
    createdAt: textOf(raw, 'createdAt'),
    createdByUserId: textOf(raw, 'createdByUserId'),
    relation: relationOf(raw.relation),
  }
}

export function parseHandoffResult(payload: RecordValue): HandoffResult {
  if (payload.status !== 'ok') throw new Error('工程交接响应异常')
  const handoff = handoffOf(payload.handoff)
  const projectRaw = recordOf(payload.project, 'project')
  const project = {
    id: textOf(projectRaw, 'id'),
    name: textOf(projectRaw, 'name'),
    canWrite: boolOf(projectRaw, 'canWrite'),
  }
  const editor = parseEditorState({ status: 'ok', editor: payload.editor })
  if (project.id !== handoff.targetProjectId) throw new Error('工程交接响应异常：project')
  return { reused: boolOf(payload, 'reused'), handoff, project, editor }
}

export function parseHandoffList(payload: RecordValue): {
  projectId: string
  handoffs: HandoffView[]
} {
  if (payload.status !== 'ok') throw new Error('交接记录响应异常')
  return {
    projectId: textOf(payload, 'projectId'),
    handoffs: arrayOf(payload.handoffs, 'handoffs').map(handoffOf),
  }
}

function summaryOf(value: unknown): EditorRevisionSummary {
  const raw = recordOf(value, 'summary')
  const summary = raw as unknown as EditorRevisionSummary
  if (
    typeof summary.revision !== 'number' ||
    typeof summary.description !== 'string' ||
    typeof summary.subtitleCount !== 'number' ||
    typeof summary.replacementCount !== 'number'
  ) {
    throw new Error('导出记录响应异常：summary')
  }
  return summary
}

function snapshotOf(value: unknown): EditorSnapshot {
  const raw = recordOf(value, 'snapshot')
  const snapshot = raw as unknown as EditorSnapshot
  if (!Array.isArray(snapshot.replacements) || !Array.isArray(snapshot.subtitles)) {
    throw new Error('导出记录响应异常：snapshot')
  }
  return snapshot
}

function exportItemOf(value: unknown): DeliveryExportItem {
  const raw = recordOf(value, 'exportItem')
  return {
    id: textOf(raw, 'id'),
    kind: exportItemKindOf(raw.kind),
    status: exportItemStatusOf(raw.status),
    fileName: textOf(raw, 'fileName'),
    contentType: textOf(raw, 'contentType'),
    byteSize: nullableIntOf(raw, 'byteSize'),
    sha256: nullableTextOf(raw, 'sha256'),
    platformVersionId: nullableTextOf(raw, 'platformVersionId'),
    errorCode: nullableTextOf(raw, 'errorCode'),
    errorMessage: nullableTextOf(raw, 'errorMessage'),
    attemptCount: intOf(raw, 'attemptCount'),
    createdAt: textOf(raw, 'createdAt'),
    updatedAt: textOf(raw, 'updatedAt'),
  }
}

export function deliverySize(source: EditorSnapshot['source'], resolution: ExportResolution) {
  const [short, long] = resolution === '720p' ? ([720, 1280] as const) : ([1080, 1920] as const)
  if (source.width === source.height) return { width: short, height: short }
  return source.width > source.height ? { width: long, height: short } : { width: short, height: long }
}

function videoOutputOf(value: unknown, source: EditorSnapshot['source']) {
  const output = recordOf(value, 'output')
  const resolution = textOf(output, 'resolution')
  if (resolution !== '720p' && resolution !== '1080p') throw new Error('成片规格异常')
  const { width, height } = deliverySize(source, resolution)
  if (output.width !== width || output.height !== height) throw new Error('成片规格与工程画幅不一致')
  return { resolution, width, height } as const
}

function exportOf(value: unknown): DeliveryExport {
  const raw = recordOf(value, 'export')
  const snapshot = snapshotOf(raw.snapshot)
  return {
    id: textOf(raw, 'id'),
    projectId: textOf(raw, 'projectId'),
    revision: intOf(raw, 'revision'),
    ...(raw.output === undefined ? {} : { output: videoOutputOf(raw.output, snapshot.source) }),
    createdAt: textOf(raw, 'createdAt'),
    createdByUserId: textOf(raw, 'createdByUserId'),
    summary: summaryOf(raw.summary),
    snapshot,
    items: arrayOf(raw.items, 'items').map(exportItemOf),
  }
}

export function parseExport(payload: RecordValue): DeliveryExport {
  if (payload.status !== 'ok') throw new Error('导出记录响应异常')
  return exportOf(payload.export)
}

export function parseExportList(payload: RecordValue): DeliveryExport[] {
  if (payload.status !== 'ok') throw new Error('导出历史响应异常')
  return arrayOf(payload.exports, 'exports').map(exportOf)
}

export function parseRetryResult(payload: RecordValue): {
  item: DeliveryExportItem
  export: DeliveryExport
} {
  if (payload.status !== 'ok') throw new Error('导出重试响应异常')
  return { item: exportItemOf(payload.item), export: exportOf(payload.export) }
}

export function deliverySourceKindLabel(kind: DeliverySourceKind): string {
  return kind === 'auto-edit' ? '自动剪辑' : '图书草稿'
}

export function deliveryExportKindLabel(kind: DeliveryExportItemKind): string {
  if (kind === 'video') return '成片 MP4'
  if (kind === 'subtitle') return '字幕 SRT'
  return '工程 ZIP'
}

export function deliveryExportStatusLabel(status: DeliveryExportItemStatus): string {
  if (status === 'ready') return '已就绪'
  if (status === 'failed') return '失败'
  return '等待中'
}

export function handoffRelationLabel(relation: HandoffRelation): string {
  if (relation === 'source') return '来源工程'
  if (relation === 'target') return '交接工程'
  return '来源与交接'
}

export function formatByteSize(bytes: number | null): string {
  if (bytes === null) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function bookSummaryOf(book: HandoffBook): string {
  return `图书《${book.title}》· 编号 ${book.bookId} · 版本 ${book.version} · ${book.pageCount} 页 · 封面第 ${book.coverPage} 页`
}

export function projectEditorHref(workspaceId: string, projectId: string): string {
  return `/workbench/cy/projects/${encodeURIComponent(projectId)}/editor?workspaceId=${encodeURIComponent(workspaceId)}`
}

export function defaultHandoffForm(projectName: string): HandoffForm {
  return {
    sourceKind: 'auto-edit',
    sourceId: '',
    sourceVersion: 1,
    sourceTitle: projectName,
    sourceAssetId: '',
    bookId: '',
    projectName: '',
    width: 1080,
    height: 1920,
    fps: 30,
    frameCount: 60,
    initialSubtitle: '',
  }
}

function initialSubtitlesOf(form: HandoffForm): HandoffPayload['subtitles'] {
  const text = form.initialSubtitle.trim()
  if (text.length === 0) return []
  const end = Math.min(form.frameCount, Math.max(1, Math.round(form.fps)))
  return [{ fromFrame: 0, toFrame: end, text }]
}

export function handoffPayloadOf(
  form: HandoffForm,
  asset: { id: string; versionId: string },
): HandoffPayload {
  const sourceTitle = form.sourceTitle.trim() || form.sourceId.trim()
  const projectName = form.projectName.trim()
  const bookId = form.bookId.trim()
  return {
    sourceKind: form.sourceKind,
    sourceId: form.sourceId.trim(),
    sourceVersion: form.sourceVersion,
    sourceTitle,
    sourceAsset: { assetId: asset.id, versionId: asset.versionId },
    width: form.width,
    height: form.height,
    fps: form.fps,
    frameCount: form.frameCount,
    subtitles: initialSubtitlesOf(form),
    ...(form.sourceKind === 'book-draft' ? { bookId } : {}),
    ...(projectName.length === 0 ? {} : { projectName }),
  }
}

export function extractDownloadName(disposition: string | null, fallback: string): string {
  if (disposition === null) return fallback
  const match = /filename="([A-Za-z0-9._-]{1,128})"/u.exec(disposition)
  return match?.[1] ?? fallback
}

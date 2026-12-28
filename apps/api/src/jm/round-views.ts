import { requestMoney } from './money-views.ts'
import { taskMoney } from './money.ts'
import type { JmBudgetRequestRecord, JmPromptHistoryEntry, JmSegment, JmTaskMediaRecord } from './types.js'
import type { JmTaskReferenceRecord } from './reference-types.js'
import type {
  JmRoundDownloadView,
  JmRoundHistoryView,
  JmRoundOutputView,
  JmRoundSegmentView,
  JmTaskRoundRecord,
} from './round-types.js'

type Row = Record<string, unknown>

export type SafeTaskMediaView = {
  file_name: string
  content_type: string
  byte_size: number
  sha256: string
  source_library_name: string
  source_library_revision: number
}

export type SafePromptHistoryView = {
  version: number
  segmentIndex: number
  previousOverride: string | null
  previousPrompt: string | null
  nextOverride: string | null
  reason: string
  at: string
}

export type SafeReferenceView = {
  role: string
  revision: number
  status: string
  kind: string
  file_name: string
  content_type: string
  byte_size: number
  sha256: string
  width: number | null
  height: number | null
  audio: boolean | null
  version: string
  crop: unknown
  trim: unknown
  source: {
    kind: string
    file_name: string
    content_type: string
    byte_size: number
    sha256: string
    width: number | null
    height: number | null
  }
  history: Record<string, unknown>[]
}

export type SafeBudgetRequestView = {
  segment_index: number
  duration_sec: number
  resolution: string
  aspect_ratio: string
  mode: string
  status: string
  estimated_amount: number
  reserved_amount: number
  settled_amount: number
  reversed_amount: number
  measured_quantity: number | null
  created_at: string
  settled_at: string | null
  released_at: string | null
}

function textValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function fileValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function safeRoundSegment(segment: Row, position: number): JmRoundSegmentView {
  const index =
    typeof segment.index === 'number' && Number.isInteger(segment.index) ? segment.index : position + 1
  return {
    index,
    text: textValue(segment.text),
    duration: numberValue(segment.duration),
    status: textValue(segment.status, 'draft'),
    cost: numberValue(segment.cost),
    file: fileValue(segment.file),
  }
}

export function safeRoundSegments(segments: unknown): JmRoundSegmentView[] {
  if (!Array.isArray(segments)) return []
  return segments.map((item, position) =>
    safeRoundSegment(typeof item === 'object' && item !== null ? (item as Row) : {}, position),
  )
}

function outputViewOf(output: JmTaskRoundRecord['output']): JmRoundOutputView | null {
  if (output === null) return null
  return {
    composition_id: output.composition_id,
    version_number: output.version_number,
    file_name: output.file_name,
    content_type: output.content_type,
    byte_size: output.byte_size,
    sha256: output.sha256,
    created_at: output.created_at,
  }
}

function downloadsOf(record: JmTaskRoundRecord, segments: JmRoundSegmentView[]): JmRoundDownloadView[] {
  const downloads: JmRoundDownloadView[] = []
  if (record.output !== null) {
    downloads.push({ kind: 'full_video', label: '下载完整视频', file_name: record.output.file_name })
  }
  downloads.push({ kind: 'record', label: '下载文案与生成记录' })
  for (const segment of segments) {
    downloads.push({
      kind: 'segment',
      label: `第${segment.index}段`,
      segment_index: segment.index,
      ...(segment.file === null ? {} : { file_name: segment.file }),
    })
  }
  return downloads
}

export function roundHistoryView(record: JmTaskRoundRecord): JmRoundHistoryView {
  const segments = safeRoundSegments(record.snapshot.segments)
  return {
    round_number: record.roundNumber,
    round_key: record.roundKey,
    name: record.name,
    status: record.status,
    archived_at: record.archivedAt,
    budget: record.budget,
    ...taskMoney(record),
    spent: record.spent,
    authorized: record.authorized,
    output: outputViewOf(record.output),
    segments,
    downloads: downloadsOf(record, segments),
  }
}

export function safeTaskMedia(media: JmTaskMediaRecord): SafeTaskMediaView {
  return {
    file_name: media.fileName,
    content_type: media.contentType,
    byte_size: media.byteSize,
    sha256: media.sha256,
    source_library_name: media.sourceLibraryName,
    source_library_revision: media.sourceLibraryRevision,
  }
}

export function safePromptHistory(history: readonly JmPromptHistoryEntry[]): SafePromptHistoryView[] {
  return history.map((entry) => ({
    version: entry.version,
    segmentIndex: entry.segmentIndex,
    previousOverride: entry.previousOverride,
    previousPrompt: entry.previousPrompt,
    nextOverride: entry.nextOverride,
    reason: entry.reason,
    at: entry.at,
  }))
}

function safeHistoryEntry(entry: Record<string, unknown>): Record<string, unknown> {
  return {
    event: entry.event,
    revision: entry.revision,
    at: entry.at,
    ...(entry.previousRevision === undefined ? {} : { previousRevision: entry.previousRevision }),
    ...(entry.staleSegmentIndexes === undefined ? {} : { staleSegmentIndexes: entry.staleSegmentIndexes }),
    ...(entry.sourceTaskId === undefined ? {} : { sourceTaskId: entry.sourceTaskId }),
    ...(entry.sourceRevision === undefined ? {} : { sourceRevision: entry.sourceRevision }),
  }
}

export function safeReference(reference: JmTaskReferenceRecord): SafeReferenceView {
  const processed = reference.processed
  const source = reference.source
  return {
    role: reference.role,
    revision: reference.revision,
    status: reference.status,
    kind: processed.kind,
    file_name: processed.fileName,
    content_type: processed.contentType,
    byte_size: processed.byteSize,
    sha256: processed.sha256,
    width: processed.width,
    height: processed.height,
    audio: processed.audio,
    version: processed.version,
    crop: processed.crop,
    trim: processed.trim,
    source: {
      kind: source.kind,
      file_name: source.fileName,
      content_type: source.contentType,
      byte_size: source.byteSize,
      sha256: source.sha256,
      width: source.width,
      height: source.height,
    },
    history: reference.history.map((entry) => safeHistoryEntry(entry as unknown as Record<string, unknown>)),
  }
}

export function safeBudgetRequests(requests: readonly JmBudgetRequestRecord[]): SafeBudgetRequestView[] {
  return requests.map((entry) => ({
    segment_index: entry.segmentIndex,
    duration_sec: entry.durationSec,
    resolution: entry.resolution,
    aspect_ratio: entry.aspectRatio,
    mode: entry.mode,
    status: entry.status,
    estimated_amount: entry.estimatedAmount,
    ...requestMoney(entry),
    reserved_amount: entry.reservedAmount,
    settled_amount: entry.settledAmount,
    reversed_amount: entry.reversedAmount,
    measured_quantity: entry.measuredQuantity,
    created_at: entry.createdAt,
    settled_at: entry.settledAt,
    released_at: entry.releasedAt,
  }))
}

export function safeSegmentSnapshot(segments: readonly JmSegment[]): Row[] {
  return segments.map((segment, position) => {
    const raw = segment as Row
    const safe = { ...safeRoundSegment(raw, position) } as Row
    if (typeof raw.prompt === 'string') safe.prompt = raw.prompt
    if (typeof raw.prompt_override === 'string' || raw.prompt_override === null) {
      safe.prompt_override = raw.prompt_override
    }
    return safe
  })
}

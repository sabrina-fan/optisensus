import { asRecord, type JsonRecord } from './identity-client.ts'
import { isNonNegativeInt, isPositiveInt } from './narration-parse-primitives.ts'
import {
  MEDIA_KINDS,
  oneOf,
  parseCrop,
  parseIndexList,
  parseList,
  parseNonEmptyTextFields,
  parseNullableBoolean,
  parseNullablePositiveInt,
  parseNullableText,
  parseReferenceRole,
  parseTrim,
} from './jm-reference-parse-primitives.ts'
import type {
  ReferenceHistoryEntry,
  ReferenceHistoryEvent,
  ReferenceProcessed,
  ReferenceRole,
  ReferenceSource,
  ReferenceState,
  ReferenceStatus,
  ReferenceView,
} from './jm-reference-types.ts'

const HISTORY_EVENTS: readonly ReferenceHistoryEvent[] = ['bound', 'replaced', 'removed', 'copied_from']
const STATUS_VALUES: readonly ReferenceStatus[] = ['active', 'removed']
const SOURCE_KINDS = ['upload', 'attach'] as const
const SOURCE_TEXT_FIELDS = [
  ['platform_version_id', 128],
  ['sha256', 128],
  ['content_type', 128],
  ['file_name', 255],
] as const
const PROCESSED_TEXT_FIELDS = [
  ['platform_version_id', 128],
  ['sha256', 128],
  ['content_type', 128],
  ['file_name', 255],
  ['version', 128],
] as const
const HISTORY_TEXT_FIELDS = [
  ['platform_version_id', 128],
  ['at', 64],
] as const

function parseSource(value: unknown): ReferenceSource | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const kind = oneOf(SOURCE_KINDS, record.kind)
  const text = parseNonEmptyTextFields(record, SOURCE_TEXT_FIELDS)
  const byteSize = record.byte_size
  if (!kind || !text || !isNonNegativeInt(byteSize)) return undefined
  const width = parseNullablePositiveInt(record.width)
  const height = parseNullablePositiveInt(record.height)
  if (width === undefined || height === undefined) return undefined
  return {
    kind,
    platformVersionId: text.platform_version_id,
    sha256: text.sha256,
    byteSize,
    contentType: text.content_type,
    fileName: text.file_name,
    width,
    height,
  }
}

function parseProcessedExtras(record: JsonRecord) {
  const width = parseNullablePositiveInt(record.width)
  const height = parseNullablePositiveInt(record.height)
  if (width === undefined || height === undefined) return undefined
  const audio = parseNullableBoolean(record.audio)
  const crop = parseCrop(record.crop)
  const trim = parseTrim(record.trim)
  if (audio === undefined || crop === undefined || trim === undefined) return undefined
  return { width, height, audio, crop, trim }
}

function parseProcessed(value: unknown): ReferenceProcessed | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const kind = oneOf(MEDIA_KINDS, record.kind)
  const text = parseNonEmptyTextFields(record, PROCESSED_TEXT_FIELDS)
  const byteSize = record.byte_size
  if (!kind || !text || !isNonNegativeInt(byteSize)) return undefined
  const extras = parseProcessedExtras(record)
  if (!extras) return undefined
  return {
    kind,
    platformVersionId: text.platform_version_id,
    sha256: text.sha256,
    byteSize,
    contentType: text.content_type,
    fileName: text.file_name,
    width: extras.width,
    height: extras.height,
    audio: extras.audio,
    version: text.version,
    crop: extras.crop,
    trim: extras.trim,
  }
}

function optionalNullableText(value: unknown, max: number): string | null | undefined {
  return value === undefined ? null : parseNullableText(value, max)
}

function optionalPositiveInt(value: unknown): number | null | undefined {
  return value === undefined ? null : parseNullablePositiveInt(value)
}

function optionalIndexList(value: unknown): number[] | undefined {
  if (value === undefined || value === null) return []
  return parseIndexList(value)
}

function parseHistoryRequired(
  record: JsonRecord,
): { event: ReferenceHistoryEvent; revision: number; platformVersionId: string; at: string } | undefined {
  const event = oneOf(HISTORY_EVENTS, record.event)
  const text = parseNonEmptyTextFields(record, HISTORY_TEXT_FIELDS)
  const revision = record.revision
  if (!event || !text || !isPositiveInt(revision)) return undefined
  return { event, revision, platformVersionId: text.platform_version_id, at: text.at }
}

function parseHistoryOptional(record: JsonRecord) {
  const previousRevision = optionalPositiveInt(record.previous_revision)
  const staleSegmentIndexes = optionalIndexList(record.stale_segment_indexes)
  const sourceTaskId = optionalNullableText(record.source_task_id, 200)
  const sourceRevision = optionalPositiveInt(record.source_revision)
  if (
    previousRevision === undefined ||
    staleSegmentIndexes === undefined ||
    sourceTaskId === undefined ||
    sourceRevision === undefined
  ) {
    return undefined
  }
  return { previousRevision, staleSegmentIndexes, sourceTaskId, sourceRevision }
}

function parseHistoryEntry(value: unknown): ReferenceHistoryEntry | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const required = parseHistoryRequired(record)
  const optional = parseHistoryOptional(record)
  if (!required || !optional) return undefined
  return { ...required, ...optional }
}

function parseReferenceViewHeader(
  record: JsonRecord,
): { role: ReferenceRole; status: ReferenceStatus; revision: number; history: unknown[] } | undefined {
  const role = parseReferenceRole(record.role)
  const status = oneOf(STATUS_VALUES, record.status)
  const revision = record.revision
  const history = record.history
  if (!role || !status || !isPositiveInt(revision) || !Array.isArray(history)) return undefined
  return { role, status, revision, history }
}

export function parseReferenceView(value: unknown): ReferenceView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const header = parseReferenceViewHeader(record)
  if (!header) return undefined
  const source = parseSource(record.source)
  const processed = parseProcessed(record.processed)
  if (!source || !processed) return undefined
  const history = parseList(header.history, parseHistoryEntry)
  if (!history) return undefined
  return {
    role: header.role,
    revision: header.revision,
    status: header.status,
    source,
    processed,
    history,
  }
}

function parseNullableReference(value: unknown): ReferenceView | null | undefined {
  return value === null ? null : parseReferenceView(value)
}

export function parseReferenceList(value: unknown): ReferenceView[] | undefined {
  return parseList(value, parseReferenceView)
}

function optionalSceneReference(value: unknown, role: 'location' | 'scene_image') {
  const view = parseNullableReference(value ?? null)
  return view && view.role !== role ? undefined : view
}

export function parseReferenceMap(value: unknown): ReferenceState['references'] | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const person = parseNullableReference(record.person)
  const product = parseNullableReference(record.product)
  const wardrobe = parseNullableReference(record.wardrobe)
  if (person === undefined || product === undefined || wardrobe === undefined) return undefined
  const location = optionalSceneReference(record.location, 'location')
  if (location === undefined) return undefined
  const scene_image = optionalSceneReference(record.scene_image, 'scene_image')
  if (scene_image === undefined) return undefined
  if ([person, product, wardrobe].some((view) => view?.role === 'location' || view?.role === 'scene_image'))
    return undefined
  return { person, product, location, wardrobe, scene_image }
}

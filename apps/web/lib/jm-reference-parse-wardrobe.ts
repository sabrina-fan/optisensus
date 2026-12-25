import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isPositiveInt,
} from './narration-parse-primitives.ts'
import {
  parseBooleanFields,
  parseCrop,
  parseIndexListFields,
  parseList,
  parseNonEmptyTextFields,
  parseNonNegativeIntFields,
  parseNullableText,
  parsePositiveIntFields,
  parseTextFields,
} from './jm-reference-parse-primitives.ts'
import type {
  FirstSegmentWardrobe,
  WardrobeExtraction,
  WardrobeExtractionResult,
  WardrobeQuality,
  WardrobeSource,
  WardrobeUsage,
} from './jm-reference-types.ts'

const WARDROBE_SOURCE_TEXT_FIELDS = [
  ['platform_version_id', 128],
  ['file_name', 255],
  ['content_type', 128],
  ['sha256', 128],
  ['bound_at', 64],
] as const
const EXTRACTION_TEXT_FIELDS = [
  ['id', 128],
  ['cache_key', 256],
  ['source_version_id', 128],
  ['source_sha256', 128],
  ['crop_version', 128],
  ['platform_version_id', 128],
  ['image_sha256', 128],
  ['execution_id', 128],
  ['extracted_at', 64],
] as const
const USAGE_TEXT_FIELDS = [
  ['outfit_mode', 64],
  ['outfit_custom', 1000],
] as const
const USAGE_BOOL_FIELDS = ['same_outfit', 'uses_first_segment_wardrobe', 'stale'] as const
const WARDROBE_BOOL_FIELDS = ['enabled', 'ready', 'stale'] as const
const EXTRACTION_INDEX_FIELDS = [
  'used_segment_indexes',
  'frozen_affected_indexes',
  'stale_segment_indexes',
  'unchanged_segment_indexes',
] as const

function parseWardrobeSource(value: unknown): WardrobeSource | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const text = parseNonEmptyTextFields(record, WARDROBE_SOURCE_TEXT_FIELDS)
  const size = parseNonNegativeIntFields(record, ['byte_size'] as const)
  const dims = parsePositiveIntFields(record, ['width', 'height'] as const)
  if (!text || !size || !dims) return undefined
  return {
    platformVersionId: text.platform_version_id,
    fileName: text.file_name,
    contentType: text.content_type,
    byteSize: size.byte_size,
    sha256: text.sha256,
    width: dims.width,
    height: dims.height,
    boundAt: text.bound_at,
  }
}

function parseQuality(value: unknown): WardrobeQuality | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const dims = parsePositiveIntFields(record, [
    'frame_width',
    'frame_height',
    'output_width',
    'output_height',
  ] as const)
  const scale = record.scale
  if (!dims || !isFiniteNumber(scale) || scale <= 0) return undefined
  return {
    frameWidth: dims.frame_width,
    frameHeight: dims.frame_height,
    outputWidth: dims.output_width,
    outputHeight: dims.output_height,
    scale,
  }
}

function parseExtraction(value: unknown): WardrobeExtraction | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const text = parseNonEmptyTextFields(record, EXTRACTION_TEXT_FIELDS)
  const size = parseNonNegativeIntFields(record, ['byte_size'] as const)
  const dims = parsePositiveIntFields(record, ['width', 'height'] as const)
  const cropRegion = parseCrop(record.crop_region)
  const quality = parseQuality(record.quality)
  if (!text || !size || !dims || !cropRegion || !quality) return undefined
  return {
    id: text.id,
    cacheKey: text.cache_key,
    sourceVersionId: text.source_version_id,
    sourceSha256: text.source_sha256,
    cropVersion: text.crop_version,
    cropRegion,
    platformVersionId: text.platform_version_id,
    imageSha256: text.image_sha256,
    byteSize: size.byte_size,
    width: dims.width,
    height: dims.height,
    executionId: text.execution_id,
    extractedAt: text.extracted_at,
    quality,
  }
}

function parseNullableExtraction(value: unknown): WardrobeExtraction | null | undefined {
  return value === null ? null : parseExtraction(value)
}

function parseUsage(value: unknown): WardrobeUsage | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const text = parseTextFields(record, USAGE_TEXT_FIELDS)
  const bools = parseBooleanFields(record, USAGE_BOOL_FIELDS)
  const index = record.index
  const outfitKey = record.outfit_key
  if (!text || !bools || !isNonNegativeInt(index) || !isNonEmptyText(outfitKey, 1024)) return undefined
  const staleReason = parseNullableText(record.stale_reason, 128)
  const extractionId = parseNullableText(record.extraction_id, 128)
  if (staleReason === undefined || extractionId === undefined) return undefined
  return {
    index,
    outfitMode: text.outfit_mode,
    outfitCustom: text.outfit_custom,
    outfitKey,
    sameOutfit: bools.same_outfit,
    usesFirstSegmentWardrobe: bools.uses_first_segment_wardrobe,
    stale: bools.stale,
    staleReason,
    extractionId,
  }
}

export function parseFirstSegmentWardrobe(value: unknown): FirstSegmentWardrobe | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const bools = parseBooleanFields(record, WARDROBE_BOOL_FIELDS)
  const staleReason = parseNullableText(record.stale_reason, 128)
  const source = parseWardrobeSource(record.source)
  const extraction = parseNullableExtraction(record.extraction)
  const usages = parseList(record.usages, parseUsage)
  if (
    !bools ||
    staleReason === undefined ||
    source === undefined ||
    extraction === undefined ||
    usages === undefined
  ) {
    return undefined
  }
  return {
    enabled: bools.enabled,
    ready: bools.ready,
    stale: bools.stale,
    staleReason,
    source,
    extraction,
    usages,
  }
}

function parseExtractionHeader(
  body: JsonRecord,
): { taskId: string; taskVersion: number; cacheHit: boolean } | undefined {
  const taskId = body.task_id
  const taskVersion = body.task_version
  const cacheHit = body.cache_hit
  if (
    body.status !== 'ok' ||
    !isNonEmptyText(taskId, 128) ||
    !isPositiveInt(taskVersion) ||
    typeof cacheHit !== 'boolean'
  ) {
    return undefined
  }
  return { taskId, taskVersion, cacheHit }
}

export function parseWardrobeExtractionEnvelope(payload: unknown): WardrobeExtractionResult | undefined {
  const body = asRecord(payload)
  if (!body) return undefined
  const header = parseExtractionHeader(body)
  if (!header) return undefined
  const extraction = parseExtraction(body.extraction)
  const firstSegmentWardrobe = parseFirstSegmentWardrobe(body.first_segment_wardrobe)
  const indexes = parseIndexListFields(body, EXTRACTION_INDEX_FIELDS)
  if (!extraction || !firstSegmentWardrobe || !indexes) return undefined
  return {
    taskId: header.taskId,
    taskVersion: header.taskVersion,
    cacheHit: header.cacheHit,
    extraction,
    firstSegmentWardrobe,
    usedSegmentIndexes: indexes.used_segment_indexes,
    frozenAffectedIndexes: indexes.frozen_affected_indexes,
    staleSegmentIndexes: indexes.stale_segment_indexes,
    unchangedSegmentIndexes: indexes.unchanged_segment_indexes,
  }
}

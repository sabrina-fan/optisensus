import { asRecord } from './identity-client.ts'
import { currentReadGrant } from './jm-read-grant.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isNonNegativeNumber,
  isPositiveInt,
  isText,
} from './narration-parse-primitives.ts'
import type {
  JmApiLimitComparison,
  JmFirstSegmentCompleteResult,
  JmFirstSegmentUpload,
  JmPromptHistoryEntry,
  JmPromptSegment,
  JmReadGrant,
  JmShootingMode,
  JmTailFrameEvent,
  JmTailFrameResult,
  JmTailFrameView,
  JmTask,
  JmTaskPrompts,
} from './narration-types.ts'

export const JM_PROMPT_BUDGET = 14_500

export function countUtf16Units(text: string): number {
  let count = 0
  for (let index = 0; index < text.length; index += 1) count += 1
  return count
}

export function parseShootingMode(value: unknown): JmShootingMode | undefined {
  if (value === undefined) return 'tripod'
  return value === 'tripod' || value === 'selfie' ? value : undefined
}

function hasSourceFields(record: Record<string, unknown>): boolean {
  return (
    isNonEmptyText(record.file_name, 255) &&
    isNonEmptyText(record.content_type, 128) &&
    isNonNegativeInt(record.byte_size) &&
    isNonEmptyText(record.sha256, 128) &&
    isPositiveInt(record.width) &&
    isPositiveInt(record.height) &&
    isNonEmptyText(record.bound_at, 64)
  )
}

function parseTailSource(value: unknown): JmTailFrameView['source'] | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record || !hasSourceFields(record)) return undefined
  return {
    file_name: record.file_name as string,
    content_type: record.content_type as string,
    byte_size: record.byte_size as number,
    sha256: record.sha256 as string,
    width: record.width as number,
    height: record.height as number,
    bound_at: record.bound_at as string,
  }
}

function hasCacheIdentity(record: Record<string, unknown>): boolean {
  return (
    record.content_type === 'image/png' &&
    isNonNegativeInt(record.byte_size) &&
    isNonEmptyText(record.image_sha256, 128) &&
    isNonEmptyText(record.source_sha256, 128)
  )
}

function hasCacheGeometry(record: Record<string, unknown>): boolean {
  return (
    isPositiveInt(record.width) &&
    isPositiveInt(record.height) &&
    isNonEmptyText(record.extracted_at, 64) &&
    isFiniteNumber(record.actual_pts) &&
    isPositiveInt(record.time_base_numerator) &&
    isPositiveInt(record.time_base_denominator)
  )
}

function parseTailCache(value: unknown): JmTailFrameView['cache'] | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record || !hasCacheIdentity(record) || !hasCacheGeometry(record)) return undefined
  return {
    content_type: 'image/png',
    byte_size: record.byte_size as number,
    image_sha256: record.image_sha256 as string,
    source_sha256: record.source_sha256 as string,
    width: record.width as number,
    height: record.height as number,
    extracted_at: record.extracted_at as string,
    actual_pts: record.actual_pts as number,
    time_base_numerator: record.time_base_numerator as number,
    time_base_denominator: record.time_base_denominator as number,
  }
}

function parseTailEvents(value: unknown): JmTailFrameEvent[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.filter((item): item is JmTailFrameEvent => asRecord(item) !== undefined)
}

export function parseTailFrameView(value: unknown): JmTailFrameView | null | undefined {
  if (value === undefined || value === null) return null
  const record = asRecord(value)
  if (!record || typeof record.cache_ready !== 'boolean') return undefined
  const source = parseTailSource(record.source)
  const cache = parseTailCache(record.cache)
  const history = parseTailEvents(record.history)
  if (source === undefined || cache === undefined || history === undefined) return undefined
  return {
    source,
    cache,
    cache_ready: record.cache_ready,
    invalidated_at: typeof record.invalidated_at === 'string' ? record.invalidated_at : null,
    invalidation_reason: typeof record.invalidation_reason === 'string' ? record.invalidation_reason : null,
    history,
  }
}

function hasPromptSegmentCore(record: Record<string, unknown>): boolean {
  return (
    isPositiveInt(record.index) &&
    isText(record.text, 200_000) &&
    isFiniteNumber(record.duration) &&
    isText(record.prompt, 50_000) &&
    isText(record.auto_prompt, 50_000)
  )
}

function hasPromptSegmentFlags(record: Record<string, unknown>): boolean {
  return (
    typeof record.is_custom === 'boolean' &&
    isNonNegativeInt(record.utf16_length) &&
    isNonNegativeInt(record.code_point_length) &&
    isFiniteNumber(record.remaining_utf16) &&
    typeof record.uses_first_segment_tail_frame === 'boolean' &&
    typeof record.editable === 'boolean'
  )
}

function parsePromptSegment(value: unknown): JmPromptSegment | undefined {
  const record = asRecord(value)
  if (!record || !hasPromptSegmentCore(record) || !hasPromptSegmentFlags(record)) return undefined
  return {
    index: record.index as number,
    text: record.text as string,
    duration: record.duration as number,
    speech_rate: isNonNegativeNumber(record.speech_rate) ? record.speech_rate : null,
    manual: record.manual === true,
    status: typeof record.status === 'string' ? record.status : 'draft',
    prompt: record.prompt as string,
    prompt_override: typeof record.prompt_override === 'string' ? record.prompt_override : null,
    auto_prompt: record.auto_prompt as string,
    is_custom: record.is_custom as boolean,
    utf16_length: record.utf16_length as number,
    code_point_length: record.code_point_length as number,
    remaining_utf16: record.remaining_utf16 as number,
    uses_first_segment_tail_frame: record.uses_first_segment_tail_frame as boolean,
    editable: record.editable as boolean,
  }
}

function parsePromptSegmentsList(value: unknown): JmPromptSegment[] | undefined {
  if (!Array.isArray(value)) return undefined
  const segments: JmPromptSegment[] = []
  for (const entry of value) {
    const parsed = parsePromptSegment(entry)
    if (!parsed) return undefined
    segments.push(parsed)
  }
  return segments
}

function hasPromptMeta(body: Record<string, unknown>): boolean {
  return (
    Array.isArray(body.prompt_history) && isText(body.wardrobe, 4000) && isText(body.effective_wardrobe, 4000)
  )
}

export function parsePromptsEnvelope(
  payload: unknown,
  parseTask: (value: unknown) => JmTask | undefined,
): JmTaskPrompts | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const task = parseTask(body.task)
  const shootingMode = parseShootingMode(body.shooting_mode)
  const tailFrame = parseTailFrameView(body.tail_frame)
  const limits = asRecord(body.limits)
  const segments = parsePromptSegmentsList(body.segments)
  if (!task || !shootingMode || !tailFrame || !limits || !segments || !hasPromptMeta(body)) return undefined
  return {
    task,
    segments,
    shooting_mode: shootingMode,
    wardrobe: body.wardrobe as string,
    effective_wardrobe: body.effective_wardrobe as string,
    limits: limits as unknown as JmApiLimitComparison,
    tail_frame: tailFrame,
    prompt_history: body.prompt_history as JmPromptHistoryEntry[],
  }
}

export function parseTailFrameResultEnvelope(
  payload: unknown,
  parseTask: (value: unknown) => JmTask | undefined,
): JmTailFrameResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || typeof body.cache_hit !== 'boolean') return undefined
  const task = parseTask(body.task)
  const tailFrame = parseTailFrameView(body.tail_frame)
  if (!task || !tailFrame) return undefined
  return { task, tail_frame: tailFrame, cache_hit: body.cache_hit }
}

function parseUploadGrant(value: unknown): JmFirstSegmentUpload['uploadGrant'] {
  const grant = asRecord(value)
  if (
    !grant ||
    !isNonEmptyText(grant.url, 2048) ||
    !isNonEmptyText(grant.method, 16) ||
    !isNonEmptyText(grant.expiresAt, 64)
  ) {
    return undefined
  }
  return { url: grant.url, method: grant.method, expiresAt: grant.expiresAt }
}

function hasUploadFields(upload: Record<string, unknown>): boolean {
  return (
    isNonEmptyText(upload.uploadId, 128) &&
    isNonEmptyText(upload.fileName, 255) &&
    isNonEmptyText(upload.contentType, 128) &&
    isPositiveInt(upload.byteSize) &&
    isPositiveInt(upload.partSizeBytes) &&
    isPositiveInt(upload.partCount)
  )
}

export function parseFirstSegmentUploadEnvelope(payload: unknown): JmFirstSegmentUpload | undefined {
  const body = asRecord(payload)
  const upload = body?.status === 'ok' ? asRecord(body.upload) : undefined
  if (!upload || !hasUploadFields(upload)) return undefined
  const uploadGrant = parseUploadGrant(upload.uploadGrant)
  return {
    uploadId: upload.uploadId as string,
    status: typeof upload.status === 'string' ? upload.status : 'pending',
    fileName: upload.fileName as string,
    contentType: upload.contentType as string,
    byteSize: upload.byteSize as number,
    partSizeBytes: upload.partSizeBytes as number,
    partCount: upload.partCount as number,
    ...(uploadGrant ? { uploadGrant } : {}),
  }
}

export function parseFirstSegmentCompleteEnvelope(
  payload: unknown,
  parseTask: (value: unknown) => JmTask | undefined,
): JmFirstSegmentCompleteResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || typeof body.cache_invalidated !== 'boolean') return undefined
  const task = parseTask(body.task)
  const tailFrame = parseTailFrameView(body.tail_frame)
  if (!task || !tailFrame) return undefined
  return { task, tail_frame: tailFrame, cache_invalidated: body.cache_invalidated }
}

function hasReadGrantFields(grant: Record<string, unknown>) {
  return (
    isNonEmptyText(grant.url, 2048) &&
    isNonEmptyText(grant.method, 16) &&
    isNonEmptyText(grant.expiresAt, 64) &&
    isNonEmptyText(grant.versionId, 128)
  )
}

function isReadGrantPurpose(value: unknown): value is JmReadGrant['purpose'] {
  return value === 'preview' || value === 'transfer'
}

function parseReadGrant(value: unknown): JmReadGrant | undefined {
  const grant = asRecord(value)
  if (!grant || !hasReadGrantFields(grant) || !isReadGrantPurpose(grant.purpose)) return undefined
  return {
    url: grant.url as string,
    method: grant.method as string,
    expiresAt: grant.expiresAt as string,
    purpose: grant.purpose,
    versionId: grant.versionId as string,
  }
}

export function parseReadGrantEnvelope(
  payload: unknown,
  purpose: 'preview' | 'transfer' = 'preview',
): JmReadGrant | undefined {
  const body = asRecord(payload)
  const grant = body?.status === 'ok' ? parseReadGrant(body.grant) : undefined
  return grant ? currentReadGrant<JmReadGrant>(grant, purpose) : undefined
}

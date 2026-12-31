import { asRecord, type JsonRecord } from './identity-client.ts'
import type {
  JmBenchmark,
  JmBenchmarkUploadGrant,
  JmBenchmarkUploadTicket,
  JmPunctuationChange,
  JmPunctuationPreview,
  JmReadGrant,
  JmTranscribeModel,
  JmTranscriptionBackup,
  JmTranscriptionError,
  JmTranscriptionProgress,
  JmTranscriptionProgressStage,
  JmTranscriptionSegment,
  JmTranscriptionState,
  JmTranscriptionStatus,
  JmTranscriptionTimelineSummary,
  JmTranscriptionView,
} from './jm-transcription-types.ts'

const transcriptionStatuses: readonly JmTranscriptionStatus[] = [
  'queued',
  'normalizing',
  'transcribing',
  'saving',
  'succeeded',
  'failed',
  'cancelled',
]

const progressStages: readonly JmTranscriptionProgressStage[] = [
  'queued',
  'extracting',
  'loading',
  'decoding',
  'saving',
  'complete',
  'failed',
]

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isNonNegativeNumber(value)
}

function isNullableNonEmptyText(value: unknown): value is string | null {
  return value === null || isNonEmptyText(value)
}

function listOf<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined) return undefined
    result.push(parsed)
  }
  return result
}

function textList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every(isText)) return undefined
  return value as string[]
}

function parseStatus(value: unknown): JmTranscriptionStatus | undefined {
  return transcriptionStatuses.find((status) => status === value)
}

function parseProgressStage(value: unknown): JmTranscriptionProgressStage | undefined {
  return progressStages.find((stage) => stage === value)
}

function parseTranscribeModel(value: unknown): JmTranscribeModel | undefined {
  return value === 'small' || value === 'medium' ? value : undefined
}

function parseBenchmark(value: unknown): JmBenchmark | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const durationSeconds = record.durationSeconds ?? null
  if (durationSeconds !== null && (!isFiniteNumber(durationSeconds) || durationSeconds <= 0)) return undefined
  if (
    !isNonEmptyText(record.fileName) ||
    !isNonEmptyText(record.contentType) ||
    !isPositiveInt(record.byteSize) ||
    !isNonEmptyText(record.sha256) ||
    !isNonEmptyText(record.createdAt) ||
    !isNonEmptyText(record.updatedAt)
  ) {
    return undefined
  }
  return {
    durationSeconds,
    fileName: record.fileName,
    contentType: record.contentType,
    byteSize: record.byteSize,
    sha256: record.sha256,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function parseNullableBenchmark(value: unknown): JmBenchmark | null | undefined {
  return value === null ? null : parseBenchmark(value)
}

function parseProgressTimes(record: JsonRecord) {
  const { startedAt, stageStartedAt, advancedAt, updatedAt } = record
  if (
    !isNonEmptyText(startedAt) ||
    !isNonEmptyText(stageStartedAt) ||
    !isNonEmptyText(advancedAt) ||
    !isNonEmptyText(updatedAt)
  ) {
    return undefined
  }
  return { startedAt, stageStartedAt, advancedAt, updatedAt }
}

function parseProgressMetrics(record: JsonRecord) {
  const { message, processedSeconds, totalSeconds, percent } = record
  if (
    !isText(message) ||
    !isNonNegativeNumber(processedSeconds) ||
    !isNullableNumber(totalSeconds) ||
    !isNullableNumber(percent)
  ) {
    return undefined
  }
  return { message, processedSeconds, totalSeconds, percent }
}

function parseProgress(value: unknown): JmTranscriptionProgress | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const stage = parseProgressStage(record.stage)
  const times = parseProgressTimes(record)
  const metrics = parseProgressMetrics(record)
  if (stage === undefined || times === undefined || metrics === undefined) return undefined
  return { stage, ...times, ...metrics }
}

function parseNullableProgress(value: unknown): JmTranscriptionProgress | null | undefined {
  return value === null ? null : parseProgress(value)
}

function parseSegmentIndices(record: JsonRecord) {
  const { index, beginMs, endMs } = record
  const reasons = textList(record.reasons)
  const uncertainWords = textList(record.uncertainWords)
  if (
    !isNonNegativeInt(index) ||
    !isNullableNumber(beginMs) ||
    !isNullableNumber(endMs) ||
    reasons === undefined ||
    uncertainWords === undefined
  ) {
    return undefined
  }
  return { index, beginMs, endMs, reasons, uncertainWords }
}

function parseSegmentText(record: JsonRecord) {
  const { text, rawText, needsReview, timingGap, timingReason } = record
  if (
    !isText(text) ||
    !isText(rawText) ||
    typeof needsReview !== 'boolean' ||
    typeof timingGap !== 'boolean' ||
    !isNullableNonEmptyText(timingReason)
  ) {
    return undefined
  }
  return { text, rawText, needsReview, timingGap, timingReason }
}

function parseSegment(value: unknown): JmTranscriptionSegment | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const indices = parseSegmentIndices(record)
  const text = parseSegmentText(record)
  if (indices === undefined || text === undefined) return undefined
  return { ...indices, ...text }
}

function parseChange(value: unknown): JmPunctuationChange | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (
    !isNonNegativeInt(record.position) ||
    !isText(record.from) ||
    !isText(record.to) ||
    !isNullableNumber(record.startMs) ||
    !isNullableNumber(record.endMs) ||
    !isText(record.reason)
  ) {
    return undefined
  }
  return {
    position: record.position,
    from: record.from,
    to: record.to,
    startMs: record.startMs,
    endMs: record.endMs,
    reason: record.reason,
  }
}

function parseBackup(value: unknown): JmTranscriptionBackup | undefined {
  const record = asRecord(value)
  if (
    !record ||
    !isNonEmptyText(record.fileName) ||
    !isText(record.text) ||
    !isNonEmptyText(record.createdAt)
  ) {
    return undefined
  }
  return { fileName: record.fileName, text: record.text, createdAt: record.createdAt }
}

function parseTimelineSummary(value: unknown): JmTranscriptionTimelineSummary | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (
    !isNonEmptyText(record.schemaVersion) ||
    !isNonNegativeInt(record.sentenceCount) ||
    !isNonNegativeInt(record.wordCount) ||
    !isNonNegativeInt(record.gapCount) ||
    typeof record.repeatedLinesPreserved !== 'boolean'
  ) {
    return undefined
  }
  return {
    schemaVersion: record.schemaVersion,
    sentenceCount: record.sentenceCount,
    wordCount: record.wordCount,
    gapCount: record.gapCount,
    repeatedLinesPreserved: record.repeatedLinesPreserved,
  }
}

function parseError(value: unknown): JmTranscriptionError | undefined {
  const record = asRecord(value)
  if (!record || !isNonEmptyText(record.code) || !isText(record.message)) return undefined
  return { code: record.code, message: record.message }
}

function parseTranscriptionArrays(record: JsonRecord) {
  const segments = listOf(record.segments, parseSegment)
  const punctuationChanges = listOf(record.punctuationChanges, parseChange)
  const backups = listOf(record.backups, parseBackup)
  const parameters = asRecord(record.parameters)
  if (segments === undefined || punctuationChanges === undefined || backups === undefined || !parameters) {
    return undefined
  }
  return { segments, punctuationChanges, backups, parameters }
}

function parseTranscriptionNested(record: JsonRecord) {
  const progress = parseNullableProgress(record.progress)
  const timelineSummary =
    record.timelineSummary === null ? null : parseTimelineSummary(record.timelineSummary)
  const error = record.error === null ? null : parseError(record.error)
  if (progress === undefined || timelineSummary === undefined || error === undefined) return undefined
  return { progress, timelineSummary, error }
}

function parseTranscriptionTexts(record: JsonRecord) {
  const { transcriptionId, profileKey, originalText, rawText, beforePunctuation, completedAt } = record
  if (
    !isNullableNonEmptyText(transcriptionId) ||
    !isNullableNonEmptyText(profileKey) ||
    !isNullableNonEmptyText(originalText) ||
    !isNullableNonEmptyText(rawText) ||
    !isNullableNonEmptyText(beforePunctuation) ||
    !isNullableNonEmptyText(completedAt)
  ) {
    return undefined
  }
  return { transcriptionId, profileKey, originalText, rawText, beforePunctuation, completedAt }
}

function parseTranscriptionCounters(record: JsonRecord) {
  const { reviewCount, note, createdAt, updatedAt } = record
  if (
    !isNonNegativeInt(reviewCount) ||
    !isText(note) ||
    !isNonEmptyText(createdAt) ||
    !isNonEmptyText(updatedAt)
  ) {
    return undefined
  }
  return { reviewCount, note, createdAt, updatedAt }
}

function parseTranscriptionOptional(record: JsonRecord) {
  const arrays = parseTranscriptionArrays(record)
  const nested = parseTranscriptionNested(record)
  const texts = parseTranscriptionTexts(record)
  const counters = parseTranscriptionCounters(record)
  if (!arrays || !nested || !texts || !counters) return undefined
  return { ...texts, ...arrays, ...nested, ...counters }
}

function parseTranscription(value: unknown): JmTranscriptionView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const status = parseStatus(record.status)
  const transcribeModel = parseTranscribeModel(record.transcribeModel)
  if (status === undefined || transcribeModel === undefined || !isText(record.keywords)) {
    return undefined
  }
  const optional = parseTranscriptionOptional(record)
  return optional ? { status, transcribeModel, keywords: record.keywords, ...optional } : undefined
}

function parseNullableTranscription(value: unknown): JmTranscriptionView | null | undefined {
  return value === null ? null : parseTranscription(value)
}

function parseUploadGrant(value: unknown): JmBenchmarkUploadGrant | undefined {
  const record = asRecord(value)
  if (
    !record ||
    !isNonEmptyText(record.url) ||
    record.method !== 'PUT' ||
    !isNonEmptyText(record.expiresAt)
  ) {
    return undefined
  }
  return { url: record.url, method: record.method, expiresAt: record.expiresAt }
}

function parseUploadTicket(value: unknown): JmBenchmarkUploadTicket | undefined {
  const upload = asRecord(value)
  if (!upload) return undefined
  const grant = parseUploadGrant(upload.uploadGrant)
  if (
    !isNonEmptyText(upload.uploadId) ||
    !isNonEmptyText(upload.fileName) ||
    !isNonEmptyText(upload.contentType) ||
    !isPositiveInt(upload.byteSize) ||
    !isPositiveInt(upload.partSizeBytes) ||
    !isPositiveInt(upload.partCount) ||
    !grant
  ) {
    return undefined
  }
  return {
    uploadId: upload.uploadId,
    fileName: upload.fileName,
    contentType: upload.contentType,
    byteSize: upload.byteSize,
    partSizeBytes: upload.partSizeBytes,
    partCount: upload.partCount,
    uploadedParts: upload.uploadedParts,
    uploadGrant: grant,
  }
}

export function parseUploadTicketEnvelope(payload: unknown): JmBenchmarkUploadTicket | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseUploadTicket(body.upload)
}

export function parseBenchmarkCompleteEnvelope(payload: unknown): JmBenchmark | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseBenchmark(body.benchmark)
}

export function parseTranscriptionStateEnvelope(payload: unknown): JmTranscriptionState | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !Object.hasOwn(body, 'transcription')) return undefined
  const transcription = parseNullableTranscription(body.transcription)
  const benchmark = parseNullableBenchmark(body.benchmark)
  if (transcription === undefined || benchmark === undefined) return undefined
  return { transcription, benchmark }
}

export function parseTranscriptionEnvelope(payload: unknown): JmTranscriptionView | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseTranscription(body.transcription)
}

export function parseReadGrantEnvelope(payload: unknown): JmReadGrant | undefined {
  const body = asRecord(payload)
  const grant = asRecord(body?.grant)
  if (
    !body ||
    body.status !== 'ok' ||
    !grant ||
    !isNonEmptyText(grant.url) ||
    !isNonEmptyText(grant.method) ||
    !isNonEmptyText(grant.expiresAt) ||
    !isNonEmptyText(grant.purpose) ||
    !isNonEmptyText(grant.versionId)
  ) {
    return undefined
  }
  return {
    url: grant.url,
    method: grant.method,
    expiresAt: grant.expiresAt,
    purpose: grant.purpose,
    versionId: grant.versionId,
  }
}

export function parsePunctuationPreviewEnvelope(payload: unknown): JmPunctuationPreview | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  const changes = listOf(body.changes, parseChange)
  if (!isText(body.text) || typeof body.changed !== 'boolean' || !isText(body.note) || !changes) {
    return undefined
  }
  return { text: body.text, changed: body.changed, note: body.note, changes }
}

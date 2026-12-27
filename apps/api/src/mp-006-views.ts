import { isJsonValue, isRecord } from './mp-005-contract.ts'
import { MP006_UNPINNED_VERSION, MP006_PATTERNS, parseTranscriptionId } from './mp-006-contract.ts'

export { parseSynthesisResponse, type SpeechSynthesisView } from './mp-006-synthesis-views.ts'

type TimelineGapReason =
  | 'word_timestamps_missing'
  | 'missing_word_timing'
  | 'partial_word_timing'
  | 'invalid_word_timing'
  | 'missing_sentence_timing'
  | 'partial_sentence_timing'
  | 'invalid_sentence_timing'

type TimelineWord = {
  index: number
  text: string
  punctuation: string
  simplifiedText: string
  simplifiedPunctuation: string
  normalizedText: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: TimelineGapReason | null
  confidence: number | null
}

type TimelineSentence = {
  index: number
  text: string
  simplifiedText: string
  normalizedText: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: TimelineGapReason | null
  words: TimelineWord[]
}

type TimelineGap = {
  sentenceIndex: number
  wordIndex: number | null
  reason: TimelineGapReason
  text: string
}

type SpeechTimeline = {
  schemaVersion: '1.0'
  text: string
  simplifiedText: string
  normalizedText: string
  sentences: TimelineSentence[]
  timingGaps: TimelineGap[]
  sentenceCount: number
  wordCount: number
  gapCount: number
  repeatedLinesPreserved: true
}

export type SpeechNormalizedAudio = {
  versionId: string
  format: 'wav'
  contentType: 'audio/wav'
  sha256: string
  byteSize: number
  durationPts: number
  timeBaseNumerator: number
  timeBaseDenominator: number
}

type SpeechTranscriptionStatus = 'normalizing' | 'transcribing' | 'succeeded' | 'failed' | 'cancelled'

export type SpeechErrorView = { code: string; retryable: boolean }

export type SpeechSourceView = { objectVersion: string; sha256: string; byteSize: number }

export type SpeechNormalizationView = { format: 'wav'; sampleRate: number; channels: 1 | 2 }

export type SpeechTranscriptionView = {
  transcriptionId: string
  usageId: string | null
  status: SpeechTranscriptionStatus
  cancelRequested: boolean
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
  source: SpeechSourceView
  normalization: SpeechNormalizationView
  normalizedAudio: SpeechNormalizedAudio | null
  normalizationExecutionId: string | null
  modelInvocationId: string | null
  timeline: SpeechTimeline | null
  error: SpeechErrorView | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

const dateTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u

const gapReasons: readonly TimelineGapReason[] = [
  'word_timestamps_missing',
  'missing_word_timing',
  'partial_word_timing',
  'invalid_word_timing',
  'missing_sentence_timing',
  'partial_sentence_timing',
  'invalid_sentence_timing',
]

const statuses: readonly SpeechTranscriptionStatus[] = [
  'normalizing',
  'transcribing',
  'succeeded',
  'failed',
  'cancelled',
]

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function nonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function matches(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined
}

export function nonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : undefined
}

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

export function parseNullableNumber(value: unknown): number | null | undefined {
  if (value === null) return null
  return nonNegativeNumber(value)
}

export function parseDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !dateTimePattern.test(value)) return undefined
  return Number.isNaN(Date.parse(value)) ? undefined : value
}

export function parseNullableDate(value: unknown): string | null | undefined {
  if (value === null) return null
  return parseDate(value)
}

export function parseNullable<T>(
  value: unknown,
  parse: (raw: unknown) => T | undefined,
): T | null | undefined {
  if (value === null) return null
  return parse(value)
}

export function parseBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

export function defined<T extends Record<string, unknown>>(
  value: T,
): value is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(value).every((item) => item !== undefined)
}

export function parseList<T>(raw: unknown[], parse: (value: unknown) => T | undefined): T[] | undefined {
  const result: T[] = []
  for (const item of raw) {
    const parsed = parse(item)
    if (parsed === undefined) return undefined
    result.push(parsed)
  }
  return result
}

function parseGapReason(value: unknown): TimelineGapReason | undefined {
  return gapReasons.find((reason) => reason === value)
}

function parseNullableGapReason(value: unknown): TimelineGapReason | null | undefined {
  if (value === null) return null
  return parseGapReason(value)
}

function parseWord(value: unknown): TimelineWord | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    index: nonNegativeInt(value.index),
    text: text(value.text),
    punctuation: text(value.punctuation),
    simplifiedText: text(value.simplifiedText),
    simplifiedPunctuation: text(value.simplifiedPunctuation),
    normalizedText: text(value.normalizedText),
    beginMs: parseNullableNumber(value.beginMs),
    endMs: parseNullableNumber(value.endMs),
    timingGap: parseBoolean(value.timingGap),
    timingReason: parseNullableGapReason(value.timingReason),
    confidence: parseNullableNumber(value.confidence),
  }
  if (!defined(fields)) return undefined
  if (fields.confidence !== null && fields.confidence > 1) return undefined
  return fields
}

function parseSentence(value: unknown): TimelineSentence | undefined {
  if (!isRecord(value) || !Array.isArray(value.words)) return undefined
  const fields = {
    index: nonNegativeInt(value.index),
    text: text(value.text),
    simplifiedText: text(value.simplifiedText),
    normalizedText: text(value.normalizedText),
    beginMs: parseNullableNumber(value.beginMs),
    endMs: parseNullableNumber(value.endMs),
    timingGap: parseBoolean(value.timingGap),
    timingReason: parseNullableGapReason(value.timingReason),
  }
  if (!defined(fields)) return undefined
  const words = parseList(value.words, parseWord)
  if (words === undefined) return undefined
  return { ...fields, words }
}

function parseGap(value: unknown): TimelineGap | undefined {
  if (!isRecord(value)) return undefined
  const sentenceIndex = nonNegativeInt(value.sentenceIndex)
  const wordIndex = parseNullable(value.wordIndex, nonNegativeInt)
  const reason = parseGapReason(value.reason)
  const gapText = text(value.text)
  if (
    sentenceIndex === undefined ||
    wordIndex === undefined ||
    reason === undefined ||
    gapText === undefined
  ) {
    return undefined
  }
  return { sentenceIndex, wordIndex, reason, text: gapText }
}

function parseTimeline(value: unknown): SpeechTimeline | undefined {
  if (!isRecord(value) || value.schemaVersion !== '1.0' || value.repeatedLinesPreserved !== true) {
    return undefined
  }
  if (!Array.isArray(value.sentences) || !Array.isArray(value.timingGaps)) return undefined
  const fields = {
    text: text(value.text),
    simplifiedText: text(value.simplifiedText),
    normalizedText: text(value.normalizedText),
    sentenceCount: nonNegativeInt(value.sentenceCount),
    wordCount: nonNegativeInt(value.wordCount),
    gapCount: nonNegativeInt(value.gapCount),
  }
  if (!defined(fields)) return undefined
  const sentences = parseList(value.sentences, parseSentence)
  const timingGaps = parseList(value.timingGaps, parseGap)
  if (sentences === undefined || timingGaps === undefined) return undefined
  return {
    schemaVersion: '1.0',
    ...fields,
    sentences,
    timingGaps,
    repeatedLinesPreserved: true,
  }
}

export function parseNormalizedAudio(value: unknown): SpeechNormalizedAudio | undefined {
  if (!isRecord(value) || value.format !== 'wav' || value.contentType !== 'audio/wav') return undefined
  const versionId = nonEmptyText(value.versionId)
  const sha256 = matches(value.sha256, MP006_PATTERNS.sha256)
  const byteSize = positiveInt(value.byteSize)
  const durationPts = positiveInt(value.durationPts)
  const timeBaseNumerator = positiveInt(value.timeBaseNumerator)
  const timeBaseDenominator = positiveInt(value.timeBaseDenominator)
  if (
    versionId === undefined ||
    sha256 === undefined ||
    byteSize === undefined ||
    durationPts === undefined ||
    timeBaseNumerator === undefined ||
    timeBaseDenominator === undefined
  ) {
    return undefined
  }
  return {
    versionId,
    format: 'wav',
    contentType: 'audio/wav',
    sha256,
    byteSize,
    durationPts,
    timeBaseNumerator,
    timeBaseDenominator,
  }
}

export function parseError(value: unknown): SpeechErrorView | undefined {
  if (!isRecord(value)) return undefined
  const code = nonEmptyText(value.code)
  const retryable = parseBoolean(value.retryable)
  return code === undefined || retryable === undefined ? undefined : { code, retryable }
}

export function parseSourceView(value: unknown): SpeechSourceView | undefined {
  if (!isRecord(value)) return undefined
  const objectVersion = nonEmptyText(value.objectVersion)
  const sha256 = matches(value.sha256, MP006_PATTERNS.sha256)
  const byteSize = positiveInt(value.byteSize)
  if (objectVersion === undefined || sha256 === undefined || byteSize === undefined) return undefined
  return { objectVersion, sha256, byteSize }
}

export function parseNormalizationView(value: unknown): SpeechNormalizationView | undefined {
  if (!isRecord(value) || value.format !== 'wav') return undefined
  const sampleRate = positiveInt(value.sampleRate)
  const channels = value.channels === 1 || value.channels === 2 ? value.channels : undefined
  if (sampleRate === undefined || channels === undefined) return undefined
  return { format: 'wav', sampleRate, channels }
}

function parseStatus(value: unknown): SpeechTranscriptionStatus | undefined {
  return statuses.find((status) => status === value)
}

export function parseParameters(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) && isJsonValue(value) ? value : undefined
}

function parseTranscription(value: unknown): SpeechTranscriptionView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    transcriptionId: parseTranscriptionId(value.transcriptionId),
    usageId: parseNullable(value.usageId, (raw) => matches(raw, MP006_PATTERNS.usageId)),
    status: parseStatus(value.status),
    cancelRequested: parseBoolean(value.cancelRequested),
    purpose: matches(value.purpose, MP006_PATTERNS.purpose),
    profileKey: matches(value.profileKey, MP006_PATTERNS.profileKey),
    parameters: parseParameters(value.parameters),
    source: parseSourceView(value.source),
    normalization: parseNormalizationView(value.normalization),
    normalizedAudio: parseNullable(value.normalizedAudio, parseNormalizedAudio),
    normalizationExecutionId: parseNullable(value.normalizationExecutionId, nonEmptyText),
    modelInvocationId: parseNullable(value.modelInvocationId, nonEmptyText),
    timeline: parseNullable(value.timeline, parseTimeline),
    error: parseNullable(value.error, parseError),
    createdAt: parseDate(value.createdAt),
    updatedAt: parseDate(value.updatedAt),
    completedAt: parseNullableDate(value.completedAt),
  }
  return defined(fields) ? fields : undefined
}

export function parseTranscriptionResponse(payload: unknown): SpeechTranscriptionView | undefined {
  if (!isRecord(payload) || payload.contractVersion !== MP006_UNPINNED_VERSION) return undefined
  const traceId = matches(payload.traceId, MP006_PATTERNS.traceId)
  if (traceId === undefined) return undefined
  return parseTranscription(payload.transcription)
}

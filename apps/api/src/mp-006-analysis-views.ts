import {
  MP006_UNPINNED_VERSION,
  MP006_PATTERNS,
  hasExactKeys,
  isRecord,
  parseAnalysisId,
  parseAnalysisOptions,
  type SpeechAnalysisOptions,
} from './mp-006-contract.ts'
import {
  defined,
  matches,
  nonEmptyText,
  nonNegativeInt,
  parseBoolean,
  parseDate,
  parseError,
  parseList,
  parseNormalizationView,
  parseNullable,
  parseNullableDate,
  parseNullableNumber,
  parseNormalizedAudio,
  parseParameters,
  parseSourceView,
  positiveInt,
  type SpeechErrorView,
  type SpeechNormalizationView,
  type SpeechNormalizedAudio,
  type SpeechSourceView,
} from './mp-006-views.ts'

type SpeechAnalysisReviewReason =
  | 'no_valid_voice'
  | 'voice_evidence_mismatch'
  | 'insufficient_spoken_characters'
  | 'word_timing_incomplete'
  | 'speech_rate_out_of_range'

type SpeechAnalysisStatus = 'normalizing' | 'analyzing' | 'succeeded' | 'failed' | 'cancelled'

type EvidenceInterval = { beginMs: number; endMs: number }
type AudioOriginal = { formatName: string; sampleRate: number; channels: number; durationMs: number }
type AudioNormalized = { sampleRate: number; channels: 1 | 2; durationMs: number }
type EvidenceAudio = { original: AudioOriginal; normalized: AudioNormalized }
type SilenceEvidence = {
  noiseDb: number
  minDurationMs: number
  intervals: EvidenceInterval[]
  totalMs: number
}
type VoiceEvidence = { source: 'model'; intervals: EvidenceInterval[]; totalMs: number }
type LocalVoiceEvidence = {
  frameMs: number
  energyDb: number
  minVoiceMs: number
  minSilenceMs: number
  padMs: number
  intervals: EvidenceInterval[]
  totalMs: number
}
type VoiceComparison = {
  overlapMs: number
  cloudVoiceMs: number
  localVoiceMs: number
  consistent: boolean
}
type SpeechRateEvidence = {
  value: number | null
  spokenCharacters: number
  effectiveMs: number | null
  excludedPauseMs: number
  wordCount: number
  timedWordCount: number
}
type ReviewEvidence = { required: boolean; reasons: SpeechAnalysisReviewReason[] }

type SpeechAnalysisEvidence = {
  schemaVersion: '1.0'
  timeBase: 'milliseconds'
  audio: EvidenceAudio
  silence: SilenceEvidence
  voice: VoiceEvidence
  localVoice: LocalVoiceEvidence
  voiceComparison: VoiceComparison
  speechRate: SpeechRateEvidence
  review: ReviewEvidence
}

export type SpeechAnalysisView = {
  analysisId: string
  usageId: string | null
  status: SpeechAnalysisStatus
  cancelRequested: boolean
  purpose: string
  profileKey: string
  parameters: Record<string, unknown>
  source: SpeechSourceView
  normalization: SpeechNormalizationView
  analysisOptions: SpeechAnalysisOptions
  normalizedAudio: SpeechNormalizedAudio | null
  normalizationExecutionId: string | null
  modelInvocationId: string | null
  analysis: SpeechAnalysisEvidence | null
  error: SpeechErrorView | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

const reviewReasons: readonly SpeechAnalysisReviewReason[] = [
  'no_valid_voice',
  'voice_evidence_mismatch',
  'insufficient_spoken_characters',
  'word_timing_incomplete',
  'speech_rate_out_of_range',
]

const analysisStatuses: readonly SpeechAnalysisStatus[] = [
  'normalizing',
  'analyzing',
  'succeeded',
  'failed',
  'cancelled',
]
function exactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> | undefined {
  return isRecord(value) && hasExactKeys(value, keys) ? value : undefined
}
function numberInRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined
}
function integerInRange(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : undefined
}
function parseInterval(value: unknown): EvidenceInterval | undefined {
  const record = exactRecord(value, ['beginMs', 'endMs'])
  if (record === undefined) return undefined
  const beginMs = nonNegativeInt(record.beginMs)
  const endMs = positiveInt(record.endMs)
  if (beginMs === undefined || endMs === undefined || endMs <= beginMs) return undefined
  return { beginMs, endMs }
}
function parseIntervalSet(
  value: unknown,
  durationMs: number,
  totalMs: number,
): EvidenceInterval[] | undefined {
  if (!Array.isArray(value)) return undefined
  const intervals = parseList(value, parseInterval)
  if (intervals === undefined) return undefined
  let previousEnd = 0
  let sum = 0
  for (const interval of intervals) {
    if (interval.beginMs < previousEnd || interval.endMs > durationMs) return undefined
    previousEnd = interval.endMs
    sum += interval.endMs - interval.beginMs
  }
  return sum === totalMs ? intervals : undefined
}
function parseAudioOriginal(value: unknown): AudioOriginal | undefined {
  const record = exactRecord(value, ['formatName', 'sampleRate', 'channels', 'durationMs'])
  if (record === undefined) return undefined
  const formatName = nonEmptyText(record.formatName)
  const sampleRate = positiveInt(record.sampleRate)
  const channels = integerInRange(record.channels, 1, 8)
  const durationMs = positiveInt(record.durationMs)
  if (
    formatName === undefined ||
    sampleRate === undefined ||
    channels === undefined ||
    durationMs === undefined
  ) {
    return undefined
  }
  return { formatName, sampleRate, channels, durationMs }
}
function parseAudioNormalized(value: unknown): AudioNormalized | undefined {
  const record = exactRecord(value, ['sampleRate', 'channels', 'durationMs'])
  if (record === undefined) return undefined
  const sampleRate = integerInRange(record.sampleRate, 8000, Number.MAX_SAFE_INTEGER)
  const channels = record.channels === 1 || record.channels === 2 ? record.channels : undefined
  const durationMs = positiveInt(record.durationMs)
  if (sampleRate === undefined || channels === undefined || durationMs === undefined) return undefined
  return { sampleRate, channels, durationMs }
}
function parseAudio(value: unknown): EvidenceAudio | undefined {
  const record = exactRecord(value, ['original', 'normalized'])
  if (record === undefined) return undefined
  const original = parseAudioOriginal(record.original)
  const normalized = parseAudioNormalized(record.normalized)
  if (original === undefined || normalized === undefined) return undefined
  return { original, normalized }
}
function parseSilenceEvidence(value: unknown, durationMs: number): SilenceEvidence | undefined {
  const record = exactRecord(value, ['noiseDb', 'minDurationMs', 'intervals', 'totalMs'])
  if (record === undefined) return undefined
  const noiseDb = numberInRange(record.noiseDb, -80, -10)
  const minDurationMs = integerInRange(record.minDurationMs, 50, 60000)
  const totalMs = nonNegativeInt(record.totalMs)
  if (noiseDb === undefined || minDurationMs === undefined || totalMs === undefined) return undefined
  const intervals = parseIntervalSet(record.intervals, durationMs, totalMs)
  if (intervals === undefined) return undefined
  return { noiseDb, minDurationMs, intervals, totalMs }
}
function parseVoiceEvidence(value: unknown, durationMs: number): VoiceEvidence | undefined {
  const record = exactRecord(value, ['source', 'intervals', 'totalMs'])
  if (record === undefined || record.source !== 'model') return undefined
  const totalMs = nonNegativeInt(record.totalMs)
  if (totalMs === undefined) return undefined
  const intervals = parseIntervalSet(record.intervals, durationMs, totalMs)
  if (intervals === undefined) return undefined
  return { source: 'model', intervals, totalMs }
}
function parseLocalVoiceEvidence(value: unknown, durationMs: number): LocalVoiceEvidence | undefined {
  const record = exactRecord(value, [
    'frameMs',
    'energyDb',
    'minVoiceMs',
    'minSilenceMs',
    'padMs',
    'intervals',
    'totalMs',
  ])
  if (record === undefined) return undefined
  const frameMs = integerInRange(record.frameMs, 10, 100)
  const energyDb = numberInRange(record.energyDb, -80, -10)
  const minVoiceMs = integerInRange(record.minVoiceMs, 20, 5000)
  const minSilenceMs = integerInRange(record.minSilenceMs, 20, 5000)
  const padMs = integerInRange(record.padMs, 0, 1000)
  const totalMs = nonNegativeInt(record.totalMs)
  if (
    frameMs === undefined ||
    energyDb === undefined ||
    minVoiceMs === undefined ||
    minSilenceMs === undefined ||
    padMs === undefined ||
    totalMs === undefined
  ) {
    return undefined
  }
  const intervals = parseIntervalSet(record.intervals, durationMs, totalMs)
  if (intervals === undefined) return undefined
  return { frameMs, energyDb, minVoiceMs, minSilenceMs, padMs, intervals, totalMs }
}
function parseVoiceComparison(value: unknown): VoiceComparison | undefined {
  const record = exactRecord(value, ['overlapMs', 'cloudVoiceMs', 'localVoiceMs', 'consistent'])
  if (record === undefined) return undefined
  const overlapMs = nonNegativeInt(record.overlapMs)
  const cloudVoiceMs = nonNegativeInt(record.cloudVoiceMs)
  const localVoiceMs = nonNegativeInt(record.localVoiceMs)
  const consistent = parseBoolean(record.consistent)
  if (
    overlapMs === undefined ||
    cloudVoiceMs === undefined ||
    localVoiceMs === undefined ||
    consistent === undefined
  ) {
    return undefined
  }
  return { overlapMs, cloudVoiceMs, localVoiceMs, consistent }
}
function parseSpeechRateEvidence(value: unknown): SpeechRateEvidence | undefined {
  const record = exactRecord(value, [
    'value',
    'spokenCharacters',
    'effectiveMs',
    'excludedPauseMs',
    'wordCount',
    'timedWordCount',
  ])
  if (record === undefined) return undefined
  const fields = {
    value: parseNullableNumber(record.value),
    spokenCharacters: nonNegativeInt(record.spokenCharacters),
    effectiveMs: parseNullable(record.effectiveMs, nonNegativeInt),
    excludedPauseMs: nonNegativeInt(record.excludedPauseMs),
    wordCount: nonNegativeInt(record.wordCount),
    timedWordCount: nonNegativeInt(record.timedWordCount),
  }
  if (!defined(fields)) return undefined
  if (fields.timedWordCount > fields.wordCount) return undefined
  if (fields.value !== null && fields.effectiveMs === null) return undefined
  return fields
}
function parseReviewReason(value: unknown): SpeechAnalysisReviewReason | undefined {
  return reviewReasons.find((reason) => reason === value)
}
function parseReviewEvidence(value: unknown): ReviewEvidence | undefined {
  const record = exactRecord(value, ['required', 'reasons'])
  if (record === undefined || !Array.isArray(record.reasons)) return undefined
  const required = parseBoolean(record.required)
  const reasons = parseList(record.reasons, parseReviewReason)
  if (required === undefined || reasons === undefined) return undefined
  if (new Set(reasons).size !== reasons.length || required !== reasons.length > 0) return undefined
  return { required, reasons }
}
type EvidenceBody = Omit<SpeechAnalysisEvidence, 'schemaVersion' | 'timeBase'>

function voiceEvidenceValid(evidence: EvidenceBody): boolean {
  const { voice, localVoice, voiceComparison, review } = evidence
  if (voiceComparison.cloudVoiceMs !== voice.totalMs || voiceComparison.localVoiceMs !== localVoice.totalMs) {
    return false
  }
  if (voiceComparison.overlapMs > Math.min(voice.totalMs, localVoice.totalMs)) return false
  if (voice.totalMs === 0 && localVoice.totalMs === 0 && !review.reasons.includes('no_valid_voice')) {
    return false
  }
  return true
}

function speechRateValid(evidence: EvidenceBody): boolean {
  const { voice, localVoice, voiceComparison, speechRate, review } = evidence
  if (speechRate.value === null) return true
  if (review.required || !voiceComparison.consistent) return false
  if (voice.totalMs === 0 || localVoice.totalMs === 0) return false
  if (speechRate.timedWordCount !== speechRate.wordCount) return false
  return speechRate.spokenCharacters >= 15
}

function evidenceInvariantsHold(evidence: EvidenceBody): boolean {
  return voiceEvidenceValid(evidence) && speechRateValid(evidence)
}

function parseAnalysisEvidence(value: unknown): SpeechAnalysisEvidence | undefined {
  if (!isRecord(value) || value.schemaVersion !== '1.0' || value.timeBase !== 'milliseconds') {
    return undefined
  }
  const audio = parseAudio(value.audio)
  if (audio === undefined) return undefined
  const durationMs = audio.normalized.durationMs
  const parsed = {
    audio,
    silence: parseSilenceEvidence(value.silence, durationMs),
    voice: parseVoiceEvidence(value.voice, durationMs),
    localVoice: parseLocalVoiceEvidence(value.localVoice, durationMs),
    voiceComparison: parseVoiceComparison(value.voiceComparison),
    speechRate: parseSpeechRateEvidence(value.speechRate),
    review: parseReviewEvidence(value.review),
  }
  if (!defined(parsed)) return undefined
  if (!evidenceInvariantsHold(parsed)) return undefined
  return { schemaVersion: '1.0', timeBase: 'milliseconds', ...parsed }
}
function parseViewAnalysisOptions(value: unknown): SpeechAnalysisOptions | undefined {
  if (!isRecord(value) || !hasExactKeys(value, ['silence', 'voice'])) return undefined
  return parseAnalysisOptions(value)
}
function parseAnalysisStatus(value: unknown): SpeechAnalysisStatus | undefined {
  return analysisStatuses.find((status) => status === value)
}
function parseAnalysis(value: unknown): SpeechAnalysisView | undefined {
  if (!isRecord(value)) return undefined
  const fields = {
    analysisId: parseAnalysisId(value.analysisId),
    usageId: parseNullable(value.usageId, (raw) => matches(raw, MP006_PATTERNS.usageId)),
    status: parseAnalysisStatus(value.status),
    cancelRequested: parseBoolean(value.cancelRequested),
    purpose: matches(value.purpose, MP006_PATTERNS.purpose),
    profileKey: matches(value.profileKey, MP006_PATTERNS.profileKey),
    parameters: parseParameters(value.parameters),
    source: parseSourceView(value.source),
    normalization: parseNormalizationView(value.normalization),
    analysisOptions: parseViewAnalysisOptions(value.analysisOptions),
    normalizedAudio: parseNullable(value.normalizedAudio, parseNormalizedAudio),
    normalizationExecutionId: parseNullable(value.normalizationExecutionId, nonEmptyText),
    modelInvocationId: parseNullable(value.modelInvocationId, nonEmptyText),
    analysis: parseNullable(value.analysis, parseAnalysisEvidence),
    error: parseNullable(value.error, parseError),
    createdAt: parseDate(value.createdAt),
    updatedAt: parseDate(value.updatedAt),
    completedAt: parseNullableDate(value.completedAt),
  }
  return defined(fields) ? fields : undefined
}
export function parseAnalysisResponse(payload: unknown): SpeechAnalysisView | undefined {
  if (!isRecord(payload) || payload.contractVersion !== MP006_UNPINNED_VERSION) return undefined
  const traceId = matches(payload.traceId, MP006_PATTERNS.traceId)
  if (traceId === undefined) return undefined
  return parseAnalysis(payload.analysis)
}

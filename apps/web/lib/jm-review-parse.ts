import { asRecord, type JsonRecord } from './identity-client.ts'
import type {
  JmSegmentCheck,
  JmSegmentCheckStatus,
  JmSegmentConfirmation,
  JmSegmentReviewBlocker,
  JmSegmentReviewPolicy,
  JmSegmentReviewSegmentView,
  JmSegmentReviewState,
  JmSegmentReviewStatus,
  JmSegmentReviewsState,
  JmSegmentReviewsTaskStatus,
  JmSegmentReviewStartResult,
  JmSegmentReviewView,
  JmSegmentVersionView,
} from './jm-review-types.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isNonNegativeNumber,
  isNullablePositiveInt,
  isNullableTextValue,
  isPositiveInt,
  isText,
  listOf,
  oneOf,
  textList,
} from './jm-review-parse-values.ts'

const reviewStatuses: readonly JmSegmentReviewStatus[] = ['reviewing', 'passed', 'review']
const reviewTriggers: readonly JmSegmentReviewView['trigger'][] = ['manual', 'initial']
const segmentStates: readonly JmSegmentReviewState[] = [
  'unreviewed',
  'reviewing',
  'review',
  'passed',
  'confirmed',
]
const taskStatuses: readonly JmSegmentReviewsTaskStatus[] = ['draft', 'reviewing', 'review', 'complete']
const checkStatuses: readonly JmSegmentCheckStatus[] = ['passed', 'review', 'confirmed']
const blockerCodes: readonly JmSegmentReviewBlocker['code'][] = [
  'missing_video',
  'review_required',
  'reviewing',
  'missing_segments',
]

function hasOwnFields(record: JsonRecord, keys: readonly string[]): boolean {
  return keys.every((key) => Object.hasOwn(record, key))
}

function requiredText(record: JsonRecord, key: string): string | undefined {
  const value = record[key]
  return isNonEmptyText(value) ? value : undefined
}

function requiredTextFields<K extends string>(
  record: JsonRecord,
  keys: readonly K[],
): Record<K, string> | undefined {
  const result = {} as Record<K, string>
  for (const key of keys) {
    const value = requiredText(record, key)
    if (value === undefined) return undefined
    result[key] = value
  }
  return result
}

function nonEmptyOrNull(value: unknown): string | null | undefined {
  if (value === null) return null
  if (isNonEmptyText(value)) return value
  return undefined
}

function parseConfirmation(value: unknown): JmSegmentConfirmation | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record || !isNonEmptyText(record.versionId) || !isNonEmptyText(record.confirmedAt)) return undefined
  return { versionId: record.versionId, confirmedAt: record.confirmedAt }
}

function parseSilences(value: unknown): [number, number][] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: [number, number][] = []
  for (const item of value) {
    if (!Array.isArray(item) || item.length !== 2) return undefined
    const [begin, end] = item
    if (!isFiniteNumber(begin) || !isFiniteNumber(end) || begin < 0 || end < begin) return undefined
    result.push([begin, end])
  }
  return result
}

type CheckCopier = (record: JsonRecord, check: JmSegmentCheck) => boolean

function copyCheckStatus(record: JsonRecord, check: JmSegmentCheck): boolean {
  if (!Object.hasOwn(record, 'status')) return true
  const status = oneOf(record.status, checkStatuses)
  if (status === undefined) return false
  check.status = status
  return true
}

const CHECK_NUMBER_FIELDS = [
  ['coverage', 'coverage'],
  ['tail_coverage', 'tailCoverage'],
  ['assessment_version', 'assessmentVersion'],
  ['opening_activity_seconds', 'openingActivitySeconds'],
  ['duration', 'duration'],
] as const

function copyCheckNumbers(record: JsonRecord, check: JmSegmentCheck): boolean {
  for (const [from, to] of CHECK_NUMBER_FIELDS) {
    if (!Object.hasOwn(record, from)) continue
    const value = record[from]
    if (!isFiniteNumber(value)) return false
    check[to] = value
  }
  return true
}

const CHECK_TEXT_FIELDS = [
  ['recognized_text', 'recognizedText'],
  ['normalized_text', 'normalizedText'],
  ['note', 'note'],
  ['voice_notice', 'voiceNotice'],
  ['manual_confirmed_at', 'manualConfirmedAt'],
] as const

function copyCheckTexts(record: JsonRecord, check: JmSegmentCheck): boolean {
  for (const [from, to] of CHECK_TEXT_FIELDS) {
    if (!Object.hasOwn(record, from)) continue
    const value = record[from]
    if (!isText(value)) return false
    check[to] = value
  }
  return true
}

const CHECK_PITCH_FIELDS = [
  ['median_pitch_hz', 'medianPitchHz'],
  ['reference_pitch_hz', 'referencePitchHz'],
] as const

function copyCheckPitches(record: JsonRecord, check: JmSegmentCheck): boolean {
  for (const [from, to] of CHECK_PITCH_FIELDS) {
    if (!Object.hasOwn(record, from)) continue
    const value = record[from]
    if (value !== null && !isNonNegativeNumber(value)) return false
    check[to] = value
  }
  return true
}

function copyCheckSilences(record: JsonRecord, check: JmSegmentCheck): boolean {
  if (!Object.hasOwn(record, 'silences')) return true
  const silences = parseSilences(record.silences)
  if (silences === undefined) return false
  check.silences = silences
  return true
}

function copyCheckStrings(
  record: JsonRecord,
  check: JmSegmentCheck,
  from: 'missed_words' | 'reasons',
  to: 'missedWords' | 'reasons',
): boolean {
  if (!Object.hasOwn(record, from)) return true
  const words = textList(record[from])
  if (words === undefined) return false
  check[to] = words
  return true
}

function copyCheckMissedWords(record: JsonRecord, check: JmSegmentCheck): boolean {
  return copyCheckStrings(record, check, 'missed_words', 'missedWords')
}

function copyCheckReasons(record: JsonRecord, check: JmSegmentCheck): boolean {
  return copyCheckStrings(record, check, 'reasons', 'reasons')
}

const CHECK_COPIERS: readonly CheckCopier[] = [
  copyCheckStatus,
  copyCheckNumbers,
  copyCheckTexts,
  copyCheckSilences,
  copyCheckMissedWords,
  copyCheckReasons,
  copyCheckPitches,
]

function parseCheckValue(value: unknown): JmSegmentCheck | null | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const check: JmSegmentCheck = {}
  for (const copy of CHECK_COPIERS) {
    if (!copy(record, check)) return undefined
  }
  return check
}

function parseNullableCheck(value: unknown): JmSegmentCheck | null | undefined {
  if (value === null) return null
  return parseCheckValue(value)
}

function parseNullableConfirmation(value: unknown): JmSegmentConfirmation | null | undefined {
  if (value === null) return null
  return parseConfirmation(value)
}

const REVIEW_TEXT_FIELDS = [
  'reviewId',
  'versionId',
  'profileKey',
  'analysisProfileKey',
  'createdAt',
  'updatedAt',
] as const

function parseReviewIds(
  record: JsonRecord,
): { transcriptionId: string | null; analysisId: string | null; completedAt: string | null } | undefined {
  const transcriptionId = nonEmptyOrNull(record.transcriptionId)
  const analysisId = nonEmptyOrNull(record.analysisId)
  const completedAt = nonEmptyOrNull(record.completedAt)
  if (transcriptionId === undefined) return undefined
  if (analysisId === undefined) return undefined
  if (completedAt === undefined) return undefined
  return { transcriptionId, analysisId, completedAt }
}

function parseReview(value: unknown): JmSegmentReviewView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const status = oneOf(record.status, reviewStatuses)
  if (status === undefined) return undefined
  const trigger = oneOf(record.trigger, reviewTriggers)
  if (trigger === undefined) return undefined
  const texts = requiredTextFields(record, REVIEW_TEXT_FIELDS)
  if (!texts) return undefined
  const parameters = asRecord(record.parameters)
  if (!parameters) return undefined
  const ids = parseReviewIds(record)
  if (!ids) return undefined
  if (!hasOwnFields(record, ['check'])) return undefined
  const check = parseNullableCheck(record.check)
  if (check === undefined) return undefined
  return {
    ...texts,
    status,
    trigger,
    parameters,
    ...ids,
    check,
  }
}

const VERSION_TEXT_FIELDS = [
  'versionId',
  'fileName',
  'contentType',
  'sha256',
  'createdAt',
  'updatedAt',
] as const

function parseVersionMetrics(
  record: JsonRecord,
): { segmentIndex: number; versionNumber: number; byteSize: number; isActive: boolean } | undefined {
  const { segmentIndex, versionNumber, byteSize, isActive } = record
  if (!isNonNegativeInt(segmentIndex)) return undefined
  if (!isPositiveInt(versionNumber)) return undefined
  if (!isPositiveInt(byteSize)) return undefined
  if (typeof isActive !== 'boolean') return undefined
  return { segmentIndex, versionNumber, byteSize, isActive }
}

function parseVersion(value: unknown): JmSegmentVersionView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const texts = requiredTextFields(record, VERSION_TEXT_FIELDS)
  if (!texts) return undefined
  const metrics = parseVersionMetrics(record)
  if (!metrics) return undefined
  if (!hasOwnFields(record, ['confirmation'])) return undefined
  const confirmation = parseNullableConfirmation(record.confirmation)
  if (confirmation === undefined) return undefined
  const reviews = listOf(record.reviews, parseReview)
  if (reviews === undefined) return undefined
  return { ...texts, ...metrics, reviews, confirmation }
}

function parseAutomatedStatus(value: unknown): JmSegmentReviewStatus | null | undefined {
  if (value === null) return null
  return oneOf(value, reviewStatuses)
}

type SegmentHead = Pick<
  JmSegmentReviewSegmentView,
  | 'index'
  | 'text'
  | 'openingActivitySeconds'
  | 'activeVersionId'
  | 'versionNumber'
  | 'state'
  | 'automatedStatus'
>

function parseSegmentHead(record: JsonRecord): SegmentHead | undefined {
  const { index, text, openingActivitySeconds, activeVersionId, versionNumber } = record
  const state = oneOf(record.state, segmentStates)
  const automatedStatus = parseAutomatedStatus(record.automatedStatus)
  if (!isNonNegativeInt(index)) return undefined
  if (!isText(text)) return undefined
  if (!isNonNegativeNumber(openingActivitySeconds)) return undefined
  if (!isNullableTextValue(activeVersionId)) return undefined
  if (!isNullablePositiveInt(versionNumber)) return undefined
  if (state === undefined) return undefined
  if (automatedStatus === undefined) return undefined
  return {
    index,
    text,
    openingActivitySeconds,
    activeVersionId,
    versionNumber,
    state,
    automatedStatus,
  }
}

function parseNullableReview(value: unknown): JmSegmentReviewView | null | undefined {
  if (value === null) return null
  return parseReview(value)
}

function parseSegment(value: unknown): JmSegmentReviewSegmentView | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const head = parseSegmentHead(record)
  if (!head) return undefined
  if (!hasOwnFields(record, ['latestReview', 'check', 'confirmation'])) return undefined
  const latestReview = parseNullableReview(record.latestReview)
  if (latestReview === undefined) return undefined
  const check = parseNullableCheck(record.check)
  if (check === undefined) return undefined
  const confirmation = parseNullableConfirmation(record.confirmation)
  if (confirmation === undefined) return undefined
  const versions = listOf(record.versions, parseVersion)
  if (versions === undefined) return undefined
  const recovery =
    record.recovery == null
      ? null
      : oneOf(record.recovery, ['pending', 'analysisRequired', 'foreign', 'unverified'] as const)
  if (recovery === undefined) return undefined
  return { ...head, recovery, latestReview, check, confirmation, versions }
}

function parseBlocker(value: unknown): JmSegmentReviewBlocker | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (record.segmentIndex !== null && !isNonNegativeInt(record.segmentIndex)) return undefined
  const code = oneOf(record.code, blockerCodes)
  if (code === undefined || !isNonEmptyText(record.message)) return undefined
  return { segmentIndex: record.segmentIndex as number | null, code, message: record.message }
}

function isOptionalText(value: unknown): value is string | undefined {
  return value === undefined || isText(value)
}

function parsePolicy(value: unknown): JmSegmentReviewPolicy | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const { fileAsrProfileKey } = record
  if (!isOptionalText(fileAsrProfileKey)) return undefined
  const silence = asRecord(record.silence)
  if (
    !silence ||
    !isFiniteNumber(silence.noiseDb) ||
    !isFiniteNumber(silence.minDurationMs) ||
    !isFiniteNumber(record.gapThresholdMs) ||
    !isFiniteNumber(record.assessmentVersion) ||
    !isText(record.note)
  ) {
    return undefined
  }
  return {
    ...(fileAsrProfileKey !== undefined && { fileAsrProfileKey }),
    silence: { noiseDb: silence.noiseDb, minDurationMs: silence.minDurationMs },
    gapThresholdMs: record.gapThresholdMs,
    assessmentVersion: record.assessmentVersion,
    note: record.note,
  }
}

function parseStateFields(body: JsonRecord): JmSegmentReviewsState | undefined {
  const policy = parsePolicy(body.policy)
  const taskStatus = oneOf(body.taskStatus, taskStatuses)
  if (
    !policy ||
    taskStatus === undefined ||
    !isNonEmptyText(body.taskId) ||
    typeof body.ready !== 'boolean'
  ) {
    return undefined
  }
  const blockers = listOf(body.blockers, parseBlocker)
  const segments = listOf(body.segments, parseSegment)
  if (blockers === undefined || segments === undefined) return undefined
  return {
    policy,
    taskId: body.taskId,
    taskStatus,
    ready: body.ready,
    blockers,
    segments,
  }
}

export function parseSegmentReviewsEnvelope(payload: unknown): JmSegmentReviewsState | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok') return undefined
  return parseStateFields(body)
}

export function parseSegmentReviewStartEnvelope(payload: unknown): JmSegmentReviewStartResult | undefined {
  const body = asRecord(payload)
  if (!body || body.status !== 'ok' || !Object.hasOwn(body, 'review')) return undefined
  const state = parseStateFields(body)
  if (!state) return undefined
  if (body.review === null) return { state, review: null }
  const review = parseReview(body.review)
  if (!review) return undefined
  return { state, review }
}

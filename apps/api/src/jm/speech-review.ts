import { MP005_PATTERNS } from '../mp-005-contract-base.ts'
import { JmError } from './errors.ts'
import { normalizeReviewText, simplifiedOpenCc } from './opencc.ts'
import { parseModelParametersValue } from './task-policy.ts'
import { checkAllowed, failure, recordOf, type JmParsed } from './values.ts'
import type { JmJsonObject } from './types.ts'

export const JM_REVIEW_POLICY = {
  silence: { noiseDb: -40, minDurationMs: 1500 },
  gapThresholdMs: 1500,
  assessmentVersion: 3,
  note: '本地识别初筛；口型、音色及识别歧义仍需试听检查',
} as const

export type SpeechSilenceInterval = readonly [number, number]

export type SpeechAssessment = {
  status: 'review' | 'passed'
  coverage: number
  tail_coverage: number
  silences: [number, number][]
  reasons: string[]
  recognized_text: string
  normalized_text: string
  missed_words: string[]
  assessment_version: 3
  opening_activity_seconds: number
  duration: number
  note: string
}

type MatchingBlock = { a: number; b: number; size: number }

type MatchRange = {
  a: string
  b: string
  aStart: number
  aEnd: number
  bStart: number
  bEnd: number
}

function characterPositions(b: string, start: number, end: number): Map<string, number[]> {
  const positions = new Map<string, number[]>()
  for (let j = start; j < end; j += 1) {
    const character = b[j] ?? ''
    const list = positions.get(character)
    if (list === undefined) positions.set(character, [j])
    else list.push(j)
  }
  return positions
}

function findLongestMatch(range: MatchRange): MatchingBlock {
  const positions = characterPositions(range.b, range.bStart, range.bEnd)
  let bestI = range.aStart
  let bestJ = range.bStart
  let bestSize = 0
  let previous = new Map<number, number>()
  for (let i = range.aStart; i < range.aEnd; i += 1) {
    const current = new Map<number, number>()
    const indices = positions.get(range.a[i] ?? '') ?? []
    for (const j of indices) {
      if (j < range.bStart) continue
      if (j >= range.bEnd) break
      const size = (previous.get(j - 1) ?? 0) + 1
      current.set(j, size)
      if (size > bestSize) {
        bestI = i - size + 1
        bestJ = j - size + 1
        bestSize = size
      }
    }
    previous = current
  }
  return { a: bestI, b: bestJ, size: bestSize }
}

function matchingBlocks(a: string, b: string): MatchingBlock[] {
  const blocks: MatchingBlock[] = []
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]]
  while (queue.length > 0) {
    const [alo, ahi, blo, bhi] = queue.pop()!
    const match = findLongestMatch({ a, b, aStart: alo, aEnd: ahi, bStart: blo, bEnd: bhi })
    if (match.size === 0) continue
    blocks.push(match)
    if (alo < match.a && blo < match.b) {
      queue.push([alo, match.a, blo, match.b])
    }
    const endA = match.a + match.size
    const endB = match.b + match.size
    if (endA < ahi && endB < bhi) {
      queue.push([endA, ahi, endB, bhi])
    }
  }
  return blocks.sort((left, right) => left.a - right.a || left.b - right.b)
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor
}

function missedWordsOf(expected: string, blocks: readonly MatchingBlock[]): string[] {
  const matched = new Uint8Array(expected.length)
  for (const block of blocks) {
    for (let index = block.a; index < block.a + block.size; index += 1) matched[index] = 1
  }
  const missed: string[] = []
  let start: number | null = null
  for (let index = 0; index <= expected.length; index += 1) {
    const unmatched = index < expected.length && matched[index] === 0
    if (unmatched && start === null) start = index
    if (!unmatched && start !== null) {
      missed.push(expected.slice(start, index))
      start = null
    }
  }
  return missed
}

export function assessSpeech(
  expected: string,
  heard: string,
  duration: number,
  silences: readonly SpeechSilenceInterval[],
  openingActivitySeconds = 0,
): SpeechAssessment {
  const transcript = heard
  const normalizedExpected = normalizeReviewText(expected)
  const normalizedHeard = normalizeReviewText(heard)
  const blocks = matchingBlocks(normalizedExpected, normalizedHeard)
  const matched = blocks.reduce((sum, block) => sum + block.size, 0)
  const coverage = matched / Math.max(1, normalizedExpected.length)
  const tail = normalizedExpected.slice(-Math.min(10, normalizedExpected.length))
  const heardTail = normalizedHeard.slice(-Math.max(20, tail.length * 3))
  const tailMatched = matchingBlocks(tail, heardTail).reduce((sum, block) => sum + block.size, 0)
  const tailCoverage = tailMatched / Math.max(1, tail.length)
  const reasons: string[] = []
  if (normalizedHeard.length === 0 || coverage < 0.85) {
    reasons.push('识别内容与台词差异较大，可能存在漏词或未完整说出')
  }
  if (tailCoverage < 0.7) {
    reasons.push('未可靠识别出结尾台词，需检查是否被截断')
  }
  const opening = Math.max(0, Math.min(Number(openingActivitySeconds), duration))
  const gaps: [number, number][] = []
  for (const [a, b] of silences) {
    if (b - Math.max(a, opening) >= 1.5) {
      gaps.push([roundTo(Math.max(a, opening), 2), roundTo(b, 2)])
    }
  }
  if (gaps.length > 0) {
    reasons.push('发现超过1.5秒的静音，需检查是否停顿过长')
  }
  return {
    status: reasons.length > 0 ? 'review' : 'passed',
    coverage: roundTo(coverage, 3),
    tail_coverage: roundTo(tailCoverage, 3),
    silences: gaps,
    reasons,
    recognized_text: transcript,
    normalized_text: normalizedHeard,
    missed_words: missedWordsOf(normalizedExpected, blocks),
    assessment_version: JM_REVIEW_POLICY.assessmentVersion,
    opening_activity_seconds: opening,
    duration: roundTo(duration, 2),
    note: JM_REVIEW_POLICY.note,
  }
}

export function openingActivitySecondsOf(prompt: unknown): number {
  if (typeof prompt !== 'string') return 0
  const match = /【先动作后讲话】开头0—([34])秒/u.exec(prompt)
  return match === null ? 0 : Number(match[1])
}

export function validateJmSilenceEcho(value: unknown): boolean {
  const record = recordOf(value)
  if (!record) return false
  return (
    record.noiseDb === JM_REVIEW_POLICY.silence.noiseDb &&
    record.minDurationMs === JM_REVIEW_POLICY.silence.minDurationMs
  )
}

function isMillisecondMark(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function silenceIntervalOf(item: unknown): { beginMs: number; endMs: number } | null {
  const interval = recordOf(item)
  if (!interval) return null
  const beginMs = interval.beginMs
  const endMs = interval.endMs
  if (!isMillisecondMark(beginMs) || !isMillisecondMark(endMs)) return null
  if (beginMs < 0 || endMs <= beginMs) return null
  return { beginMs, endMs }
}

export function jmSilenceSettingsOf(
  value: unknown,
): { noiseDb: number; minDurationMs: number; intervals: { beginMs: number; endMs: number }[] } | null {
  const record = recordOf(value)
  if (!record) return null
  const silence = recordOf(record.silence)
  if (!silence || !validateJmSilenceEcho(silence)) return null
  if (!Array.isArray(silence.intervals)) return null
  const intervals: { beginMs: number; endMs: number }[] = []
  for (const item of silence.intervals) {
    const interval = silenceIntervalOf(item)
    if (!interval) return null
    intervals.push(interval)
  }
  return {
    noiseDb: JM_REVIEW_POLICY.silence.noiseDb,
    minDurationMs: JM_REVIEW_POLICY.silence.minDurationMs,
    intervals,
  }
}

export type ReviewInput = {
  modelProfileKey: string
  modelParameters: JmJsonObject
  analysisProfileKey: string | null
}

function parseAnalysisProfileKey(raw: unknown): JmParsed<string | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null }
  if (typeof raw !== 'string' || !MP005_PATTERNS.profileKey.test(raw)) {
    return failure(false, 'JM_REVIEW_OPTIONS_INVALID', '语音分析模型无效')
  }
  return { ok: true, value: raw }
}

export function parseReviewOptions(raw: unknown): JmParsed<ReviewInput> {
  const record = recordOf(raw)
  if (!record) return failure()
  const shape = checkAllowed(record, ['modelProfileKey', 'modelParameters', 'analysisProfileKey'])
  if (!shape.ok) return failure(shape.tampered)
  if (typeof record.modelProfileKey !== 'string' || !MP005_PATTERNS.profileKey.test(record.modelProfileKey)) {
    return failure(false, 'JM_MODEL_REQUIRED', '请选择语音转写模型')
  }
  const rawParameters = record.modelParameters === undefined ? {} : record.modelParameters
  const parameters = parseModelParametersValue(rawParameters)
  if (!parameters) {
    return failure(false, 'JM_MODEL_PARAMETERS_INVALID', '模型参数必须是符合限制的 JSON 对象')
  }
  const analysis = parseAnalysisProfileKey(record.analysisProfileKey)
  if (!analysis.ok) return failure(false, 'JM_REVIEW_OPTIONS_INVALID', '语音分析模型无效')
  return {
    ok: true,
    value: {
      modelProfileKey: record.modelProfileKey,
      modelParameters: parameters,
      analysisProfileKey: analysis.value,
    },
  }
}

type ReviewRequestOptions = {
  modelProfileKey: string
  modelParameters: JmJsonObject
  analysisProfileKey: string | null
}

function parseJsonOptions(value: unknown): ReviewRequestOptions | null {
  const parsed = parseReviewOptions(value)
  return parsed.ok ? parsed.value : null
}

function failReviewOptions(value: unknown): never {
  const parsed = parseReviewOptions(value)
  if (!parsed.ok) {
    throw new JmError(
      parsed.code ?? 'INVALID_JM_INPUT',
      parsed.message ?? '请求参数不合法',
      parsed.tampered ? 'identity_tampering' : 'invalid_jm_input',
    )
  }
  throw new Error('JM 复核参数意外有效')
}

export function requireReviewOptions(value: unknown): ReviewRequestOptions {
  const parsed = parseJsonOptions(value)
  if (parsed) return parsed
  return failReviewOptions(value)
}

export { pitchNotice, voicedPitch } from './speech-pitch.ts'
export { simplifiedOpenCc }

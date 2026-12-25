import { asRecord } from './identity-client.ts'
import type { JmPaceAnalysis } from './narration-types.ts'

export type PaceInterval = { beginMs: number; endMs: number }

export type PaceSpeechRate = {
  value: number | null
  spokenCharacters: number
  effectiveMs: number | null
  excludedPauseMs: number
  wordCount: number
  timedWordCount: number
}

export type PaceEvidence = {
  durationMs: number
  sampleRate: number | null
  voice: PaceInterval[]
  silence: PaceInterval[]
  speechRate: PaceSpeechRate | null
}

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function finitePositive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function firstPositive(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = finitePositive(value)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

function parseIntervals(value: unknown): PaceInterval[] {
  if (!Array.isArray(value)) return []
  const intervals: PaceInterval[] = []
  for (const item of value) {
    const record = asRecord(item)
    if (!record) continue
    const beginMs = finiteNonNegative(record.beginMs)
    const endMs = finitePositive(record.endMs)
    if (beginMs === undefined || endMs === undefined || endMs <= beginMs) continue
    intervals.push({ beginMs, endMs })
  }
  return intervals
}

function parseAudioDuration(evidence: Record<string, unknown>): {
  durationMs: number
  sampleRate: number | null
} | null {
  const audio = asRecord(evidence.audio)
  const normalized = asRecord(audio?.normalized)
  const original = asRecord(audio?.original)
  const durationMs = firstPositive(normalized?.durationMs, original?.durationMs)
  if (durationMs === undefined) return null
  const sampleRate = firstPositive(normalized?.sampleRate, original?.sampleRate) ?? null
  return { durationMs, sampleRate }
}

function parseSpeechRate(value: unknown): PaceSpeechRate | null {
  const record = asRecord(value)
  if (!record) return null
  const spokenCharacters = finiteNonNegative(record.spokenCharacters)
  if (spokenCharacters === undefined) return null
  return {
    value: typeof record.value === 'number' && Number.isFinite(record.value) ? record.value : null,
    spokenCharacters,
    effectiveMs: finiteNonNegative(record.effectiveMs) ?? null,
    excludedPauseMs: finiteNonNegative(record.excludedPauseMs) ?? 0,
    wordCount: finiteNonNegative(record.wordCount) ?? 0,
    timedWordCount: finiteNonNegative(record.timedWordCount) ?? 0,
  }
}

export function parsePaceEvidence(analysis: JmPaceAnalysis | null): PaceEvidence | null {
  if (!analysis) return null
  const evidence = asRecord(analysis.evidence)
  if (!evidence) return null
  const audio = parseAudioDuration(evidence)
  if (!audio) return null
  const voice = asRecord(evidence.voice)
  const silence = asRecord(evidence.silence)
  return {
    ...audio,
    voice: parseIntervals(voice?.intervals),
    silence: parseIntervals(silence?.intervals),
    speechRate: parseSpeechRate(evidence.speechRate),
  }
}

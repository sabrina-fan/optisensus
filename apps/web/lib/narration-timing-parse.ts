import { asRecord, type JsonRecord } from './identity-client.ts'
import {
  isFiniteNumber,
  isNonEmptyText,
  isNonNegativeInt,
  isNonNegativeNumber,
} from './narration-parse-primitives.ts'
import type { JmDurationSource, JmPaceAnalysis, JmPaceProfile, JmTiming } from './narration-types.ts'

function hasTimingFields(record: JsonRecord): boolean {
  return (
    record.duration_source !== undefined || record.timing !== undefined || record.pace_profile !== undefined
  )
}

function parseDurationSource(value: unknown): JmDurationSource | undefined {
  return value === 'auto' || value === 'text' || value === 'benchmark' ? value : undefined
}

function parseExpectedSeconds(value: unknown): number | null | undefined {
  if (value === null) return null
  return isFiniteNumber(value) ? value : undefined
}

function parseTiming(value: unknown): JmTiming | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  if (
    !isNonEmptyText(record.source, 200) ||
    !isNonNegativeNumber(record.total_seconds) ||
    !isNonNegativeInt(record.segments) ||
    !isNonNegativeNumber(record.speech_rate)
  ) {
    return undefined
  }
  return {
    source: record.source,
    total_seconds: record.total_seconds,
    segments: record.segments,
    speech_rate: record.speech_rate,
  }
}

export function parsePaceProfile(value: unknown): JmPaceProfile | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  if (
    !isFiniteNumber(record.speed) ||
    !isNonNegativeNumber(record.sample_seconds) ||
    !isNonNegativeInt(record.spoken_characters) ||
    !isNonEmptyText(record.source, 200) ||
    !isNonEmptyText(record.note, 400) ||
    !isNonEmptyText(record.analysis_id, 128) ||
    !isNonEmptyText(record.profile_key, 128)
  ) {
    return undefined
  }
  return {
    speed: record.speed,
    sample_seconds: record.sample_seconds,
    spoken_characters: record.spoken_characters,
    source: record.source,
    note: record.note,
    analysis_id: record.analysis_id,
    profile_key: record.profile_key,
  }
}

function parsePaceAnalysis(value: unknown): JmPaceAnalysis | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  const evidence = record ? asRecord(record.evidence) : undefined
  if (
    !record ||
    !evidence ||
    !isNonEmptyText(record.analysis_id, 128) ||
    !isNonEmptyText(record.profile_key, 128)
  ) {
    return undefined
  }
  return { analysis_id: record.analysis_id, profile_key: record.profile_key, evidence }
}

function parsedTiming(record: JsonRecord):
  | {
      duration_source: JmDurationSource
      expected_seconds: number | null
      timing: JmTiming | null
      pace_profile: JmPaceProfile | null
      pace_analysis: JmPaceAnalysis | null
    }
  | undefined {
  const durationSource = parseDurationSource(record.duration_source)
  if (durationSource === undefined) return undefined
  const expected = parseExpectedSeconds(record.expected_seconds)
  if (expected === undefined) return undefined
  const timing = parseTiming(record.timing)
  if (timing === undefined) return undefined
  const profile = parsePaceProfile(record.pace_profile)
  if (profile === undefined) return undefined
  const analysis = parsePaceAnalysis(record.pace_analysis)
  if (analysis === undefined) return undefined
  return {
    duration_source: durationSource,
    expected_seconds: expected,
    timing,
    pace_profile: profile,
    pace_analysis: analysis,
  }
}

export function parseTaskTiming(record: JsonRecord) {
  if (!hasTimingFields(record)) {
    return {
      duration_source: 'auto' as const,
      expected_seconds: null,
      timing: null,
      pace_profile: null,
      pace_analysis: null,
    }
  }
  return parsedTiming(record)
}

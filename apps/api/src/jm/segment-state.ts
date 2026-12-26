import type { JmGenerationState } from './generation-types.js'
import type { JmSegmentVersionRecord } from './segment-types.js'
import type { JmJsonObject, JmSegment } from './types.js'

function cloneSegments(segments: readonly JmSegment[]): JmSegment[] {
  return JSON.parse(JSON.stringify(segments)) as JmSegment[]
}

export function segmentTextOf(segment: JmSegment | undefined): string {
  if (!segment) return ''
  return typeof segment.text === 'string' ? segment.text : ''
}

export function segmentPromptOf(segment: JmSegment | undefined): string | undefined {
  return typeof segment?.prompt === 'string' ? segment.prompt : undefined
}

export function versionPromptOf(
  generation: JmGenerationState | null,
  version: JmSegmentVersionRecord,
): string | undefined {
  const source = generation?.records.find(
    (record) =>
      record.status === 'succeeded' &&
      record.position === version.segmentIndex &&
      record.versionId === version.id &&
      version.uploadId === `generation:${record.attemptId}`,
  )
  return source?.prompt ?? generation?.versionPrompts?.[version.id]
}

export function mirrorUploadedSegment(
  segments: readonly JmSegment[],
  index: number,
  version: JmSegmentVersionRecord,
): JmSegment[] {
  const next = cloneSegments(segments)
  const segment = next[index]
  if (!segment) return next
  const updated: JmSegment = { ...segment, file: version.fileName, status: 'complete' }
  delete updated.speech_check
  next[index] = updated
  return next
}

function withCheck(segment: JmSegment, check: JmJsonObject): JmSegment {
  const status = check.status
  return {
    ...segment,
    speech_check: check,
    status: status === 'passed' ? 'complete' : status === 'confirmed' ? 'complete' : 'review',
  }
}

export function mirrorCheckedSegment(
  segments: readonly JmSegment[],
  index: number,
  check: JmJsonObject,
): JmSegment[] {
  const next = cloneSegments(segments)
  const segment = next[index]
  if (!segment) return next
  next[index] = withCheck(segment, check)
  return next
}

export function mirrorConfirmedSegment(
  segments: readonly JmSegment[],
  index: number,
  check: JmJsonObject | null,
  confirmedAt: string,
): JmSegment[] {
  const next = cloneSegments(segments)
  const segment = next[index]
  if (!segment) return next
  next[index] = withCheck(segment, {
    ...check,
    status: 'confirmed',
    manual_confirmed_at: confirmedAt,
  })
  return next
}

export function mirrorRestoredSegment(
  segments: readonly JmSegment[],
  version: JmSegmentVersionRecord,
  latestCheck: JmJsonObject | null,
  confirmedAt: string | null,
  prompt: string | undefined,
): JmSegment[] {
  const index = version.segmentIndex
  const next = cloneSegments(segments)
  const segment = next[index]
  if (!segment) return next
  const base: JmSegment = { ...segment, file: version.fileName, status: 'complete' }
  if (typeof prompt === 'string') base.prompt = prompt
  else delete base.prompt
  delete base.speech_check
  if (confirmedAt !== null) {
    next[index] = withCheck(base, {
      ...latestCheck,
      status: 'confirmed',
      manual_confirmed_at: confirmedAt,
    })
    return next
  }
  if (latestCheck !== null) {
    next[index] = withCheck(base, latestCheck)
    return next
  }
  next[index] = base
  return next
}

export function objectCheck(value: unknown): JmJsonObject | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as JmJsonObject
}

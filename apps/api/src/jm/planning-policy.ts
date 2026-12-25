import { JM_DURATION_SOURCES, type JmDurationSource } from './types.ts'
import { JmError } from './errors.ts'
import { normalizeManualSegments, type ManualSegmentInput } from './manual-segments.ts'
import { checkAllowed, failure, recordOf, type JmParsed } from './values.ts'

function validExpectedVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 1
}

export function parseDurationSourceField(raw: unknown): JmParsed<JmDurationSource | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (typeof raw !== 'string' || !(JM_DURATION_SOURCES as readonly string[]).includes(raw)) {
    return failure(false, 'INVALID_JM_INPUT', '时长来源无效')
  }
  return { ok: true, value: raw as JmDurationSource }
}

export function parseExpectedSecondsField(raw: unknown): JmParsed<number | null | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (raw === null || raw === '' || raw === 0) return { ok: true, value: null }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0 || raw > 6000) {
    return failure(false, 'INVALID_JM_INPUT', '预计总时长须大于0且不超过6000秒')
  }
  return { ok: true, value: raw }
}

function manualSegmentsValue(raw: unknown): JmParsed<ManualSegmentInput[]> {
  try {
    return { ok: true, value: normalizeManualSegments(raw) }
  } catch (error) {
    if (error instanceof JmError) return failure(false, error.code, error.message)
    throw error
  }
}

export function parseOptionalSegmentsField(
  record: Record<string, unknown>,
): JmParsed<ManualSegmentInput[] | undefined> {
  if (!Object.hasOwn(record, 'segments')) return { ok: true, value: undefined }
  return manualSegmentsValue(record.segments)
}

export type VersionedTaskInput = { expectedVersion: number }

export function parseVersionBody(body: unknown): JmParsed<VersionedTaskInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['expectedVersion'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validExpectedVersion(record.expectedVersion)) return failure()
  return { ok: true, value: { expectedVersion: record.expectedVersion } }
}

export type ManualSegmentsBodyInput = {
  expectedVersion: number
  segments: ManualSegmentInput[]
}

export function parseManualSegmentsBody(body: unknown): JmParsed<ManualSegmentsBodyInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['expectedVersion', 'segments'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validExpectedVersion(record.expectedVersion) || !Object.hasOwn(record, 'segments')) {
    return failure()
  }
  const segments = manualSegmentsValue(record.segments)
  if (!segments.ok) return segments
  return {
    ok: true,
    value: { expectedVersion: record.expectedVersion, segments: segments.value },
  }
}

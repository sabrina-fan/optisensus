import type { JmJsonValue, JmSegment } from './types.ts'

const JM_MAX_SEGMENT_COUNT = 2000
const JM_MAX_SEGMENTS_JSON = 1_000_000
const MAX_JSON_DEPTH = 20

type JmParseFailure = { ok: false; tampered: boolean }
type JmParsed<T> = { ok: true; value: T } | JmParseFailure

function failure(): JmParseFailure {
  return { ok: false, tampered: false }
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function cloneArray(
  value: readonly unknown[],
  depth: number,
): { ok: true; value: JmJsonValue[] } | { ok: false } {
  const items: JmJsonValue[] = []
  for (const item of value) {
    const cloned = jsonClone(item, depth + 1)
    if (!cloned.ok) return cloned
    items.push(cloned.value)
  }
  return { ok: true, value: items }
}

function cloneObject(
  value: Record<string, unknown>,
  depth: number,
): { ok: true; value: JmJsonValue } | { ok: false } {
  const entries: [string, JmJsonValue][] = []
  for (const [key, entry] of Object.entries(value)) {
    const cloned = jsonClone(entry, depth + 1)
    if (!cloned.ok) return cloned
    entries.push([key, cloned.value])
  }
  return { ok: true, value: Object.fromEntries(entries) }
}

function jsonClone(value: unknown, depth = 0): { ok: true; value: JmJsonValue } | { ok: false } {
  if (depth > MAX_JSON_DEPTH) return { ok: false }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return { ok: true, value }
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { ok: true, value } : { ok: false }
  }
  if (Array.isArray(value)) return cloneArray(value, depth)
  if (typeof value === 'object') {
    return cloneObject(value as Record<string, unknown>, depth)
  }
  return { ok: false }
}

export function parseSegments(raw: unknown): JmParsed<JmSegment[]> {
  if (raw === undefined) return { ok: true, value: [] }
  if (!Array.isArray(raw) || raw.length > JM_MAX_SEGMENT_COUNT) return failure()
  const segments: JmSegment[] = []
  for (const item of raw) {
    const record = recordOf(item)
    if (!record) return failure()
    const cloned = jsonClone(record)
    if (!cloned.ok || !recordOf(cloned.value)) return failure()
    segments.push(cloned.value as JmSegment)
  }
  if (JSON.stringify(segments).length > JM_MAX_SEGMENTS_JSON) return failure()
  return { ok: true, value: segments }
}

export function storedSegments(value: unknown): JmSegment[] {
  const parsed = parseSegments(value)
  if (!parsed.ok) throw new Error('JM 任务分段记录损坏')
  return parsed.value
}

function truthyFile(value: JmJsonValue | undefined): boolean {
  return value !== undefined && value !== null && value !== false && value !== '' && value !== 0
}

export function isTaskLocked(task: { spent: number; segments: JmSegment[] }): boolean {
  if (task.spent !== 0) return true
  return task.segments.some((segment) => truthyFile(segment.file))
}

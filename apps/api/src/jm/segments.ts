import { JmError } from './errors.ts'
import { failure, recordOf, type JmParsed } from './values.ts'
import { JM_PROMPT_TEXT_BUDGET } from './prompt-budget.ts'
import { isFrozenSegment } from './tour/segment-model.ts'
import type { JmJsonValue, JmSegment } from './types.ts'

const JM_MAX_SEGMENT_COUNT = 2000
const JM_MAX_SEGMENTS_JSON = 1_000_000
const MAX_JSON_DEPTH = 20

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

function cloneSegments(raw: unknown): JmParsed<JmSegment[]> {
  if (raw === undefined) return { ok: true, value: [] }
  if (!Array.isArray(raw)) return failure()
  if (raw.length > JM_MAX_SEGMENT_COUNT)
    return failure(false, 'INVALID_JM_INPUT', `分段数量不能超过${JM_MAX_SEGMENT_COUNT}段`)
  const segments: JmSegment[] = []
  for (const item of raw) {
    const record = recordOf(item)
    if (!record) return failure()
    const cloned = jsonClone(record)
    if (!cloned.ok || !recordOf(cloned.value)) return failure()
    segments.push(cloned.value as JmSegment)
  }
  return { ok: true, value: segments }
}

export function parseSegments(raw: unknown): JmParsed<JmSegment[]> {
  const parsed = cloneSegments(raw)
  if (parsed.ok && JSON.stringify(parsed.value).length > JM_MAX_SEGMENTS_JSON) {
    return failure(false, 'INVALID_JM_INPUT', `分段数据不能超过${JM_MAX_SEGMENTS_JSON}字符`)
  }
  return parsed
}

// 输入一律全量计数。存储时仅为每段物化的提示词和顺序编号单列额度，
// 超长草稿的超额部分仍占普通分段预算，不截断正文，也不能借用其他段的额度。
function fitsStorage(segments: readonly JmSegment[]): boolean {
  let excess = 0
  const data = segments.map((segment, position) => {
    if (typeof segment.prompt !== 'string') return segment
    const { prompt, index, ...rest } = segment
    excess += Math.max(0, JSON.stringify(prompt).length - 2 - JM_PROMPT_TEXT_BUDGET)
    return index === position + 1 ? rest : { ...rest, index }
  })
  return JSON.stringify(data).length + excess <= JM_MAX_SEGMENTS_JSON
}

export function checkSegmentStorage(segments: readonly JmSegment[]): void {
  if (segments.length > JM_MAX_SEGMENT_COUNT || !fitsStorage(segments)) {
    throw new JmError('JM_SEGMENTS_INVALID', '分段或展开后的提示词超出存储上限，请减少分段或精简场景与提示词')
  }
}

export function storedSegments(value: unknown): JmSegment[] {
  const parsed = cloneSegments(value)
  if (!parsed.ok || !fitsStorage(parsed.value)) throw new Error('JM 任务分段记录损坏')
  return parsed.value
}

export function isTaskLocked(task: { spent: number; segments: JmSegment[] }): boolean {
  if (task.spent !== 0) return true
  return task.segments.some(isFrozenSegment)
}

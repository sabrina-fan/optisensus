import { roundHalfEven, splitScript, weightedCount } from './balanced-segments.ts'
import { JmError } from './errors.ts'
import type { ScriptPlan } from './script-planning.ts'
import type { JmSegment, JmTiming } from './types.ts'

export type ManualSegmentInput = { text: string; duration: number }

export type ManualApplyInput = {
  oldSegments: readonly JmSegment[]
  oldScript: string
  nextScript: string
  changedScript: boolean
  provided: readonly ManualSegmentInput[]
}

export type ManualApplyResult = {
  changed: boolean
  script: string
  segments: JmSegment[]
  timing: JmTiming
}

export type PreserveManualInput = {
  script: string
  previous: readonly JmSegment[]
  base: ScriptPlan
  speed: number
}

function segmentFailure(
  message: string,
  code: 'JM_SEGMENTS_INVALID' | 'JM_PLAN_FAILED' = 'JM_SEGMENTS_INVALID',
): never {
  throw new JmError(code, message)
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

export function normalizeManualSegments(raw: unknown): ManualSegmentInput[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 200) {
    segmentFailure('分段数量须为1—200段')
  }
  return raw.map((item, index) => {
    const record = recordOf(item)
    const text = record && typeof record.text === 'string' ? record.text : ''
    const duration = record ? record.duration : undefined
    const validDuration =
      typeof duration === 'number' &&
      Number.isFinite(duration) &&
      Number.isInteger(duration) &&
      duration >= 5 &&
      duration <= 30
    if (text.trim().length === 0 || !validDuration) {
      segmentFailure(`第${index + 1}段须有台词，时长为5—30整秒`)
    }
    return { text, duration: duration as number }
  })
}

function oldPair(segment: JmSegment | undefined): { text: string; duration: number } | undefined {
  if (!segment || typeof segment.text !== 'string' || typeof segment.duration !== 'number') return undefined
  return { text: segment.text, duration: segment.duration }
}

function sameRow(old: JmSegment | undefined, row: ManualSegmentInput): boolean {
  const pair = oldPair(old)
  return pair !== undefined && pair.text === row.text && pair.duration === row.duration
}

function manualRow(row: ManualSegmentInput, index: number, old: JmSegment | undefined): JmSegment {
  const unchanged = sameRow(old, row)
  const source = old && typeof old.text === 'string' && old.text === row.text ? old : undefined
  const extras = source
    ? Object.fromEntries(
        Object.entries(source).filter(
          ([key]) => !['index', 'text', 'duration', 'speech_rate', 'status', 'cost', 'file'].includes(key),
        ),
      )
    : {}
  return {
    ...extras,
    index: index + 1,
    text: row.text,
    duration: row.duration,
    speech_rate: roundHalfEven(weightedCount(row.text) / row.duration, 2),
    status: 'draft',
    cost: 0,
    file: null,
    ...(unchanged ? {} : { manual: true }),
  }
}

function timingOf(script: string, segments: readonly JmSegment[], source: string): JmTiming {
  const total = segments.reduce((sum, segment) => sum + Number(segment.duration), 0)
  return {
    source,
    total_seconds: total,
    segments: segments.length,
    speech_rate: total > 0 ? roundHalfEven(weightedCount(script) / total, 2) : 0,
  }
}

export function applyManualSegments(input: ManualApplyInput): ManualApplyResult {
  const changed =
    input.provided.length !== input.oldSegments.length ||
    input.provided.some((row, index) => !sameRow(input.oldSegments[index], row))
  if (!changed) {
    const segmentCopies = input.oldSegments.map((segment) => ({ ...segment }))
    return {
      changed: false,
      script: input.oldScript,
      segments: segmentCopies,
      timing: timingOf(input.oldScript, segmentCopies, '手动分段，分镜保持'),
    }
  }
  const joined = input.provided.map((row) => row.text).join('')
  if (input.changedScript && input.nextScript !== joined) {
    segmentFailure('整篇文案和分段台词同时修改且内容不同，请先将两处文案核对一致；本次未保存，所有编辑仍保留')
  }
  const segments = input.provided.map((row, index) => manualRow(row, index, input.oldSegments[index]))
  return {
    changed: true,
    script: joined,
    segments,
    timing: timingOf(joined, segments, '手动分段，分镜保持'),
  }
}

function manualEligible(segment: JmSegment): boolean {
  if (segment.manual !== true) return false
  if (typeof segment.text !== 'string' || segment.text.trim().length === 0) return false
  return (
    typeof segment.duration === 'number' &&
    Number.isInteger(segment.duration) &&
    segment.duration >= 5 &&
    segment.duration <= 30
  )
}

function preservedSegment(segment: JmSegment, index: number): JmSegment {
  const text = typeof segment.text === 'string' ? segment.text : ''
  const duration = Number(segment.duration)
  return {
    ...segment,
    index,
    manual: true,
    speech_rate: roundHalfEven(weightedCount(text) / duration, 2),
  }
}

function preservedSource(source: string): string {
  const suffix = '，完整句子优先'
  return source.endsWith(suffix)
    ? `${source.slice(0, -suffix.length)}，已保留手动分段${suffix}`
    : `${source}，已保留手动分段`
}

function planWithTiming(
  segments: JmSegment[],
  script: string,
  baseTiming: JmTiming,
): { segments: JmSegment[]; timing: JmTiming } {
  const timing = timingOf(script, segments, preservedSource(baseTiming.source))
  return { segments, timing }
}

function segmentText(segment: JmSegment): string {
  return typeof segment.text === 'string' ? segment.text : ''
}

type ManualPlacement = { start: number; end: number; manual: JmSegment }

function locateManuals(script: string, previous: readonly JmSegment[]): ManualPlacement[] | null {
  const placements: ManualPlacement[] = []
  let cursor = 0
  // Unedited rows also consume their span. Otherwise an identical earlier line steals a manual edit.
  for (const row of previous) {
    const text = segmentText(row)
    const start = script.indexOf(text, cursor)
    const manual = manualEligible(row)
    if (start < 0) {
      if (manual) return null
      continue
    }
    cursor = start + text.length
    if (manual) placements.push({ start, end: cursor, manual: row })
  }
  return placements.length > 0 ? placements : null
}

function preserveExact(input: PreserveManualInput, placements: readonly ManualPlacement[]) {
  const atOffset = new Map(placements.map(({ start, manual }) => [start, manual]))
  let offset = 0
  const kept = input.base.segments.map((segment, index) => {
    const manual = atOffset.get(offset)
    const start = offset
    offset += segment.text.length
    if (!manual || manual.text !== segment.text) return { ...segment }
    atOffset.delete(start)
    return preservedSegment(manual, index + 1)
  })
  return atOffset.size === 0 ? planWithTiming(kept, input.script, input.base.timing) : null
}

function appendGap(output: JmSegment[], gap: string, speed: number): string {
  if (weightedCount(gap) === 0) {
    const last = output.at(-1)
    if (!last) return gap
    last.text = segmentText(last) + gap
    return ''
  }
  // splitScript trims its input. Put the original boundary whitespace back on the adjoining rows.
  const planned = splitScript({ text: gap, seconds: 30, speed })
  const first = planned[0]!
  const last = planned.at(-1)!
  first.text = gap.slice(0, gap.length - gap.trimStart().length) + first.text
  last.text += gap.slice(gap.trimEnd().length)
  output.push(...planned)
  return ''
}

function preserveSubstring(input: PreserveManualInput, placements: readonly ManualPlacement[]) {
  const output: JmSegment[] = []
  let cursor = 0
  for (const { start, end, manual } of placements) {
    const prefix = appendGap(output, input.script.slice(cursor, start), input.speed)
    const preserved = preservedSegment(manual, output.length + 1)
    preserved.text = prefix + segmentText(preserved)
    output.push(preserved)
    cursor = end
  }
  appendGap(output, input.script.slice(cursor), input.speed)
  const renumbered = output.map((segment, index) => ({ ...segment, index: index + 1 }))
  return planWithTiming(renumbered, input.script, input.base.timing)
}

export function preserveManualSegments(input: PreserveManualInput) {
  const placements = locateManuals(input.script, input.previous)
  if (!placements) return input.base
  return preserveExact(input, placements) ?? preserveSubstring(input, placements)
}

import { JmError } from '../errors.ts'
import type { JmSegment } from '../types.ts'
import { areaOf } from './catalog.ts'
import { actionFor, prepareAutoEnding } from './ending.ts'
import { deepClone, stableStringify } from './json.ts'
import { applyDefaultPacing, pacingSummary } from './pacing.ts'
import { chooseShotEnd, buildPrompt, buildShots, validateWork } from './rules.ts'
import { buildWork, isFrozenSegment, segmentFromWork } from './segment-model.ts'
import type { TourSettings } from './types.ts'
import type { WorkSegment } from './segment-model.ts'

export type OptimizeInput = {
  kind: string
  script: string
  speed: number
  spent: number
  settings: TourSettings
  segments: readonly JmSegment[]
}

export type OptimizeResult = {
  segments: JmSegment[]
  updatedSegments: number[]
  unchangedSegments: number[]
  spent: number
  pacing: ReturnType<typeof pacingSummary>
}

function refreshCatalog(item: WorkSegment): void {
  const area = areaOf(item.tour.theme, item.tour.area)
  if (!area) return
  item.tour.title = area.title
  item.tour.description = area.description
}

function finalizePending(
  work: readonly WorkSegment[],
  pending: ReadonlySet<number>,
  settings: TourSettings,
  script: string,
): void {
  for (const item of work) {
    if (pending.has(item.position)) item.tour.action = actionFor(work, item.position)
  }
  for (const item of work) {
    if (pending.has(item.position)) item.tour.shots = buildShots(work, item)
  }
  for (const item of work) {
    if (!pending.has(item.position)) continue
    const manual = item.raw.prompt_override
    item.prompt =
      typeof manual === 'string' && manual.trim() ? manual : buildPrompt(work, item, settings, script)
  }
}

function pendingPositions(segments: readonly JmSegment[]): Set<number> {
  const pending = new Set<number>()
  segments.forEach((segment, position) => {
    if (!isFrozenSegment(segment)) pending.add(position)
  })
  return pending
}

function reframeEndFor(item: WorkSegment, work: readonly WorkSegment[]): void {
  if (item.tour.cut_policy !== 'reframe' || item.tour.shot_end_area) return
  const end = chooseShotEnd(work, item.position)
  if (end) item.tour.shot_end_area = end
  else {
    item.tour.cut_policy = 'continuous'
    item.tour.cut_reason = ''
  }
}

function refreshPending(work: readonly WorkSegment[], pending: ReadonlySet<number>): void {
  for (const item of work) {
    if (pending.has(item.position)) refreshCatalog(item)
  }
}

function fillPendingReframes(work: readonly WorkSegment[], pending: ReadonlySet<number>): void {
  for (const item of work) {
    if (pending.has(item.position)) reframeEndFor(item, work)
  }
}

function settlePendingEnding(work: WorkSegment[], pending: ReadonlySet<number>, adaptive: boolean): void {
  const lastPending = pending.has(work.length - 1)
  if (lastPending) prepareAutoEnding(work, true)
  applyDefaultPacing(work, adaptive, chooseShotEnd)
  if (lastPending) {
    prepareAutoEnding(work, true)
    const last = work.at(-1)
    if (last) reframeEndFor(last, work)
  }
}

export function optimizePendingTour(input: OptimizeInput): OptimizeResult {
  if (input.kind !== 'tour') {
    throw new JmError('JM_TOUR_NOT_ENABLED', '此功能用于场景带看模式')
  }
  const original = input.segments
  const pending = pendingPositions(original)
  if (pending.size === 0) {
    throw new JmError('JM_TOUR_NO_PENDING', '没有未生成的片段；已付费片段请预览后再决定是否重新制作')
  }
  const work = buildWork(original.map((segment) => deepClone(segment)))
  refreshPending(work, pending)
  fillPendingReframes(work, pending)
  settlePendingEnding(work, pending, input.settings.shot_pacing === 'adaptive')
  validateWork(work)
  finalizePending(work, pending, input.settings, input.script)
  const segments = work.map((item, position) =>
    pending.has(position) ? segmentFromWork(item) : deepClone(original[position]!),
  )
  const compared = compareSegments(original, segments)
  return {
    segments,
    updatedSegments: compared.updatedSegments,
    unchangedSegments: compared.unchangedSegments,
    spent: input.spent,
    pacing: pacingSummary(work, input.settings.shot_pacing === 'adaptive'),
  }
}

export function compareSegments(
  before: readonly JmSegment[],
  after: readonly JmSegment[],
): { updatedSegments: number[]; unchangedSegments: number[] } {
  const updatedSegments: number[] = []
  const unchangedSegments: number[] = []
  const count = Math.max(before.length, after.length)
  for (let position = 0; position < count; position += 1) {
    const left = before[position]
    const right = after[position]
    if (left && right && stableStringify(left) === stableStringify(right)) {
      unchangedSegments.push(position)
    } else {
      updatedSegments.push(position)
    }
  }
  return { updatedSegments, unchangedSegments }
}

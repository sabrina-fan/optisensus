import { JmError } from '../errors.ts'
import type { JmSegment } from '../types.ts'
import { THEMES, allowedOutfits, areaOf } from './catalog.ts'
import { actionFor, endingRole, finishPose, prepareAutoEnding, supports } from './ending.ts'
import { deepClone, stableStringify } from './json.ts'
import { applyDefaultPacing, pacingSummary } from './pacing.ts'
import { chooseShotEnd, buildPrompt, buildShots, validateWork } from './rules.ts'
import { routeDestinations, routeProfile } from './routes.ts'
import { buildWork, cloneTour, isFrozenSegment, readTourData, segmentFromWork } from './segment-model.ts'
import { partitionText, shotOptions } from './shots.ts'
import type { TourPlanData, TourSettings, TourThemeId } from './types.ts'
import type { WorkSegment } from './segment-model.ts'

const OPTIMIZE_CUT_REASON = '优化路线：整句结束后切到相邻区域，省略中间路程'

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

function signatureOf(data: TourPlanData): string {
  return stableStringify({
    theme: data.theme,
    area: data.area,
    movement: data.movement,
    end_area: data.end_area,
    cut_policy: data.cut_policy,
    shot_end_area: data.shot_end_area,
    ending_pose: data.ending_pose,
    outfit_mode: data.outfit_mode,
    camera: data.camera,
  })
}

function refreshCatalog(item: WorkSegment): void {
  const area = areaOf(item.tour.theme, item.tour.area)
  if (!area) return
  item.tour.title = area.title
  item.tour.description = area.description
}

function tryChange(
  item: WorkSegment,
  work: readonly WorkSegment[],
  mutate: (data: TourPlanData) => void,
): boolean {
  const saved = cloneTour(item.tour)
  mutate(item.tour)
  try {
    validateWork(work)
    return true
  } catch (error) {
    if (!(error instanceof JmError)) throw error
    item.tour = saved
    return false
  }
}

function tryWalk(item: WorkSegment, work: readonly WorkSegment[]): boolean {
  const data = item.tour
  if (data.movement === 'walk') {
    return tryChange(item, work, (next) => {
      next.movement = 'stay'
      next.end_area = ''
    })
  }
  if (endingRole(work, item.position) === 'closing') return false
  const ends = routeDestinations(data.theme, data.area).filter((end) => {
    const profile = routeProfile(data.theme, data.area, end)
    return (
      profile !== null &&
      item.duration >= profile.min_seconds &&
      allowedOutfits(data.theme, end).includes(data.outfit_mode)
    )
  })
  for (const end of ends) {
    const changed = tryChange(item, work, (next) => {
      next.movement = 'walk'
      next.end_area = end
      next.cut_policy = 'continuous'
      next.shot_end_area = ''
      next.cut_reason = ''
    })
    if (changed) return true
  }
  return false
}

function shotEndsFor(item: WorkSegment, work: readonly WorkSegment[]): string[] {
  const data = item.tour
  let ends = shotOptions(data.theme, data.area, data.outfit_mode)
  if (endingRole(work, item.position) === 'closing') {
    const previous = work.at(-2)
    if (previous) {
      const pose = finishPose(previous)
      ends = ends.filter((end) => supports(end, pose))
    }
  }
  return ends
}

function tryReframe(item: WorkSegment, work: readonly WorkSegment[]): boolean {
  const data = item.tour
  if (data.cut_policy === 'reframe') {
    return tryChange(item, work, (next) => {
      next.cut_policy = 'continuous'
      next.shot_end_area = ''
      next.cut_reason = ''
    })
  }
  if (data.movement === 'walk' || item.duration < 12) return false
  if (partitionText(item.text, 2, item.duration).length !== 2) return false
  for (const end of shotEndsFor(item, work)) {
    const changed = tryChange(item, work, (next) => {
      next.cut_policy = 'reframe'
      next.shot_end_area = end
      next.cut_reason = OPTIMIZE_CUT_REASON
    })
    if (changed) return true
  }
  return false
}

function outfitFor(theme: string, area: string, current: string): string {
  const allowed = allowedOutfits(theme, area)
  if (allowed.includes(current)) return current
  if (allowed.includes('base')) return 'base'
  return allowed[0] ?? 'base'
}

function cameraFor(area: string, current: string): 'selfie' | 'follow' {
  if (area === 'pool_inside') return 'selfie'
  if (area === 'pool_edge') return 'follow'
  return current === 'selfie' ? 'selfie' : 'follow'
}

function tryArea(item: WorkSegment, work: readonly WorkSegment[]): boolean {
  const data = item.tour
  const theme = data.theme as TourThemeId
  const themeAreas = THEMES[theme]?.areas ?? []
  const currentIndex = themeAreas.findIndex((area) => area.id === data.area)
  const ordered = [...themeAreas.slice(currentIndex + 1), ...themeAreas.slice(0, Math.max(0, currentIndex))]
  for (const area of ordered) {
    if (area.id === data.area) continue
    if (endingRole(work, item.position) === 'closing') {
      const previous = work.at(-2)
      if (previous && !supports(area.id, finishPose(previous))) continue
    }
    const outfit = outfitFor(theme, area.id, data.outfit_mode)
    const changed = tryChange(item, work, (next) => {
      next.area = area.id
      next.title = area.title
      next.description = area.description
      next.outfit_mode = outfit
      if (outfit !== 'custom') next.outfit_custom = ''
      next.camera = cameraFor(area.id, next.camera)
      next.movement = 'stay'
      next.end_area = ''
      next.cut_policy = 'continuous'
      next.shot_end_area = ''
      next.cut_reason = ''
    })
    if (changed) return true
  }
  return false
}

function tryEndingPose(item: WorkSegment, work: readonly WorkSegment[]): boolean {
  const data = item.tour
  if (endingRole(work, item.position) !== 'closing') return false
  const order = ['auto', 'standing', 'seated'] as const
  const start = order.indexOf(data.ending_pose)
  for (let offset = 1; offset < order.length; offset += 1) {
    const pose = order[(start + offset) % order.length]!
    const changed = tryChange(item, work, (next) => {
      next.ending_pose = pose
    })
    if (changed) return true
  }
  return false
}

function tryCamera(item: WorkSegment, work: readonly WorkSegment[]): boolean {
  const data = item.tour
  if (data.area === 'pool_inside' || data.area === 'pool_edge') return false
  const next = data.camera === 'selfie' ? 'follow' : 'selfie'
  return tryChange(item, work, (nextData) => {
    nextData.camera = next
  })
}

function changeRoute(item: WorkSegment, work: readonly WorkSegment[]): void {
  if (tryWalk(item, work)) return
  if (tryReframe(item, work)) return
  if (tryArea(item, work)) return
  if (tryEndingPose(item, work)) return
  if (tryCamera(item, work)) return
  throw new JmError('JM_TOUR_PLAN_INVALID', '无法为该片段生成不同的带看路线，请调整场景或时长')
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
    if (pending.has(item.position)) item.prompt = buildPrompt(work, item, settings, script)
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

function applyPendingRouteChanges(
  work: readonly WorkSegment[],
  pending: ReadonlySet<number>,
  beforeSignatures: readonly string[],
): void {
  for (const item of work) {
    if (!pending.has(item.position)) continue
    if (signatureOf(item.tour) === beforeSignatures[item.position]) changeRoute(item, work)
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
  const beforeSignatures = original.map((segment) => {
    const data = readTourData(segment)
    return data ? signatureOf(data) : ''
  })
  refreshPending(work, pending)
  fillPendingReframes(work, pending)
  settlePendingEnding(work, pending, input.settings.shot_pacing === 'adaptive')
  validateWork(work)
  applyPendingRouteChanges(work, pending, beforeSignatures)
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

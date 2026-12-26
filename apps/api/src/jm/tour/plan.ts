import { JmError } from '../errors.ts'
import type { JmSegment } from '../types.ts'
import { THEMES, allowedOutfits, areaOf } from './catalog.ts'
import { prepareAutoEnding } from './ending.ts'
import { detectTheme, pickArea, recommendRoute } from './itinerary.ts'
import { isJsonRecord, textOr } from './json.ts'
import { applyDefaultPacing } from './pacing.ts'
import { chooseShotEnd, finalizeWork, validateWork } from './rules.ts'
import {
  buildWork,
  isFrozenSegment,
  readTourData,
  segmentDuration,
  segmentFromWork,
  segmentText,
  type WorkSegment,
} from './segment-model.ts'
import { validateRoute } from './routes.ts'
import type { TourPlanData, TourSettings, TourThemeId } from './types.ts'

export function isTourSegmentFrozen(segment: JmSegment): boolean {
  return isFrozenSegment(segment)
}

export function isTourTaskLocked(task: { spent: number; segments: readonly JmSegment[] }): boolean {
  if (task.spent !== 0) return true
  return task.segments.some(isFrozenSegment)
}

function cameraForArea(area: string, settings: TourSettings): 'selfie' | 'follow' {
  if (area === 'pool_inside') return 'selfie'
  if (area === 'pool_edge') return 'follow'
  return settings.camera
}

function outfitForArea(settings: TourSettings, theme: string, area: string, endArea: string): string {
  let outfit = 'base'
  if (['pool_inside', 'pool_seated', 'pool_edge'].includes(area)) outfit = 'pool_water'
  else if (settings.outfit_policy === 'occasional' && area === 'golf') outfit = 'sport'
  else if (settings.outfit_policy === 'occasional' && ['dining', 'restaurant'].includes(area)) {
    outfit = 'elegant'
  }
  if (endArea && !allowedOutfits(theme, endArea).includes(outfit)) outfit = 'base'
  return outfit
}

type TourArea = { id: string; title: string; description: string }

function freshPlan(
  theme: TourThemeId,
  area: TourArea,
  settings: TourSettings,
  routeEnd: string,
): TourPlanData {
  return {
    theme,
    area: area.id,
    title: area.title,
    description: area.description,
    camera: cameraForArea(area.id, settings),
    outfit_mode: outfitForArea(settings, theme, area.id, routeEnd),
    outfit_custom: '',
    notes: '',
    movement: routeEnd ? 'walk' : 'stay',
    end_area: routeEnd,
    cut_policy: 'continuous',
    cut_reason: '',
    shot_end_area: '',
    ending_pose: 'auto',
    action: '',
    shots: [],
  }
}

type RoundStyle = Pick<TourPlanData, 'seed' | 'wardrobe'>

function applyRound(tour: TourPlanData, round: RoundStyle, work: WorkSegment[]) {
  const special = ['sport', 'elegant']
  if (special.includes(tour.outfit_mode)) {
    const changed = work.some((item) => special.includes(item.tour.outfit_mode))
    if (changed || round.seed === undefined || round.seed % 4 !== 0) tour.outfit_mode = 'base'
  }
  if (round.seed !== undefined) tour.seed = round.seed
  if (round.wardrobe !== undefined) tour.wardrobe = round.wardrobe
}
function decoratedWork(
  segments: readonly JmSegment[],
  settings: TourSettings,
  round: RoundStyle,
): WorkSegment[] {
  const seen = new Map<string, Set<string>>()
  const work: WorkSegment[] = []
  let previousTheme: TourThemeId | undefined
  segments.forEach((raw, position) => {
    const text = segmentText(raw)
    const duration = segmentDuration(raw)
    const theme =
      settings.route === 'auto' ? detectTheme(text, settings.theme, previousTheme) : settings.theme
    previousTheme = theme
    const areaSeen = seen.get(theme) ?? new Set<string>()
    const route = recommendRoute(theme, text, duration)
    const seed = round.seed ?? 0xe3b0c442
    const chosen = (route && areaOf(theme, route.start)) || pickArea(theme, text, position, areaSeen, seed)
    const areaId = chosen.id
    areaSeen.add(areaId)
    seen.set(theme, areaSeen)
    const tour = freshPlan(theme, chosen, settings, route?.end ?? '')
    applyRound(tour, round, work)
    work.push({
      raw,
      position,
      text,
      duration,
      tour,
      prompt: textOr(raw.prompt),
    })
  })
  return work
}

function settleWork(work: WorkSegment[], settings: TourSettings, script: string): void {
  for (const item of work) {
    if (item.tour.cut_policy === 'reframe' && !item.tour.shot_end_area) {
      const end = chooseShotEnd(work, item.position)
      if (end) item.tour.shot_end_area = end
      else {
        item.tour.cut_policy = 'continuous'
        item.tour.shot_end_area = ''
        item.tour.cut_reason = ''
      }
    }
  }
  validateWork(work)
  finalizeWork(work, settings, script)
}

export function decorateTourSegments(input: {
  round?: RoundStyle
  script: string
  speed: number
  settings: TourSettings
  segments: readonly JmSegment[]
}): JmSegment[] {
  const work = decoratedWork(input.segments, input.settings, input.round ?? {})
  prepareAutoEnding(work, false)
  applyDefaultPacing(work, input.settings.shot_pacing === 'adaptive', chooseShotEnd)
  if (work.at(-1)?.tour.cut_policy === 'reframe' && !work.at(-1)?.tour.shot_end_area) {
    const end = chooseShotEnd(work, work.length - 1)
    if (end) work.at(-1)!.tour.shot_end_area = end
    else {
      work.at(-1)!.tour.cut_policy = 'continuous'
      work.at(-1)!.tour.cut_reason = ''
    }
  }
  settleWork(work, input.settings, input.script)
  return work.map(segmentFromWork)
}

function optionalString(row: Record<string, unknown>, key: string): string | undefined {
  if (!Object.hasOwn(row, key) || row[key] === undefined) return undefined
  if (typeof row[key] !== 'string') {
    throw new JmError('JM_TOUR_PLAN_INVALID', '分镜设置无效')
  }
  return row[key]
}

function rowThemeOf(
  row: Record<string, unknown>,
  previous: TourPlanData | null,
  settings: TourSettings,
): TourThemeId {
  const theme = optionalString(row, 'theme') ?? previous?.theme ?? settings.theme
  if (!THEMES[theme as TourThemeId] || (settings.route === 'theme' && theme !== settings.theme)) {
    throw new JmError('JM_TOUR_PLAN_INVALID', '主题无效；跨主题行程请先启用“按文案推荐行程”')
  }
  return theme as TourThemeId
}

function outfitFallback(requested: string, allowed: readonly string[]): string {
  if (requested !== 'pool') {
    throw new JmError('JM_TOUR_PLAN_INVALID', '本段服装不适用于所选区域，请重新选择')
  }
  return allowed[0] ?? 'base'
}

function inheritedCustom(
  explicit: string | undefined,
  outfitMode: string,
  previous: TourPlanData | null,
): string {
  if (explicit !== undefined) return explicit
  if (previous && outfitMode === previous.outfit_mode) return previous.outfit_custom
  return ''
}

function rowOutfitOf(
  row: Record<string, unknown>,
  previous: TourPlanData | null,
  theme: string,
  areaId: string,
): { outfitMode: string; outfitCustom: string } {
  const requested = optionalString(row, 'outfit_mode') ?? previous?.outfit_mode ?? 'base'
  const allowed = allowedOutfits(theme, areaId)
  const outfitMode = allowed.includes(requested) ? requested : outfitFallback(requested, allowed)
  const outfitCustom = inheritedCustom(optionalString(row, 'outfit_custom'), outfitMode, previous).trim()
  if (Array.from(outfitCustom).length > 1000 || (outfitMode === 'custom' && outfitCustom.length === 0)) {
    throw new JmError('JM_TOUR_PLAN_INVALID', '自定义服装须填写1至1000字')
  }
  return { outfitMode, outfitCustom }
}

type RowBase = {
  theme: TourThemeId
  area: TourArea
  notes: string
  outfitMode: string
  outfitCustom: string
}

function rowBaseOf(
  row: Record<string, unknown>,
  previous: TourPlanData | null,
  settings: TourSettings,
): RowBase {
  const theme = rowThemeOf(row, previous, settings)
  const areaId = optionalString(row, 'area')
  const area = areaId === undefined ? undefined : areaOf(theme, areaId)
  if (!area) throw new JmError('JM_TOUR_PLAN_INVALID', '请在本段主题中选择区域')
  const notes = (optionalString(row, 'notes') ?? previous?.notes ?? '').trim()
  if (Array.from(notes).length > 1000) {
    throw new JmError('JM_TOUR_PLAN_INVALID', '本段补充要求最多1000字')
  }
  const { outfitMode, outfitCustom } = rowOutfitOf(row, previous, theme, area.id)
  return { theme, area, notes, outfitMode, outfitCustom }
}

function cameraOfRow(
  row: Record<string, unknown>,
  previous: TourPlanData | null,
  areaId: string,
  settings: TourSettings,
): 'selfie' | 'follow' {
  const requested = optionalString(row, 'camera') ?? previous?.camera ?? settings.camera
  if (requested !== 'selfie' && requested !== 'follow') {
    throw new JmError('JM_TOUR_PLAN_INVALID', '本段拍摄方式无效')
  }
  if (areaId === 'pool_inside') return 'selfie'
  return areaId === 'pool_edge' ? 'follow' : requested
}

type RowContext = {
  row: Record<string, unknown>
  theme: TourThemeId
  areaId: string
  previous: TourPlanData | null
  outfitMode: string
}

function endAreaOfRow(context: RowContext, movement: string, duration: number): string {
  const { row, theme, areaId, previous, outfitMode } = context
  const requested = optionalString(row, 'end_area') ?? previous?.end_area ?? ''
  const endArea = validateRoute(theme, areaId, movement, requested, duration)
  if (endArea && !allowedOutfits(theme, endArea).includes(outfitMode)) {
    throw new JmError(
      'JM_TOUR_PLAN_INVALID',
      '所选服装不适合路线终点，请换用两处均适用的服装；换装只能在分段切镜时发生',
    )
  }
  return endArea
}

function cutOfRow(row: Record<string, unknown>, previous: TourPlanData | null, unchanged: boolean) {
  return {
    cutPolicy: (optionalString(row, 'cut_policy') ??
      (unchanged ? previous!.cut_policy : 'continuous')) as TourPlanData['cut_policy'],
    cutReason: optionalString(row, 'cut_reason') ?? (unchanged ? previous!.cut_reason : ''),
    shotEnd: optionalString(row, 'shot_end_area') ?? (unchanged ? previous!.shot_end_area : ''),
    endingPose: (optionalString(row, 'ending_pose') ??
      (unchanged ? previous!.ending_pose : 'auto')) as TourPlanData['ending_pose'],
  }
}

function planFromRow(
  settings: TourSettings,
  segment: JmSegment,
  row: unknown,
  position: number,
): WorkSegment {
  if (!isJsonRecord(row)) throw new JmError('JM_TOUR_PLAN_INVALID', '分镜设置无效')
  const previous = readTourData(segment)
  const base = rowBaseOf(row, previous, settings)
  const unchanged = previous !== null && previous.area === base.area.id && previous.theme === base.theme
  const duration = segmentDuration(segment)
  const movement = optionalString(row, 'movement') ?? (unchanged ? previous!.movement : 'stay')
  const context: RowContext = {
    row,
    theme: base.theme,
    areaId: base.area.id,
    previous,
    outfitMode: base.outfitMode,
  }
  const endArea = endAreaOfRow(context, movement, duration)
  const cut = cutOfRow(row, previous, unchanged)
  const data: TourPlanData = {
    ...(previous?.seed === undefined ? {} : { seed: previous.seed }),
    ...(previous?.wardrobe ? { wardrobe: previous.wardrobe } : {}),
    theme: base.theme,
    area: base.area.id,
    title: base.area.title,
    description: base.area.description,
    camera: cameraOfRow(row, previous, base.area.id, settings),
    outfit_mode: base.outfitMode,
    outfit_custom: base.outfitCustom,
    notes: base.notes,
    movement: movement as TourPlanData['movement'],
    end_area: endArea,
    cut_policy: cut.cutPolicy,
    cut_reason: cut.cutReason,
    shot_end_area: cut.shotEnd,
    ending_pose: cut.endingPose,
    action: '',
    shots: [],
  }
  return {
    raw: segment,
    position,
    text: segmentText(segment),
    duration,
    tour: data,
    prompt: textOr(segment.prompt),
  }
}

export function applyTourPlan(input: {
  round?: RoundStyle
  script: string
  settings: TourSettings
  segments: readonly JmSegment[]
  rows: readonly unknown[]
}): JmSegment[] {
  if (!Array.isArray(input.rows) || input.rows.length !== input.segments.length) {
    throw new JmError('JM_TOUR_PLAN_INVALID', '分镜数量与分段不一致')
  }
  const work = input.segments.map((segment, position) =>
    planFromRow(input.settings, segment, input.rows[position], position),
  )
  if (input.round) for (const item of work) Object.assign(item.tour, input.round)
  settleWork(work, input.settings, input.script)
  return work.map(segmentFromWork)
}

export function validateTourState(
  _settings: TourSettings,
  _script: string,
  segments: readonly JmSegment[],
): void {
  validateWork(buildWork(segments))
}

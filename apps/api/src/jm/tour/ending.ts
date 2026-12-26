import { JmError } from '../errors.ts'
import { THEMES, allowedOutfits } from './catalog.ts'
import { areaAction } from './catalog-options.ts'
import type { WorkSegment } from './segment-model.ts'
import { isFrozenSegment } from './segment-model.ts'
import type { TourThemeId } from './types.ts'

const ENDING_LABELS = { standing: '站拍', seated: '坐拍' } as const
const SEATS = new Set([
  'saloon',
  'living',
  'lounge',
  'cabin',
  'terrace',
  'study',
  'deck',
  'pool_seated',
  'pool_edge',
  'car_inside',
  'bookstore',
  'restaurant',
  'view',
  'upper',
  'dining',
  'cafe',
])
const FIXED: Record<string, 'standing' | 'seated'> = {
  car_inside: 'seated',
  pool_seated: 'seated',
  pool_inside: 'standing',
  car_exit: 'standing',
}

export type EndingPlan = {
  role: 'closing' | 'penultimate'
  posture: 'standing' | 'seated'
  label: string
  previous_position: number
  closing_position: number
  compatible: boolean
}

export type EndingRole = 'closing' | 'penultimate' | ''

export function endingRole(work: readonly WorkSegment[], position: number): EndingRole {
  if (work.length < 2) return ''
  if (position === work.length - 2) return 'penultimate'
  if (position === work.length - 1) return 'closing'
  return ''
}

function poseFromText(text: string): 'standing' | 'seated' {
  const cleaned = text.replace(/(?:不要|不能|不|勿)[^，。；;]*/gu, '')
  const seated = /坐稳|坐着|坐拍|坐姿|坐下|坐在|坐正|原座位/u.exec(cleaned)
  const standing = /起身|站稳|站着|站拍|站姿|站直|慢走|走到|走两|走几|五六步/u.exec(cleaned)
  const cues: { at: number; pose: 'standing' | 'seated' }[] = []
  if (seated) cues.push({ at: seated.index, pose: 'seated' })
  if (standing) cues.push({ at: standing.index, pose: 'standing' })
  if (cues.length === 0) return 'standing'
  cues.sort((left, right) => left.at - right.at)
  return cues.at(-1)!.pose
}

export function supports(area: string, pose: 'standing' | 'seated'): boolean {
  if (area in FIXED) return FIXED[area] === pose
  return pose === 'standing' || SEATS.has(area)
}

function endingChoice(chosen: string): 'auto' | 'standing' | 'seated' {
  if (chosen === 'auto' || chosen === 'standing' || chosen === 'seated') return chosen
  throw new JmError('JM_TOUR_PLAN_INVALID', '收尾姿态无效')
}

function reframePose(end: string, frozen: boolean): 'standing' | 'seated' {
  const fixed = FIXED[end]
  if (fixed) return fixed
  const seatedEnds = ['pool_edge', 'dining', 'restaurant', 'cafe', 'view']
  return frozen && seatedEnds.includes(end) ? 'seated' : 'standing'
}

function frozenPose(data: WorkSegment['tour']): 'standing' | 'seated' {
  if (data.area === 'dining' || data.area === 'restaurant') return 'seated'
  return poseFromText(data.action)
}

export function finishPose(item: WorkSegment): 'standing' | 'seated' {
  const data = item.tour
  const chosen = endingChoice(data.ending_pose)
  if (chosen !== 'auto') return chosen
  if (data.cut_policy === 'reframe' && data.shot_end_area) {
    return reframePose(data.shot_end_area, isFrozenSegment(item.raw))
  }
  const fixed = FIXED[data.area]
  if (fixed) return fixed
  if (data.movement === 'walk') return 'standing'
  if (isFrozenSegment(item.raw)) return frozenPose(data)
  return 'standing'
}

export function endingPlan(work: readonly WorkSegment[], position: number): EndingPlan | null {
  const role = endingRole(work, position)
  if (!role) return null
  const previous = work.at(-2)!
  const last = work.at(-1)!
  const posture = finishPose(previous)
  return {
    role,
    posture,
    label: ENDING_LABELS[posture],
    previous_position: previous.position,
    closing_position: last.position,
    compatible: supports(last.tour.area, posture),
  }
}

export function actionFor(
  work: readonly WorkSegment[],
  position: number,
  area?: string,
  closingOnly = false,
): string {
  const item = work[position]
  if (!item) return areaAction(area ?? '', null)
  const plan = endingPlan(work, position)
  const posture = plan && (plan.role === 'closing' || !closingOnly) ? plan.posture : null
  return areaAction(area ?? item.tour.area, posture)
}

function previousEndArea(previous: WorkSegment): string {
  const endData = previous.tour
  return endData.cut_policy === 'reframe' && endData.shot_end_area ? endData.shot_end_area : endData.area
}

function ensurePreviousEnding(previous: WorkSegment, pose: 'standing' | 'seated'): void {
  if (!supports(previousEndArea(previous), pose)) {
    throw new JmError(
      'JM_TOUR_PLAN_INVALID',
      '倒数第二段收尾姿态与当前场景支撑不符，请改选自动姿态或合适区域',
    )
  }
  if (previous.tour.movement === 'walk' && pose === 'seated') {
    throw new JmError(
      'JM_TOUR_PLAN_INVALID',
      '当前跨区走动路线以站稳结束；如需坐拍收尾，请改为有座位的区域内活动',
    )
  }
}

function ensureLastEnding(last: WorkSegment, pose: 'standing' | 'seated'): void {
  if (!supports(last.tour.area, pose)) {
    throw new JmError(
      'JM_TOUR_PLAN_INVALID',
      `结尾需承接上一段的${ENDING_LABELS[pose]}，当前结尾区域不适合；请换合适区域，或调整倒数第二段收尾姿态，不会强行加椅子或改变池内支撑`,
    )
  }
  if (last.tour.movement === 'walk') {
    throw new JmError(
      'JM_TOUR_PLAN_INVALID',
      '结尾保持上一段同类站坐姿态，暂不安排跨区长走动；请将最后一段改为留在本区域自然收尾',
    )
  }
  if (last.tour.cut_policy !== 'continuous' && last.tour.cut_policy !== 'reframe') {
    throw new JmError('JM_TOUR_PLAN_INVALID', '结尾需平缓承接并连续收束，请关闭最后一段的段内例外硬切')
  }
}

export function validateEnding(work: readonly WorkSegment[]): void {
  for (const item of work) endingChoice(item.tour.ending_pose)
  if (work.length < 2) return
  const previous = work.at(-2)!
  const last = work.at(-1)!
  const pose = finishPose(previous)
  ensurePreviousEnding(previous, pose)
  ensureLastEnding(last, pose)
}

function outfitForArea(theme: string, area: string, current: string): string {
  if (allowedOutfits(theme, area).includes(current)) return current
  return ['pool_inside', 'pool_seated', 'pool_edge'].includes(area) ? 'pool_water' : 'base'
}

function cameraForArea(area: string, current: string): 'selfie' | 'follow' {
  if (area === 'pool_inside') return 'selfie'
  if (area === 'pool_edge') return 'follow'
  return current === 'selfie' ? 'selfie' : 'follow'
}

export function prepareAutoEnding(work: WorkSegment[], preserveCuts = false): void {
  if (work.length < 2) return
  const previous = work.at(-2)!
  const last = work.at(-1)!
  const pose = finishPose(previous)
  const data = last.tour
  if (!supports(data.area, pose)) {
    let theme = data.theme
    let candidate = THEMES[theme]?.areas.find((area) => supports(area.id, pose))
    if (!candidate) {
      theme = previous.tour.theme
      candidate = THEMES[theme]?.areas.find((area) => area.id === previous.tour.area)
    }
    if (candidate) {
      data.theme = theme as TourThemeId
      data.area = candidate.id
      data.title = candidate.title
      data.description = candidate.description
      data.outfit_mode = outfitForArea(theme, candidate.id, data.outfit_mode)
      if (data.outfit_mode !== 'custom') data.outfit_custom = ''
      data.camera = cameraForArea(candidate.id, data.camera)
    }
  }
  if (!preserveCuts) {
    data.movement = 'stay'
    data.end_area = ''
    data.cut_policy = 'continuous'
    data.cut_reason = ''
  }
}

export function endingPrompt(work: readonly WorkSegment[], position: number): string {
  const plan = endingPlan(work, position)
  if (!plan) return ''
  const common =
    '【最后两段动作衔接】倒数第二段以' +
    plan.label +
    '自然收稳，结尾段从同类姿态开始并保持；可换场景，以自然表情和步伐收稳，不突然起坐或变换机位。场景可换，人物身体状态与动作幅度平缓承接；机位保持相近眼高、人物大小和视线方向，不能靠俯拍突变或突然放大脸来换景。地点改变后光线允许按现场暖光或白光自然变化，不要求跨不同房间锁死同一色温，但脸部与背景始终受同一现场光照影响，避免橙脸蓝背景和曝光跳闪。'
  const item = work[position]!
  const action = actionFor(work, position)
  if (plan.role === 'closing') {
    const editing =
      item.tour.cut_policy === 'reframe'
        ? '结尾按已确认的两个构图，在整句结束后只硬切一次，两个镜头都保持同类站坐姿态并平缓收束'
        : '结尾优先采用一个连续镜头'
    return common + `【结尾段动作优先】${action}。${editing}，沿当前区域自然收尾，保持眼高平拍与同类姿态。`
  }
  return (
    common +
    `【倒数第二段末尾】按本段确认的活动自然发展，临近末句平缓收稳为${plan.label}；不要为了收尾在最后一秒突然起坐、跑动或大幅甩手。`
  )
}

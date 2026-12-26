import { weightedCount } from '../balanced-segments.ts'
import { JmError } from '../errors.ts'
import { THEMES, allowedOutfits, areaOf, areaTitle } from './catalog.ts'
import { actionFor, endingPlan, endingRole, finishPose, supports, validateEnding } from './ending.ts'
import { cameraAt } from './camera.ts'
import { renderTour } from './render.ts'
import { routeAreasOf, validateRoute } from './routes.ts'
import { partitionText, shotOptions } from './shots.ts'
import type { WorkSegment } from './segment-model.ts'
import type { TourPlanData, TourSettings, TourShot, TourThemeId } from './types.ts'

const CUT_POLICIES = ['continuous', 'multi_area', 'long_action', 'reframe']

function fail(message: string): never {
  throw new JmError('JM_TOUR_PLAN_INVALID', message)
}

function validateCutFields(data: TourPlanData): void {
  if (!CUT_POLICIES.includes(data.cut_policy)) fail('片段连贯方式无效')
  if (typeof data.cut_reason !== 'string' || Array.from(data.cut_reason).length > 300) {
    fail('省略过程说明最多300字')
  }
  if (data.cut_policy === 'multi_area' && routeAreasOf(data).length < 3) {
    fail('只有本段路线包含三个及以上实际区域时才允许多区域硬切；两个区域请连续拍摄')
  }
  if (data.cut_policy === 'long_action' && data.cut_reason.trim().length === 0) {
    fail('请说明需要省略的较长路程，不为改变构图随意硬切')
  }
}

function validateCutFeasibility(item: WorkSegment, data: TourPlanData): void {
  if (data.cut_policy !== 'continuous' && item.duration < 12) {
    fail('本段太短，请连续拍摄；例外硬切两侧需留足完整句子和镜头时间')
  }
  if (data.cut_policy === 'reframe' && partitionText(item.text, 2, item.duration).length !== 2) {
    fail('本段需要至少两个完整句子，且每个镜头至少6秒，才能安排一次硬切')
  }
}

function validateContinuity(item: WorkSegment): void {
  const data = item.tour
  validateCutFields(data)
  validateCutFeasibility(item, data)
}

function validateAreaAndOutfit(data: TourPlanData): void {
  if (!THEMES[data.theme as TourThemeId]) fail('主题无效；跨主题行程请先启用“按文案推荐行程”')
  if (!areaOf(data.theme, data.area)) fail('请在本段主题中选择区域')
  if (!allowedOutfits(data.theme, data.area).includes(data.outfit_mode)) {
    fail('本段服装不适用于所选区域，请重新选择')
  }
  const custom = data.outfit_custom.trim()
  if (Array.from(custom).length > 1000 || (data.outfit_mode === 'custom' && custom.length === 0)) {
    fail('自定义服装须填写1至1000字')
  }
  if (Array.from(data.notes).length > 1000) fail('本段补充要求最多1000字')
  if (!['auto', 'standing', 'seated'].includes(data.ending_pose)) fail('收尾姿态无效')
}

function validateItemBasics(item: WorkSegment): void {
  const data = item.tour
  validateAreaAndOutfit(data)
  validateRoute(data.theme, data.area, data.movement, data.end_area, item.duration)
  if (
    data.movement === 'walk' &&
    data.end_area &&
    !allowedOutfits(data.theme, data.end_area).includes(data.outfit_mode)
  ) {
    fail('所选服装不适合路线终点，请换用两处均适用的服装；换装只能在分段切镜时发生')
  }
  validateContinuity(item)
}

function validateShotRoute(item: WorkSegment, work: readonly WorkSegment[]): void {
  const data = item.tour
  const end = data.cut_policy === 'reframe' ? data.shot_end_area : ''
  if (!end) return
  if (!shotOptions(data.theme, data.area, data.outfit_mode).includes(end)) {
    fail('第二镜区域不适合起点、服装或实际场地，请重新选择；不在镜头内变装、入水或离开安全区域')
  }
  if (data.movement === 'walk') {
    fail('请在连续步行路线与两镜头换区域之间选择一种，避免同时出现冲突路线')
  }
  const plan = endingPlan(work, item.position)
  if (plan && plan.role === 'closing' && !supports(end, plan.posture)) {
    fail('结尾第二镜区域须支持前一段同类站坐姿态')
  }
}

export function chooseShotEnd(work: readonly WorkSegment[], position: number): string {
  const item = work[position]
  if (!item) return ''
  const data = item.tour
  let ids = shotOptions(data.theme, data.area, data.outfit_mode)
  if (endingRole(work, position) === 'closing') {
    const previous = work.at(-2)
    if (previous) {
      const pose = finishPose(previous)
      ids = ids.filter((key) => supports(key, pose))
    }
  }
  return ids[0] ?? ''
}

export function validateWork(work: readonly WorkSegment[]): void {
  for (const item of work) validateItemBasics(item)
  for (const item of work) validateShotRoute(item, work)
  validateEnding(work)
}

function shotArea(data: TourPlanData, index: number): string {
  if (index === 0) return data.area
  if (data.cut_policy === 'reframe' && data.shot_end_area) return data.shot_end_area
  return routeAreasOf(data).at(-1) ?? data.area
}

function shotDescription(
  work: readonly WorkSegment[],
  item: WorkSegment,
  index: number,
  count: number,
): string {
  const data = item.tour
  const area = shotArea(data, index)
  const intro =
    count === 1
      ? '本镜内手持平拍，人物连续口播，不插入特写或反打' +
        (data.movement === 'walk' ? '；沿已确认路线连续走动，保持真实位置与物件状态，不回到起点' : '')
      : cutDescription(data, area, index)
  return [
    intro,
    actionFor(work, item.position, area, index < count - 1),
    cameraAt(data, area).shot(index > 0),
  ].join('；')
}

function cutDescription(data: TourPlanData, area: string, index: number) {
  const target = areaTitle(data.theme, area)
  const reframe = data.cut_policy === 'reframe' && data.shot_end_area
  const view = reframe
    ? index
      ? '硬切后直接从' + target + '开始，以人物为主体平拍，原区域已经离开画面。'
      : '从' + data.title + '直接以人物为主体、眼高平拍。'
    : index
      ? '从' + target + '的实际可达位置重新开始，背景随人物实际位置自然改变。'
      : '从' + data.title + '直接取人物眼高构图。'
  let intro = index ? '整句结束后硬切到后续位置，再自然讲话' : '完成省略过程前的完整一句与当前动作，自然收稳'
  if (data.cut_policy === 'reframe')
    intro = index
      ? '前一句最后一个字完整说完后硬切，第一帧已是确认的第二构图；从下一整句继续，人物身份、服装、光线与物件状态一致，声音自然衔接，不重演上一镜头动作'
      : '按确认的第一构图连续自然交流，完整说完当前最后一句并收稳动作'
  if (data.cut_policy === 'multi_area')
    intro =
      (index
        ? '整句结束后硬切至后续区域，跳过中间路程，不重演到达动作'
        : '在起点及中途区域沿真实路线自然交流') +
      '；路线依次为：' +
      routeAreasOf(data).join(' → ')
  return intro + '；当前镜头内部保持连续，不再加切镜，不省略任何台词；构图：' + view
}

const shotTime = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, roundingMode: 'halfEven' })
function shotEnd(start: number, duration: number, weight: number, total: number): number {
  if (total <= 0) return duration
  const raw = start + (duration * weight) / total
  return Math.min(duration, Math.max(start, Number(shotTime.format(raw))))
}

export function buildShots(work: readonly WorkSegment[], item: WorkSegment): TourShot[] {
  const data = item.tour
  const count = data.cut_policy === 'continuous' ? 1 : 2
  const groups = partitionText(item.text, count, item.duration)
  const total = weightedCount(item.text)
  let elapsed = 0
  return groups.map((text, index) => {
    const last = index === groups.length - 1
    const end = last ? item.duration : shotEnd(elapsed, item.duration, weightedCount(text), total)
    const shot: TourShot = {
      start: elapsed,
      end,
      kind: 'presenter',
      text,
      description: shotDescription(work, item, index, groups.length),
    }
    elapsed = end
    return shot
  })
}

export function buildPrompt(
  work: readonly WorkSegment[],
  item: WorkSegment,
  settings: TourSettings,
  script: string,
): string {
  return renderTour(work, item, settings, script, { shots: buildShots(work, item) })
}

export function finalizeWork(work: readonly WorkSegment[], settings: TourSettings, script: string): void {
  for (const item of work) {
    item.tour.action = actionFor(work, item.position)
  }
  for (const item of work) {
    item.tour.shots = buildShots(work, item)
  }
  for (const item of work) {
    const override = item.raw.prompt_override
    item.prompt =
      typeof override === 'string' && override.trim()
        ? override
        : renderTour(work, item, settings, script, { shots: item.tour.shots })
  }
}

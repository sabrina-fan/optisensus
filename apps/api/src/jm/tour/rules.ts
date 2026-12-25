import { weightedCount } from '../balanced-segments.ts'
import { JmError } from '../errors.ts'
import { THEMES, allowedOutfits, ambience, areaOf, areaTitle } from './catalog.ts'
import {
  actionFor,
  endingPlan,
  endingPrompt,
  endingRole,
  finishPose,
  supports,
  validateEnding,
} from './ending.ts'
import { productOf } from './settings.ts'
import { routeAreasOf, routeText, validateRoute } from './routes.ts'
import { partitionText, shotOptions, styleLine } from './shots.ts'
import type { WorkSegment } from './segment-model.ts'
import type { TourPlanData, TourSettings, TourShot, TourThemeId } from './types.ts'

const CUT_POLICIES = ['continuous', 'multi_area', 'long_action', 'reframe']

function fail(message: string): never {
  throw new JmError('JM_TOUR_PLAN_INVALID', message)
}

function validateCutFields(data: TourPlanData): void {
  if (!CUT_POLICIES.includes(data.cut_policy)) fail('片段连贯方式无效')
  if (typeof data.cut_reason !== 'string' || data.cut_reason.length > 300) {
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
  if (custom.length > 1000 || (data.outfit_mode === 'custom' && custom.length === 0)) {
    fail('自定义服装须填写1至1000字')
  }
  if (data.notes.length > 1000) fail('本段补充要求最多1000字')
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

function cameraText(camera: string, area: string): string {
  if (camera === 'selfie') return '自拍手持平拍，人物主体清楚，空闲手放松。'
  if (area === 'pool_edge') return '池外安全位置平视他拍，不贴近池沿。'
  return '跟随他拍，保持眼高与人物大小稳定，背景随步伐自然变化。'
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
  const pieces: string[] = []
  if (count > 1) {
    if (data.cut_policy === 'reframe') {
      pieces.push(
        index === 0
          ? `第一镜在${areaTitle(data.theme, data.area)}，以人物为主体眼高平拍自然交流。`
          : `前句完整结束后硬切，第二镜直接在${areaTitle(data.theme, area)}开始，原区域离开画面，从下一整句继续。`,
      )
    } else if (data.cut_policy === 'multi_area') {
      const nodes = routeAreasOf(data).map((key) => areaTitle(data.theme, key))
      pieces.push(
        index === 0
          ? `在起点及中途区域沿真实路线自然交流；路线依次为：${nodes.join(' → ')}。`
          : `整句结束后硬切至后续区域，跳过中间路程；路线依次为：${nodes.join(' → ')}。`,
      )
    } else {
      pieces.push(
        index === 0
          ? '完成省略过程前的完整一句与当前动作，自然收稳。'
          : '整句结束后硬切到后续位置，再自然讲话。',
      )
    }
    pieces.push('当前镜头内部保持连续，不再加切镜，不省略任何台词。')
  } else {
    pieces.push('本镜内手持平拍连续口播，不插入特写、空镜或反打。')
    if (data.movement === 'walk') pieces.push('沿已确认路线连续走动，保持真实位置与物件状态。')
  }
  pieces.push(actionFor(work, item.position, area, index < count - 1))
  pieces.push(cameraText(data.camera, area))
  return pieces.join(' ')
}

function shotEnd(start: number, duration: number, weight: number, total: number): number {
  if (total <= 0) return duration
  const raw = start + (duration * weight) / total
  return Math.min(duration, Math.max(start, Math.round(raw * 100) / 100))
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

function ambienceLine(work: readonly WorkSegment[], item: WorkSegment): string {
  const data = item.tour
  if (data.cut_policy === 'reframe' && data.shot_end_area) {
    return `【逐镜环境声】第一镜：${ambience(data.theme, data.area)}。第二镜：${ambience(data.theme, data.shot_end_area)}。`
  }
  if (data.movement === 'walk' && data.end_area) {
    return `【本段环境声】起点：${ambience(data.theme, data.area)}。终点：${ambience(data.theme, data.end_area)}。`
  }
  void work
  return `【本段环境声】${ambience(data.theme, data.area)}。`
}

function backgroundText(data: TourPlanData, settings: TourSettings, script: string): string {
  const area = areaOf(data.theme, data.area)
  const base = area?.description ?? data.description
  if (data.theme !== 'factory') return base
  const product = productOf(settings, script)
  const details = product.details.trim().length > 0 ? ` 产品说明：${product.details.trim()}。` : ''
  return `背景仅保留${product.title}的相关陈设。${details}实际工序：${product.process}。${base}`
}

function requirementsText(settings: TourSettings, data: TourPlanData): string {
  const extras = settings.extras
    ? '背景可有符合区域用途的工作人员、顾客或路人，各自自然活动。'
    : '画面只有主人物出镜。'
  const outfit =
    data.outfit_mode === 'custom'
      ? `本段服装：${data.outfit_custom.trim()}。`
      : data.outfit_mode === 'base'
        ? ''
        : `本段服装按${data.outfit_mode}配置保持完整一致。`
  const notes = [settings.notes.trim(), data.notes.trim()].filter((entry) => entry.length > 0)
  const noteText = notes.length > 0 ? `补充要求：${notes.join('；')}。` : ''
  return `${extras}${outfit}${noteText}`
}

export function buildPrompt(
  work: readonly WorkSegment[],
  item: WorkSegment,
  settings: TourSettings,
  script: string,
): string {
  const data = item.tour
  const route = routeText({
    theme: data.theme,
    area: data.area,
    title: data.title,
    movement: data.movement,
    end_area: data.end_area,
  })
  const reframe =
    data.cut_policy === 'reframe' && data.shot_end_area
      ? `【本段两镜头场景推进】第一镜在${areaTitle(data.theme, data.area)}，第二镜硬切到${areaTitle(data.theme, data.shot_end_area)}，只省略两处之间的路程，第二镜遵守该处真实支撑。`
      : ''
  const timeline = item.tour.shots
    .map((shot) => `${shot.start}—${shot.end}秒：${shot.text}（${shot.description}）`)
    .join('；')
  const camera = `【镜头】${cameraText(data.camera, data.area)}`
  return [
    styleLine(data.theme, settings.style),
    `【场景】${data.title}：${backgroundText(data, settings, script)}`,
    `${camera}${requirementsText(settings, data)}`,
    `【路线】${route}。`,
    ambienceLine(work, item),
    `【动作】${data.action}`,
    endingPrompt(work, item.position),
    reframe,
    `【镜头安排（${item.tour.shots.length}镜）】${timeline}。`,
    `【完整台词】${item.text}`,
  ]
    .filter((line) => line.length > 0)
    .join('\n')
}

export function finalizeWork(work: readonly WorkSegment[], settings: TourSettings, script: string): void {
  for (const item of work) {
    item.tour.action = actionFor(work, item.position)
  }
  for (const item of work) {
    item.tour.shots = buildShots(work, item)
  }
  for (const item of work) {
    item.prompt = buildPrompt(work, item, settings, script)
  }
}

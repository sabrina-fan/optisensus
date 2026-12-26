import type { WorkSegment } from './segment-model.ts'
import { isFrozenSegment } from './segment-model.ts'
import { partitionText } from './shots.ts'
import type { TourPacingSummary } from './types.ts'

const AUTO_CUT_REASON = '按时长安排两个完整镜头，整句结束后到另一处实际区域，省略中间路程；不是原地换角度'

export function targetShotCount(seconds: number): number {
  return Math.max(1, Math.floor(seconds / 20 + 0.5))
}

export type ShotChooser = (work: readonly WorkSegment[], position: number) => string

function clearAutoCut(data: WorkSegment['tour']): string {
  if (data.cut_policy !== 'reframe' || data.cut_reason !== AUTO_CUT_REASON) return ''
  const previousEnd = data.shot_end_area
  data.cut_policy = 'continuous'
  data.shot_end_area = ''
  data.cut_reason = ''
  return previousEnd
}

function canAddShot(item: WorkSegment, adaptive: boolean): boolean {
  if (!adaptive || item.tour.cut_policy !== 'continuous' || item.tour.movement === 'walk') {
    return false
  }
  if (item.duration < 12) return false
  return partitionText(item.text, 2, item.duration).length === 2
}

function existingShotCount(work: readonly WorkSegment[]): number {
  return work.reduce((sum, item) => {
    if (isFrozenSegment(item.raw)) return sum + (item.tour.shots.length || 1)
    return sum + (item.tour.cut_policy === 'continuous' ? 1 : 2)
  }, 0)
}

export function applyDefaultPacing(work: WorkSegment[], adaptive: boolean, chooseShot: ShotChooser): void {
  const budget = Math.max(work.length, targetShotCount(work.reduce((sum, item) => sum + item.duration, 0)))
  const eligible: { item: WorkSegment; end: string }[] = []
  for (const item of work) {
    if (isFrozenSegment(item.raw)) continue
    const previousEnd = clearAutoCut(item.tour)
    if (!canAddShot(item, adaptive)) continue
    const end = previousEnd || chooseShot(work, item.position)
    if (end) eligible.push({ item, end })
  }
  const allowed = Math.max(0, budget - existingShotCount(work))
  eligible
    .sort(
      (left, right) => right.item.duration - left.item.duration || left.item.position - right.item.position,
    )
    .slice(0, allowed)
    .forEach(({ item, end }) => {
      item.tour.cut_policy = 'reframe'
      item.tour.shot_end_area = end
      item.tour.cut_reason = AUTO_CUT_REASON
    })
}

export function pacingSummary(work: readonly WorkSegment[], adaptive: boolean): TourPacingSummary {
  const total = work.reduce((sum, item) => sum + item.duration, 0)
  const wanted = adaptive && work.length > 0 ? targetShotCount(total) : work.length
  let planned = 0
  for (const item of work) {
    if (isFrozenSegment(item.raw)) planned += item.tour.shots.length || 1
    else planned += shotCountFor(item)
  }
  const note = adaptive
    ? '自动规划按每分钟 3 个镜头分配，切镜放在完整句子之后。'
    : '连续长镜头模式默认每个生成片段一个镜头。'
  const warning =
    work.length > 0 && planned !== wanted
      ? `本片目标 ${wanted} 镜，当前 ${planned} 镜。镜头数取决于台词句界、原有分镜与可用换景区域。`
      : ''
  return {
    duration: total,
    target: wanted,
    planned,
    generation_segments: work.length,
    note,
    warning,
  }
}

function shotCountFor(item: WorkSegment): number {
  if (item.tour.cut_policy === 'continuous') return 1
  return partitionText(item.text, 2, item.duration).length
}

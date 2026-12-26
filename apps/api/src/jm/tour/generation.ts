import { JmError } from '../errors.ts'
import { validatePromptBudget } from '../prompt-budget.ts'
import type { JmTaskRecord, JmSegment } from '../types.ts'
import { usesFirstWardrobe } from './outfit.ts'
import { renderTour, type TourAttachments } from './render.ts'
import { roundStyle } from './round.ts'
import { buildShots, finalizeWork, validateWork } from './rules.ts'
import { buildWork, isFrozenSegment, readTourData, segmentFromWork } from './segment-model.ts'

type TourTask = Pick<JmTaskRecord, 'id' | 'roundKey' | 'wardrobe' | 'script' | 'tourSettings'> & {
  segments: readonly JmSegment[]
}
type Reference = 'person' | 'voice' | 'product' | 'location' | 'first_segment_wardrobe'

export function prepareTourGeneration(input: TourAttachments & { task: TourTask; position: number }): {
  prompt: string
  useFirstWardrobe: boolean
  // Upload the last clothing reference only when extraction succeeds.
  referenceOrder: Reference[]
} {
  const { task, position } = input
  const work = buildWork(task.segments)
  const item = work[position]
  if (!item || !task.tourSettings)
    throw new JmError('JM_TOUR_PLAN_INVALID', '本段缺少场景分镜，请保存文案重新规划')
  const round = roundStyle(task)
  for (const row of work) Object.assign(row.tour, round)
  validateWork(work)
  const manual = item.raw.prompt_override
  const prompt =
    typeof manual === 'string' && manual
      ? manual
      : renderTour(work, item, task.tourSettings, task.script, {
          shots: buildShots(work, item),
          attachments: input,
        })
  validatePromptBudget(prompt)
  const useFirstWardrobe = usesFirstWardrobe(work[0]!, item)
  const referenceOrder: Reference[] = ['person', 'voice']
  if (input.hasProductReference) referenceOrder.push('product')
  if (input.hasLocationReference) referenceOrder.push('location')
  if (useFirstWardrobe) referenceOrder.push('first_segment_wardrobe')
  return { prompt, useFirstWardrobe, referenceOrder }
}

// The restart caller clears generated state and carries overrides before refreshing the retained plan.
export function refreshTourRound(task: TourTask): JmSegment[] {
  // Older drafts may have text and outfits but no route yet. Keep them editable
  // without filling their prompt with a narration script or fabricating a route.
  if (!task.tourSettings || task.segments.some((row) => !readTourData(row)?.area.trim())) {
    return task.segments.map((row) =>
      isFrozenSegment(row)
        ? row
        : {
            ...row,
            prompt: typeof row.prompt_override === 'string' ? row.prompt_override : '',
          },
    )
  }
  const work = buildWork(task.segments)
  const round = roundStyle(task)
  for (const row of work) if (!isFrozenSegment(row.raw)) Object.assign(row.tour, round)
  validateWork(work)
  finalizeWork(work, task.tourSettings, task.script)
  return work.map((item) => (isFrozenSegment(item.raw) ? item.raw : segmentFromWork(item)))
}

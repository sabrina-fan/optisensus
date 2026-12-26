import { runAdapter } from '../adapter.mts'
import { isDeepStrictEqual } from 'node:util'
import type { JmSegment } from '../../../apps/api/src/jm/types.ts'
const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const { applyTourPlan, isTourTaskLocked } = await import('../../../apps/api/src/jm/tour/plan.ts')
const { normalizeTourSettings } = await import('../../../apps/api/src/jm/tour/settings.ts')
const { readTourData } = await import('../../../apps/api/src/jm/tour/segment-model.ts')
const { optimizePendingTour } = await import('../../../apps/api/src/jm/tour/optimize.ts')

const { buildPromptSegmentsView } = await import('../../../apps/api/src/jm/prompt-edits.ts')
type Input = {
  view?: 'references'
  settings: Record<string, string>
  segments: JmSegment[]
  rows: Record<string, string>[]
  states?: JmSegment[]
  script: string
  speed: number
  spent: number
}
await runAdapter((input: Input) => {
  const settings = normalizeTourSettings(input.settings)
  let plan: JmSegment[]
  try {
    plan = applyTourPlan({ ...input, settings })
  } catch (error) {
    if (error instanceof JmError && error.code === 'JM_TOUR_PLAN_INVALID') return error.code
    throw error
  }
  if (input.view === 'references')
    return buildPromptSegmentsView({
      kind: 'tour',
      scene: '',
      script: input.script,
      tourSettings: settings,
      segments: plan,
    }).map((v) => v.uses_first_segment_tail_frame)
  if (!input.states)
    return plan.map((s) => readTourData(s)?.shots.map(({ start, end, text }) => [start, end, text]))
  const segments = plan.map((s, i) => ({ ...s, ...input.states?.[i] }))
  const original = structuredClone(segments)
  const same = (after: JmSegment[]) => after.map((s, i) => isDeepStrictEqual(s, original[i]))
  const locked = isTourTaskLocked({ segments, spent: input.spent })
  try {
    const result = optimizePendingTour({ ...input, kind: 'tour', settings, segments })
    return {
      locked,
      same: same(result.segments),
      spent: result.spent,
      files: result.segments.map((s) => s.file ?? null),
    }
  } catch (error) {
    if (error instanceof JmError && error.code === 'JM_TOUR_NO_PENDING')
      return { locked, error: error.code, same: same(segments) }
    throw error
  }
})

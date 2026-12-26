import { runAdapter } from '../adapter.mts'
import { applyShotReview, updatePlanShots } from '../../../apps/api/src/remake-plan/controls.ts'
import { RemakePlanError } from '../../../apps/api/src/remake-plan/errors.ts'
import {
  ANALYSIS_WIDTH,
  ANALYSIS_HEIGHT,
  frameSeries,
  detectCutsAndFlashes,
} from '../../../apps/api/src/remake-plan/motion-math.ts'

type Input =
  | { runs: [number, number][] }
  | { shots: Parameters<typeof updatePlanShots>[0]; patches: Parameters<typeof updatePlanShots>[1] }
await runAdapter((input: Input) => {
  if ('runs' in input) {
    const size = ANALYSIS_WIDTH * ANALYSIS_HEIGHT * 3
    const raw = Buffer.concat(input.runs.map(([count, gray]) => Buffer.alloc(count * size, gray)))
    const { diff, bright } = frameSeries(raw, raw.length / size)
    return detectCutsAndFlashes(diff, bright).cuts.map((c) => c.frame)
  }
  const approved = input.shots.map((shot) =>
    applyShotReview(shot, { status: 'approved' }, 1, 'qa', '2026-01-01T00:00:00Z'),
  )
  try {
    return updatePlanShots(approved, input.patches).map((s) => [
      s.startFrame,
      s.endFrame,
      s.source.sourceVersionId,
      s.replacement?.versionId ?? null,
      s.review.status,
      s.review.confirmedVersion,
    ])
  } catch (error) {
    if (error instanceof RemakePlanError && error.code === 'REMAKE_SHOT_NOT_FOUND')
      return { error: error.code }
    throw error
  }
})

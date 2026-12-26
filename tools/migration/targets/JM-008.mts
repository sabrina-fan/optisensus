import { runAdapter } from '../adapter.mts'
import type { JmSegment } from '../../../apps/api/src/jm/types.ts'
const { checkPersonTrim, planFirstSegmentWardrobe, planReferenceChange, segmentDependency } =
  await import('../../../apps/api/src/jm/reference-policy.ts')
type Extraction = Parameters<typeof planFirstSegmentWardrobe>[0]
type Input =
  | { op: 'shirt'; ex: Extraction; next?: Omit<Extraction, 'segments'> }
  | { op: 'change'; change: Parameters<typeof planReferenceChange>[0] }
  | { op: 'trim'; sourceSeconds: number }

function dependencies(segments: JmSegment[], role: string) {
  return segments.map((segment) => {
    const dep = segmentDependency(segment, role)
    return dep ? [dep.platform_version_id, dep.stale] : null
  })
}
await runAdapter((input: Input) => {
  if (input.op === 'trim') return checkPersonTrim({ sourceSeconds: input.sourceSeconds })
  if (input.op === 'change') {
    const { blocked, staleIndexes, segments } = planReferenceChange(input.change)
    return { blocked, stale: staleIndexes, deps: dependencies(segments, input.change.role) }
  }
  const first = planFirstSegmentWardrobe(input.ex)
  const result = input.next ? planFirstSegmentWardrobe({ ...input.next, segments: first.segments }) : first
  return dependencies(result.segments, 'first_segment_wardrobe')
})

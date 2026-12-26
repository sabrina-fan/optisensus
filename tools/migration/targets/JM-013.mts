import { runAdapter } from '../adapter.mts'
const { assessSpeech, pitchNotice } = await import('../../../apps/api/src/jm/speech-review.ts')
const { segmentStateForTask } = await import('../../../apps/api/src/jm/segment-views.ts')
type State = Parameters<typeof segmentStateForTask>
type Input =
  | {
      kind: 'speech'
      script: string
      heard: string
      duration: number
      silences: [number, number][]
      opening: number
    }
  | { kind: 'pitch'; current: number | null; reference: number | null; first: number | null }
  | { kind: 'versions'; task: State[0]; versions: State[1]; confirmations: State[3] }
await runAdapter((input: Input) => {
  if (input.kind === 'pitch') return pitchNotice(input.current, input.reference, input.first)
  if (input.kind === 'versions') {
    const state = segmentStateForTask(input.task, input.versions, [], input.confirmations)
    return {
      ready: state.ready,
      confirmed: state.segments.map((segment) => segment.confirmation?.versionId ?? null),
      blocked: state.blockers.map((b) => b.segmentIndex),
    }
  }
  const { status, coverage, tail_coverage, silences } = assessSpeech(
    input.script,
    input.heard,
    input.duration,
    input.silences,
    input.opening,
  )
  return { status, coverage, tail: tail_coverage, gaps: silences }
})

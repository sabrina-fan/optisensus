import { runAdapter } from '../adapter.mts'
import type { JmFirstSegmentSource, JmTailFrameState } from '../../../apps/api/src/jm/types.ts'
import type { PromptTaskContext } from '../../../apps/api/src/jm/prompt-rules.ts'
const { validatePromptBudget, validateSegmentDuration } =
  await import('../../../apps/api/src/jm/prompt-budget.ts')
const { JmError } = await import('../../../apps/api/src/jm/errors.ts')
const { normalizeManualSegments } = await import('../../../apps/api/src/jm/manual-segments.ts')
const { applyPromptEdits, buildPromptSegmentsView } = await import('../../../apps/api/src/jm/prompt-edits.ts')
const { assertTailSourceSize } = await import('../../../apps/api/src/jm/tail-frame.ts')
const { nextBoundTailState } = await import('../../../apps/api/src/jm/generation-tail.ts')

type Input =
  | { op: 'duration'; rows: { text: string; duration: number }[] }
  | { op: 'tail'; previous: JmTailFrameState; source: JmFirstSegmentSource }
  | {
      op: 'edit'
      task: PromptTaskContext
      edits: { index: number; text: string; repeat: number; suffix?: string }[]
    }

function views(task: PromptTaskContext) {
  return buildPromptSegmentsView(task).map((v) => [
    v.prompt.slice(0, 2),
    v.utf16_length,
    v.code_point_length,
    v.uses_first_segment_tail_frame,
  ])
}

function evaluate(input: Input) {
  if (input.op === 'duration') return normalizeManualSegments(input.rows).map((row) => row.duration)
  if (input.op === 'tail') {
    assertTailSourceSize(input.source)
    const { state, releases } = nextBoundTailState(input.previous, input.source, input.source.boundAt)
    return [state.cache?.platformVersionId ?? null, releases.map((r) => r.platformVersionId)]
  }
  const edits = input.edits.map(({ index, text, repeat, suffix }) => ({
    index,
    text: text.repeat(repeat) + (suffix ?? ''),
  }))
  const { segments } = applyPromptEdits(input.task, edits)
  return { error: null, views: views({ ...input.task, segments }) }
}

function checkLimit(input: { seconds: number } | { chars: number }) {
  try {
    return 'seconds' in input
      ? validateSegmentDuration(input.seconds, 1)
      : validatePromptBudget('甲'.repeat(input.chars) + '🌱')
  } catch (error) {
    const expected = 'seconds' in input ? 'JM_SEGMENTS_INVALID' : 'JM_PROMPT_TOO_LONG'
    if (error instanceof JmError && error.code === expected) return null
    throw error
  }
}

await runAdapter((input: Input | { limit: { seconds: number } | { chars: number } }) => {
  if ('limit' in input) return checkLimit(input.limit)
  try {
    return evaluate(input)
  } catch (error) {
    if (!(error instanceof JmError)) throw error
    if (input.op === 'duration' && error.code === 'JM_SEGMENTS_INVALID') return error.code
    if (input.op === 'tail' && error.code === 'JM_TAIL_FRAME_SOURCE_TOO_SMALL') return error.code
    if (input.op === 'edit' && error.code === 'JM_PROMPT_TOO_LONG')
      return { error: error.code, views: views(input.task) }
    throw error
  }
})

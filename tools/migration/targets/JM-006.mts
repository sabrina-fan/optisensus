import { sample } from '../sample.mts'
import { JmError } from '../../../apps/api/src/jm/errors.ts'
import { validatePromptBudget, validateSegmentDuration } from '../../../apps/api/src/jm/prompt-budget.ts'
sample((input: { seconds: number } | { chars: number }) => {
  try {
    return 'seconds' in input
      ? validateSegmentDuration(input.seconds, 1)
      : validatePromptBudget('甲'.repeat(input.chars) + '🌱')
  } catch (error) {
    const expected = 'seconds' in input ? 'JM_SEGMENTS_INVALID' : 'JM_PROMPT_TOO_LONG'
    if (error instanceof JmError && error.code === expected) return null
    throw error
  }
})

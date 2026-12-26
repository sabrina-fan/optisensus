import { runAdapter } from '../adapter.mts'

import type { SpeechSynthesisRequest } from '../../../apps/api/src/mp-006-contract.ts'
const { parseSpeechSynthesisBody } = await import('../../../apps/api/src/mp-006-contract.ts')
const { parseTranscriptionResponse } = await import('../../../apps/api/src/mp-006-views.ts')

await runAdapter((input: SpeechSynthesisRequest | { response: unknown }) => {
  if (!('response' in input)) return parseSpeechSynthesisBody(input) !== undefined
  const view = parseTranscriptionResponse(input.response)
  if (!view) return null
  if (!view.timeline) return { status: view.status, timeline: view.timeline }
  return {
    usageId: view.usageId,
    modelInvocationId: view.modelInvocationId,
    lines: view.timeline.sentences.map((line) => ({
      start: line.beginMs,
      end: line.endMs,
      text: line.text,
      simplified: line.simplifiedText,
      words: line.words.map((word) => [
        word.text,
        word.punctuation,
        word.beginMs,
        word.endMs,
        word.confidence,
        word.timingGap,
      ]),
    })),
    gaps: view.timeline.timingGaps,
  }
})

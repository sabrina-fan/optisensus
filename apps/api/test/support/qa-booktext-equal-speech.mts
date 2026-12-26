import assert from 'node:assert/strict'
import type { BookStudioApiHarness } from './book-studio-http-setup.mts'
import { snapshotStudio, studioDetailOf } from './book-studio-http-client.mts'

// book-free-expectations.mts uses two equal cues in an 8400 ms WAV.
// Provide sentence timestamps explicitly. The shared simulator places cue two at 6000 ms.
export async function withEqualSpeech<T>(harness: BookStudioApiHarness, confirm: () => Promise<T>) {
  const text = '今天天气很好。'
  const normalizedText = '今天天气很好'
  const sentences = [0, 1].map((index) => ({
    index,
    text,
    simplifiedText: text,
    normalizedText,
    beginMs: index * 4200,
    endMs: (index + 1) * 4200,
    timingGap: false,
    timingReason: null,
    words: [],
  }))
  const transcript = [text, text].join('\n')
  harness.simulator.setSpeechScenario({
    timeline: {
      schemaVersion: '1.0',
      text: transcript,
      simplifiedText: transcript,
      normalizedText: normalizedText.repeat(2),
      sentences,
      timingGaps: sentences.map(({ index }) => ({
        sentenceIndex: index,
        wordIndex: null,
        reason: 'word_timestamps_missing',
        text,
      })),
      sentenceCount: 2,
      wordCount: 0,
      gapCount: 2,
      repeatedLinesPreserved: true,
    },
  })
  try {
    return await confirm()
  } finally {
    harness.simulator.setSpeechScenario(undefined)
  }
}

export async function assertEqualSpeech(...args: Parameters<typeof snapshotStudio>) {
  const draft = studioDetailOf(await snapshotStudio(...args)).drafts[0]!
  assert.deepEqual(draft.locked?.captions, [
    { from: 0, to: 126, text: '今天天气很好。' },
    { from: 126, to: 252, text: '今天天气很好。' },
  ])
}

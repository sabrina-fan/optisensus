import type { SpeechTranscriptionView } from '../../src/mp-006-views.ts'

type TimelineWord = NonNullable<SpeechTranscriptionView['timeline']>['sentences'][number]['words'][number]

export function word(
  index: number,
  text: string,
  beginMs: number | null,
  endMs: number | null,
  confidence: number | null,
): TimelineWord {
  return {
    index,
    text,
    punctuation: '',
    simplifiedText: text,
    simplifiedPunctuation: '',
    normalizedText: text,
    beginMs,
    endMs,
    timingGap: false,
    timingReason: null,
    confidence,
  }
}

function gapWord(index: number, text: string): TimelineWord {
  return {
    ...word(index, text, null, null, null),
    timingGap: true,
    timingReason: 'missing_word_timing',
  }
}

export function syntheticTimeline(): NonNullable<SpeechTranscriptionView['timeline']> {
  return {
    schemaVersion: '1.0',
    text: '今天天氣很好，\n今天天氣很好，',
    simplifiedText: '今天天气很好，\n今天天气很好，',
    normalizedText: '今天天气很好今天天气很好',
    sentences: [
      {
        index: 0,
        text: '今天天氣很好，',
        simplifiedText: '今天天气很好，',
        normalizedText: '今天天气很好',
        beginMs: 0,
        endMs: 2400,
        timingGap: false,
        timingReason: null,
        words: [
          word(0, '今天', 0, 700, 0.99),
          word(1, '天氣', 700, 1400, 0.98),
          word(2, '很好', 1400, 2400, 0.97),
        ],
      },
      {
        index: 1,
        text: '今天天氣很好，',
        simplifiedText: '今天天气很好，',
        normalizedText: '今天天气很好',
        beginMs: 6000,
        endMs: 8400,
        timingGap: false,
        timingReason: null,
        words: [word(0, '今天', 6000, 6700, 0.97), gapWord(1, '天氣'), word(2, '很好', 7400, 8400, 0.95)],
      },
    ],
    timingGaps: [{ sentenceIndex: 1, wordIndex: 1, reason: 'missing_word_timing', text: '天氣' }],
    sentenceCount: 2,
    wordCount: 6,
    gapCount: 1,
    repeatedLinesPreserved: true,
  }
}

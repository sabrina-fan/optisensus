import type {
  TimelineInput,
  TimelineSentenceInput,
  TimelineWordInput,
} from '../../src/jm/transcription-outcome.ts'

export const syntheticBenchmarkBytes = Buffer.from('synthetic-jm-004-ten-second-sample-0001', 'utf8')
export const syntheticBenchmarkFileName = '合成10秒重复口播.mp4'
export const syntheticBenchmarkContentType = 'video/mp4'
export const tenSecondDurationPts = 160_000

export const speechProfileParameters = {
  language: { type: 'string' as const, required: false, default: 'zh' },
  transcribeModel: { type: 'enum' as const, required: false, enum: ['small', 'medium'], default: 'medium' },
  keywords: { type: 'string' as const, required: false, maxLength: 600, default: '' },
}

type WordSpec = readonly [
  text: string,
  simplifiedText: string,
  beginMs: number | null,
  endMs: number | null,
  punctuation: string,
  confidence: number | null,
  timingReason?: string | null,
]

type WireWord = TimelineWordInput & { index: number; normalizedText: string }
type WireSentence = TimelineSentenceInput & {
  index: number
  normalizedText: string
  words: readonly WireWord[]
}
type WireTimeline = TimelineInput & {
  normalizedText: string
  timingGaps: readonly never[]
  sentences: readonly WireSentence[]
}

function makeWord(index: number, spec: WordSpec): WireWord {
  const [text, simplifiedText, beginMs, endMs, punctuation, confidence, timingReason = null] = spec
  return {
    index,
    text,
    punctuation,
    simplifiedText,
    simplifiedPunctuation: punctuation,
    normalizedText: simplifiedText,
    beginMs,
    endMs,
    timingGap: timingReason !== null,
    timingReason,
    confidence,
  }
}

const FIRST_WORDS: readonly WordSpec[] = [
  ['今天', '今天', 0, 700, '', 0.99],
  ['天氣', '天气', 700, 1400, '', 0.98],
  ['很好', '很好', 1400, 2400, ',', 0.97],
  ['我們', '我们', 2400, 3000, '', 0.96],
  ['一起', '一起', 3000, 3600, '', 0.95],
  ['去', '去', 3600, 4000, '', 0.94],
  ['公園', '公园', 4000, 4200, '', 0.52],
  ['散步', '散步', 4200, 4280, '。', 0.97],
]

const SECOND_WORDS: readonly WordSpec[] = [
  ['今天', '今天', 5760, 6300, '', 0.99],
  ['天氣', '天气', 6300, 6800, '', 0.98],
  ['很好', '很好', 6800, 7400, ',', 0.97],
  ['我們', '我们', 7400, 7900, '', 0.96],
  ['一起', '一起', 7900, 8400, '', 0.95],
  ['去', '去', 8400, 8800, '', 0.94],
  ['公園', '公园', 8800, 9200, '', 0.93],
  ['散步', '散步', 9200, 9720, '。', 0.92],
]

function sentence(index: number, beginMs: number, endMs: number, words: readonly WordSpec[]): WireSentence {
  const raw = words.map(([text, , , , punctuation]) => `${text}${punctuation}`).join('')
  const simplified = words
    .map(([, simplifiedText, , , punctuation]) => `${simplifiedText}${punctuation}`)
    .join('')
  return {
    index,
    text: raw,
    simplifiedText: simplified,
    normalizedText: words.map(([, simplifiedText]) => simplifiedText).join(''),
    beginMs,
    endMs,
    timingGap: false,
    timingReason: null,
    words: words.map((spec, wordIndex) => makeWord(wordIndex, spec)),
  }
}

export function repeatedTenSecondTimeline(): WireTimeline {
  return tenSecondTimeline(FIRST_WORDS)
}

export function repeatedReviewTimeline(): WireTimeline {
  return tenSecondTimeline([
    ['公園', '公园', 0, 700, '', 0],
    ['今天', '今天', 700, 1400, '', null],
    ['開放', '开放', 1400, 2400, '，', 0.55],
    ['我們', '我们', 2400, 3000, '', 0.549],
    ['去', '去', 3000, 3600, '', 0.97],
    ['公園', '公园', 3600, 4200, '', 0.52],
    ['吧', '吧', 4200, 4280, '。', 0.97],
  ])
}

function tenSecondTimeline(first: readonly WordSpec[]): WireTimeline {
  const sentences: WireSentence[] = [sentence(0, 0, 4280, first), sentence(1, 5760, 9720, SECOND_WORDS)]
  return {
    schemaVersion: '1.0',
    text: sentences.map((entry) => entry.text).join('\n'),
    simplifiedText: sentences.map((entry) => entry.simplifiedText).join('\n'),
    normalizedText: sentences.map((entry) => entry.normalizedText).join('\n'),
    sentences,
    timingGaps: [],
    sentenceCount: sentences.length,
    wordCount: first.length + SECOND_WORDS.length,
    gapCount: 0,
    repeatedLinesPreserved: true,
  }
}

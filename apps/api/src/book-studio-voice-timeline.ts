import type { SpeechTranscriptionView } from './mp-006-views.js'
import { normalizedText } from './books/studio-constants.js'
import type { TimelineLike } from './books/studio.js'

export type VoiceTimeline = NonNullable<SpeechTranscriptionView['timeline']>
type Sentence = VoiceTimeline['sentences'][number]
type TimedText = Pick<Sentence, 'normalizedText' | 'simplifiedText' | 'text' | 'beginMs' | 'endMs'>

function usableTime(part: TimedText): boolean {
  return part.beginMs !== null && part.endMs !== null && part.beginMs >= 0 && part.endMs > part.beginMs
}

function characters(part: TimedText): string {
  return normalizedText(part.normalizedText || part.simplifiedText || part.text)
}

// 仅供字幕对齐。无逐词时间时用整句区间，原始时间缺口保留在 MP-006 回执中。
function alignmentUnits(sentence: Sentence): TimedText[] {
  const words = sentence.words.filter((word) => characters(word).length > 0)
  const text = characters(sentence)
  if (words.some(usableTime)) {
    const prefix = words.map(characters).join('')
    const lastEnd = words.at(-1)?.endMs
    // 只在词串完全匹配句子前缀时，才用句内剩余区间对齐回执中明确存在的尾字。
    if (
      text.startsWith(prefix) &&
      text.length > prefix.length &&
      lastEnd != null &&
      sentence.endMs !== null &&
      sentence.endMs > lastEnd
    ) {
      const tail = text.slice(prefix.length)
      return [
        ...words,
        { text: tail, simplifiedText: tail, normalizedText: tail, beginMs: lastEnd, endMs: sentence.endMs },
      ]
    }
    return words
  }
  if (!usableTime(sentence) || !text) return []
  return [
    {
      normalizedText: text,
      simplifiedText: sentence.simplifiedText,
      text: sentence.text,
      beginMs: null,
      endMs: null,
    },
  ]
}

export function alignmentTimeline(timeline: VoiceTimeline): TimelineLike | null {
  const sentences = timeline.sentences.map((sentence) => ({
    beginMs: sentence.beginMs,
    endMs: sentence.endMs,
    words: alignmentUnits(sentence),
  }))
  if (!sentences.some((sentence) => sentence.words.length > 0)) return null
  return { sentences }
}

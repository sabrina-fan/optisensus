import type { SpeechTranscriptionView } from '../mp-006-views.ts'
import type { DraftOriginal, DraftSentence, DraftWord } from './types.ts'

type Timeline = NonNullable<SpeechTranscriptionView['timeline']>
type TimelineSentence = Timeline['sentences'][number]
type TimelineWord = TimelineSentence['words'][number]

const REVIEW_MISSING_CONFIDENCE = 'missing_confidence'
const REVIEW_MISSING_WORD_EVIDENCE = 'missing_word_evidence'

function addReason(reasons: string[], reason: string): void {
  if (!reasons.includes(reason)) reasons.push(reason)
}

function wordReviewReasons(word: TimelineWord): string[] {
  const reasons: string[] = []
  if (word.timingReason !== null) addReason(reasons, word.timingReason)
  else if (word.timingGap) addReason(reasons, 'word_timestamps_missing')
  if (reasons.length === 0 && (word.beginMs === null || word.endMs === null)) {
    addReason(reasons, 'missing_word_timing')
  }
  if (word.confidence === null) addReason(reasons, REVIEW_MISSING_CONFIDENCE)
  return reasons
}

function draftWord(word: TimelineWord): DraftWord {
  const reviewReasons = wordReviewReasons(word)
  return {
    index: word.index,
    text: word.text,
    punctuation: word.punctuation,
    simplifiedText: word.simplifiedText,
    simplifiedPunctuation: word.simplifiedPunctuation,
    normalizedText: word.normalizedText,
    beginMs: word.beginMs,
    endMs: word.endMs,
    timingGap: word.timingGap,
    timingReason: word.timingReason,
    confidence: word.confidence,
    reviewRequired: reviewReasons.length > 0,
    reviewReasons,
  }
}

function sentenceReviewReasons(sentence: TimelineSentence, words: readonly DraftWord[]): string[] {
  const reasons: string[] = []
  // 句级回执可能保留末字，但已有词即使全有时码和置信度也未必覆盖整句。
  const covered = words.reduce((count, word) => count + word.normalizedText.length, 0)
  if (words.length === 0 || covered < sentence.normalizedText.length) {
    addReason(reasons, REVIEW_MISSING_WORD_EVIDENCE)
  }
  if (sentence.timingReason !== null) addReason(reasons, sentence.timingReason)
  else if (sentence.timingGap) addReason(reasons, 'missing_sentence_timing')
  if (sentence.beginMs === null || sentence.endMs === null) addReason(reasons, 'missing_sentence_timing')
  for (const word of words) {
    for (const reason of word.reviewReasons) addReason(reasons, reason)
  }
  return reasons
}

function draftSentence(sentence: TimelineSentence): DraftSentence {
  const words = sentence.words.map(draftWord)
  const reviewReasons = sentenceReviewReasons(sentence, words)
  return {
    index: sentence.index,
    text: sentence.text,
    simplifiedText: sentence.simplifiedText,
    normalizedText: sentence.normalizedText,
    beginMs: sentence.beginMs,
    endMs: sentence.endMs,
    timingGap: sentence.timingGap,
    timingReason: sentence.timingReason,
    words,
    reviewRequired: reviewReasons.length > 0,
    reviewReasons,
  }
}

function draftReviewReasons(sentences: readonly DraftSentence[], timeline: Timeline): string[] {
  const reasons: string[] = []
  for (const sentence of sentences) {
    for (const reason of sentence.reviewReasons) addReason(reasons, reason)
  }
  for (const gap of timeline.timingGaps) addReason(reasons, gap.reason)
  return reasons
}

export function buildTimestampedDraft(timeline: Timeline): DraftOriginal {
  const sentences = timeline.sentences.map(draftSentence)
  const reviewReasons = draftReviewReasons(sentences, timeline)
  return {
    schemaVersion: '1.0',
    text: timeline.text,
    simplifiedText: timeline.simplifiedText,
    normalizedText: timeline.normalizedText,
    sentences,
    timingGaps: timeline.timingGaps.map((gap) => ({
      sentenceIndex: gap.sentenceIndex,
      wordIndex: gap.wordIndex,
      reason: gap.reason,
      text: gap.text,
    })),
    sentenceCount: timeline.sentenceCount,
    wordCount: timeline.wordCount,
    gapCount: timeline.gapCount,
    repeatedLinesPreserved: timeline.repeatedLinesPreserved,
    reviewRequired: reviewReasons.length > 0,
    reviewReasons,
  }
}

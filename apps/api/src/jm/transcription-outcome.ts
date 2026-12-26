import { randomBytes } from 'node:crypto'
import { JmError } from './errors.ts'
import {
  PUNCTUATION_REASON_ADDED,
  PUNCTUATION_WARNING_GARBLED,
  PUNCTUATION_WARNING_UNRELIABLE,
  restorePunctuation,
} from './punctuation.ts'
import { appendScriptBackup } from './transcription-policy.ts'
import type {
  JmPunctuationChangeRecord,
  JmTranscriptionBackupRecord,
  JmTranscriptionSegmentRecord,
  JmTranscriptionTimelineSummaryRecord,
} from './types.ts'

export const TRANSCRIPTION_BASE_NOTE =
  '可疑句为辅助提示，不代表其他文字一定正确。请重点核对人名、同音词、金额和数字。'

const LOW_CONFIDENCE = 0.55

export type TimelineWordInput = {
  text: string
  punctuation: string
  simplifiedText: string
  simplifiedPunctuation: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: string | null
  confidence: number | null
}

export type TimelineSentenceInput = {
  text: string
  simplifiedText: string
  beginMs: number | null
  endMs: number | null
  timingGap: boolean
  timingReason: string | null
  words: readonly TimelineWordInput[]
}

export type TimelineInput = {
  schemaVersion: string
  text: string
  simplifiedText: string
  sentences: readonly TimelineSentenceInput[]
  sentenceCount: number
  wordCount: number
  gapCount: number
  repeatedLinesPreserved: true
}

export type TranscriptionOutcome = {
  originalText: string
  rawText: string
  beforePunctuation: string
  segments: JmTranscriptionSegmentRecord[]
  punctuationChanges: JmPunctuationChangeRecord[]
  timelineSummary: JmTranscriptionTimelineSummaryRecord
  reviewCount: number
  note: string
  backups: JmTranscriptionBackupRecord[]
  scriptToSave: string
}

export type OutcomeInput = {
  timeline: TimelineInput
  speed: number
  existingScript?: string
  existingBackups?: readonly JmTranscriptionBackupRecord[]
  now: Date
  backupHex?: string
}

function addReason(reasons: string[], reason: string): void {
  if (!reasons.includes(reason)) reasons.push(reason)
}

function uncertainWordsOf(sentence: TimelineSentenceInput): { words: string[]; low: boolean } {
  const words: string[] = []
  let low = false
  for (const word of sentence.words) {
    if (word.confidence !== null && word.confidence < LOW_CONFIDENCE) {
      low = true
      const text = word.simplifiedText.length > 0 ? word.simplifiedText : word.text
      if (text.length > 0 && !words.includes(text)) words.push(text)
    }
  }
  return { words, low }
}

function sentenceHasTimingGap(sentence: TimelineSentenceInput): boolean {
  if (sentence.timingGap || sentence.beginMs === null || sentence.endMs === null) return true
  return sentence.words.some(
    (word) => word.timingGap || word.timingReason !== null || word.beginMs === null || word.endMs === null,
  )
}

function buildSegment(
  sentence: TimelineSentenceInput,
  index: number,
  speed: number,
  offset: number,
): {
  segment: JmTranscriptionSegmentRecord
  changes: JmPunctuationChangeRecord[]
  warning: string | null
} {
  const simplified = sentence.simplifiedText.length > 0 ? sentence.simplifiedText : sentence.text
  const restored = restorePunctuation(simplified, {
    speed,
    segments: [{ text: simplified, startMs: sentence.beginMs, endMs: sentence.endMs }],
  })
  const reasons: string[] = []
  const uncertain = uncertainWordsOf(sentence)
  if (uncertain.low) addReason(reasons, '部分词语把握较低')
  const timingGap = sentenceHasTimingGap(sentence)
  if (timingGap) addReason(reasons, '部分词语或句子缺少时间点，请回听确认')
  if (restored.warning === PUNCTUATION_WARNING_UNRELIABLE) {
    addReason(reasons, '原稿缺少标点，需回听确认完整句子')
  }
  if (restored.warning === PUNCTUATION_WARNING_GARBLED) {
    addReason(reasons, '原稿含乱码或异常标点，需回听确认')
  }
  if (restored.changed) {
    addReason(reasons, PUNCTUATION_REASON_ADDED)
  }
  const changes = restored.changes.map((change) => ({
    position: change.position + offset,
    from: change.from,
    to: change.to,
    startMs: change.startMs,
    endMs: change.endMs,
    reason: change.reason,
  }))
  return {
    segment: {
      index,
      text: restored.text,
      rawText: sentence.text,
      beginMs: sentence.beginMs,
      endMs: sentence.endMs,
      needsReview: reasons.length > 0,
      reasons,
      uncertainWords: uncertain.words,
      timingGap,
      timingReason: sentence.timingReason,
    },
    changes,
    warning: restored.warning,
  }
}

export function buildTranscriptionOutcome(input: OutcomeInput): TranscriptionOutcome {
  const { timeline } = input
  if (timeline.sentences.length === 0) {
    throw new JmError('JM_TRANSCRIPTION_EMPTY', '没有识别到语音，请确认视频含有清晰人声')
  }
  const segments: JmTranscriptionSegmentRecord[] = []
  const punctuationChanges: JmPunctuationChangeRecord[] = []
  const beforeParts: string[] = []
  let offset = 0
  let warning: string | null = null
  for (const [index, sentence] of timeline.sentences.entries()) {
    const built = buildSegment(sentence, index, input.speed, offset)
    segments.push(built.segment)
    punctuationChanges.push(...built.changes)
    offset += built.segment.text.length
    beforeParts.push(sentence.simplifiedText.length > 0 ? sentence.simplifiedText : sentence.text)
    if (built.warning !== null) warning = built.warning
  }
  const originalText = segments.map((segment) => segment.text).join('')
  if (originalText.trim().length === 0) {
    throw new JmError('JM_TRANSCRIPTION_EMPTY', '没有识别到语音，请确认视频含有清晰人声')
  }
  const hex = input.backupHex ?? randomBytes(3).toString('hex')
  return {
    originalText,
    rawText: timeline.text,
    beforePunctuation: beforeParts.join(''),
    segments,
    punctuationChanges,
    timelineSummary: {
      schemaVersion: timeline.schemaVersion,
      sentenceCount: timeline.sentenceCount,
      wordCount: timeline.wordCount,
      gapCount: timeline.gapCount,
      repeatedLinesPreserved: true,
    },
    reviewCount: segments.filter((segment) => segment.needsReview).length,
    note: warning === null ? TRANSCRIPTION_BASE_NOTE : `${TRANSCRIPTION_BASE_NOTE}${warning}`,
    backups: appendScriptBackup(input.existingBackups ?? [], input.existingScript ?? '', input.now, hex),
    scriptToSave: originalText,
  }
}

import type { SpeechTranscriptionView } from '../mp-006-views.ts'
import { roundHalfEven } from './balanced-segments.ts'
import { JmError } from './errors.ts'
import { normalizeReviewText } from './opencc.ts'
import { totalSecondsOf } from './transcription-policy.ts'
import type { JmPaceAnalysis, JmPaceProfile } from './types.ts'

type Word = Pick<
  NonNullable<SpeechTranscriptionView['timeline']>['sentences'][number]['words'][number],
  'text' | 'beginMs' | 'endMs' | 'timingGap'
>
const timingError = '逐词时间不完整或顺序异常，语速待核，请试听参考音频'

function timedWord({ beginMs, endMs, timingGap }: Word, previousStart: number, previousEnd: number) {
  if (
    timingGap ||
    beginMs === null ||
    endMs === null ||
    beginMs < previousStart ||
    endMs < previousEnd ||
    endMs <= beginMs
  )
    throw new JmError('JM_PACE_UNRELIABLE', timingError)
  return { beginMs, endMs }
}

function reliableRate(characters: number, effectiveMs: number) {
  const rate = (characters * 1000) / Math.max(100, effectiveMs)
  if (!Number.isFinite(rate) || rate < 2.5 || rate > 7)
    throw new JmError('JM_PACE_UNRELIABLE', '语速超出可靠范围，待核，请试听后调整或更换参考音频')
  return roundHalfEven(rate, 2)
}

export function naturalPace(words: readonly Word[]) {
  let spokenCharacters = 0
  let timedWordCount = 0
  let excludedPauseMs = 0
  let first: number | undefined
  let previousStart = 0
  let last = 0
  for (const word of words) {
    const count = normalizeReviewText(word.text).length
    if (!count) continue
    const { beginMs, endMs } = timedWord(word, previousStart, last)
    if (first === undefined) first = beginMs
    else if (beginMs - last > 1500) excludedPauseMs += beginMs - last - 300
    previousStart = beginMs
    last = endMs
    spokenCharacters += count
    timedWordCount++
  }
  if (first === undefined || spokenCharacters < 15)
    throw new JmError('JM_NO_VALID_VOICE', '有效转写不足 15 字，语速待核，请提供更长的清晰口播')
  const effectiveMs = last - first - excludedPauseMs
  return {
    value: reliableRate(spokenCharacters, effectiveMs),
    spokenCharacters,
    effectiveMs,
    excludedPauseMs,
    wordCount: words.length,
    timedWordCount,
  }
}

function checkedWords(timeline: SpeechTranscriptionView['timeline'], durationMs: number | null) {
  const words = timeline?.sentences.flatMap((sentence) => sentence.words) ?? []
  if (
    timeline &&
    (timeline.wordCount !== words.length ||
      timeline.sentenceCount !== timeline.sentences.length ||
      timeline.timingGaps.some((gap) => gap.reason.includes('word')) ||
      (durationMs !== null && words.some((w) => w.endMs !== null && w.endMs > durationMs)) ||
      timeline.sentences.some((s) => !s.words.length && normalizeReviewText(s.text)))
  )
    throw new JmError('JM_PACE_UNRELIABLE', timingError)
  return words
}

export function transcribedPace(view: SpeechTranscriptionView) {
  const { transcriptionId, profileKey, timeline } = view
  const seconds = totalSecondsOf(view)
  const durationMs = seconds === null ? null : Math.round(seconds * 1000)
  const speechRate = naturalPace(checkedWords(timeline, durationMs))
  const profile: JmPaceProfile = {
    speed: speechRate.value,
    sample_seconds: roundHalfEven(speechRate.effectiveMs / 1000, 2),
    spoken_characters: speechRate.spokenCharacters,
    source: '参考音频自然语速',
    note: '已排除明显长停顿；参考音频内容不作为台词',
    analysis_id: transcriptionId,
    profile_key: profileKey,
  }
  // 只保留逐词计时的统计量。转写不能证明声学人声区间或静音区间。
  const analysis: JmPaceAnalysis = {
    analysis_id: transcriptionId,
    profile_key: profileKey,
    evidence: {
      transcriptionId,
      speechRate,
      ...(durationMs !== null && {
        audio: { normalized: { durationMs, sampleRate: view.normalization.sampleRate } },
      }),
    },
  }
  return { profile, analysis, effectiveMs: speechRate.effectiveMs }
}

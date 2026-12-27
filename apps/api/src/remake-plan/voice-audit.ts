import type {
  RemakeDubComparison,
  RemakeSpeechAnalysisSnapshot,
  RemakeTimeInterval,
  RemakeVoiceAudit,
} from './types.ts'

const SHORT_VOICE_MS = 260

function intervalDuration(interval: RemakeTimeInterval): number {
  return Math.max(0, interval.endMs - interval.beginMs)
}

function overlapMs(left: RemakeTimeInterval, right: RemakeTimeInterval): number {
  return Math.max(0, Math.min(left.endMs, right.endMs) - Math.max(left.beginMs, right.beginMs))
}

function isCovered(target: RemakeTimeInterval, candidates: readonly RemakeTimeInterval[]): boolean {
  const duration = intervalDuration(target)
  if (duration === 0) return false
  const covered = candidates.reduce((sum, item) => sum + overlapMs(target, item), 0)
  return covered >= Math.min(duration, Math.ceil(duration * 0.4))
}

function shortVoiceMissedIntervals(snapshot: RemakeSpeechAnalysisSnapshot): RemakeTimeInterval[] {
  const cloud = snapshot.voice?.intervals ?? []
  const local = snapshot.localVoice?.intervals ?? []
  const minLocalMs = snapshot.localVoice?.minVoiceMs ?? 160
  const missed: RemakeTimeInterval[] = []
  for (const interval of cloud) {
    const duration = intervalDuration(interval)
    const uncovered = !isCovered(interval, local)
    if (uncovered && duration <= Math.max(SHORT_VOICE_MS, minLocalMs + 80)) {
      missed.push(interval)
    }
  }
  return missed
}

const NON_SPEECH_REASONS = new Set([
  'insufficient_spoken_characters',
  'word_timing_incomplete',
  'speech_rate_out_of_range',
])

function hasNonSpeechReason(reasons: readonly string[]): boolean {
  return reasons.some((reason) => NON_SPEECH_REASONS.has(reason))
}

function isSuspiciousMusicInterval(
  interval: RemakeTimeInterval,
  cloud: readonly RemakeTimeInterval[],
  flagLongUnspeech: boolean,
): boolean {
  if (!isCovered(interval, cloud)) return true
  return flagLongUnspeech && intervalDuration(interval) >= 600
}

function musicFalsePositiveIntervals(snapshot: RemakeSpeechAnalysisSnapshot): RemakeTimeInterval[] {
  const cloud = snapshot.voice?.intervals ?? []
  const local = snapshot.localVoice?.intervals ?? []
  const flagLongUnspeech =
    snapshot.speechRate?.value === null && hasNonSpeechReason(snapshot.review?.reasons ?? [])
  return local.filter((interval) => isSuspiciousMusicInterval(interval, cloud, flagLongUnspeech))
}

function collectAuditNotes(input: {
  shortMissed: readonly RemakeTimeInterval[]
  musicRisks: readonly RemakeTimeInterval[]
  noValidVoice: boolean
  reviewRequired: boolean
}): string[] {
  const notes: string[] = []
  if (input.shortMissed.length > 0) {
    notes.push(`检测到 ${input.shortMissed.length} 段短人声存在本地 VAD 漏检风险，需人工复核。`)
  }
  if (input.musicRisks.length > 0) {
    notes.push(`检测到 ${input.musicRisks.length} 段连续能量区间存在背景音乐误报风险，已阻断虚假语速。`)
  }
  if (input.noValidVoice) {
    notes.push('未检测到有效人声，语速保持为空，不生成虚假语速。')
  }
  if (input.reviewRequired && notes.length === 0) {
    notes.push('语音区间证据需人工复核后再定稿。')
  }
  return notes
}

function hasNoValidVoice(snapshot: RemakeSpeechAnalysisSnapshot, reasons: readonly string[]): boolean {
  if (reasons.includes('no_valid_voice')) return true
  return (snapshot.voice?.totalMs ?? 0) === 0 && (snapshot.localVoice?.totalMs ?? 0) === 0
}

function resolveAuditedSpeechRate(
  snapshot: RemakeSpeechAnalysisSnapshot,
  reviewRequired: boolean,
): number | null {
  return reviewRequired ? null : (snapshot.speechRate?.value ?? null)
}

export function auditSpeechAnalysis(snapshot: RemakeSpeechAnalysisSnapshot | null): RemakeVoiceAudit {
  if (snapshot === null || snapshot.status !== 'succeeded') {
    return {
      shortVoiceMissed: false,
      shortVoiceIntervals: [],
      musicFalsePositive: false,
      musicRiskIntervals: [],
      noValidVoice: true,
      reviewRequired: true,
      speechRate: null,
      reasons: ['analysis_incomplete'],
      notes: ['人声区间分析尚未完成，暂交人工复核。'],
    }
  }
  const shortVoiceIntervals = shortVoiceMissedIntervals(snapshot)
  const musicRiskIntervals = musicFalsePositiveIntervals(snapshot)
  const reasons = [...(snapshot.review?.reasons ?? [])]
  const noValidVoice = hasNoValidVoice(snapshot, reasons)
  const reviewRequired =
    snapshot.review?.required === true ||
    shortVoiceIntervals.length > 0 ||
    musicRiskIntervals.length > 0 ||
    noValidVoice
  return {
    shortVoiceMissed: shortVoiceIntervals.length > 0,
    shortVoiceIntervals,
    musicFalsePositive: musicRiskIntervals.length > 0,
    musicRiskIntervals,
    noValidVoice,
    reviewRequired,
    speechRate: resolveAuditedSpeechRate(snapshot, reviewRequired),
    reasons,
    notes: collectAuditNotes({
      shortMissed: shortVoiceIntervals,
      musicRisks: musicRiskIntervals,
      noValidVoice,
      reviewRequired,
    }),
  }
}

type TimingEvidence = { intervals: readonly RemakeTimeInterval[] } | null

// 能量只用于标注差异，不能回填检测区间。
export function compareDubTiming(
  coverage: readonly import('../popost/dub-gateway.ts').Interval[],
  local: TimingEvidence,
  silence: TimingEvidence,
): RemakeDubComparison {
  const cloud = coverage.map(({ startMs, endMs }) => ({ beginMs: startMs, endMs }))
  return {
    coveredPauses:
      silence?.intervals.filter((pause) =>
        cloud.some((span) => overlapMs(span, pause) === intervalDuration(pause)),
      ) ?? null,
    possibleMisses:
      local?.intervals.filter(
        (span) => intervalDuration(span) <= SHORT_VOICE_MS && !isCovered(span, cloud),
      ) ?? null,
  }
}

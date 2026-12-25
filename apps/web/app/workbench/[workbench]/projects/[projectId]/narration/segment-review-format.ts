import type {
  JmSegmentCheck,
  JmSegmentReviewState,
  JmSegmentReviewStatus,
  JmSegmentReviewView,
  JmSegmentReviewsState,
} from '../../../../../../lib/jm-review-types.ts'

export const STATE_LABELS: Record<JmSegmentReviewState, string> = {
  unreviewed: '未复核',
  reviewing: '正在复核',
  review: '需要试听复核',
  passed: '已通过本地初筛',
  confirmed: '已试听确认',
}

export const TASK_STATUS_LABELS: Record<JmSegmentReviewsState['taskStatus'], string> = {
  draft: '待复核',
  reviewing: '复核中',
  review: '需要试听',
  complete: '可以继续',
}

const REVIEW_STATUS_LABELS: Record<JmSegmentReviewStatus, string> = {
  reviewing: '复核中',
  passed: '已通过本地初筛',
  review: '需要试听复核',
}

const CHECK_METRIC_KEYS = [
  'coverage',
  'tailCoverage',
  'missedWords',
  'silences',
  'recognizedText',
  'medianPitchHz',
  'reasons',
  'voiceNotice',
] as const

export function formatStamp(value: string): string {
  return value.length >= 16 ? `${value.slice(0, 16).replace('T', ' ')} UTC` : value
}

export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

export function formatPitch(value: number): string {
  return `${value.toFixed(1)} Hz`
}

export function hasCheckMetrics(check: JmSegmentCheck): boolean {
  return CHECK_METRIC_KEYS.some((key) => check[key] !== undefined)
}

function missedWordsPart(check: JmSegmentCheck): string {
  const words = check.missedWords
  return words && words.length > 0 ? `漏词 ${words.join('、')}` : ''
}

function silencesPart(check: JmSegmentCheck): string {
  const silences = check.silences
  return silences && silences.length > 0
    ? `长静音 ${silences.map(([begin, end]) => `${begin.toFixed(2)}–${end.toFixed(2)}秒`).join('、')}`
    : ''
}

function medianPitchPart(check: JmSegmentCheck): string {
  const pitch = check.medianPitchHz
  return pitch !== undefined && pitch !== null ? `音区 ${formatPitch(pitch)}` : ''
}

function reasonsPart(check: JmSegmentCheck): string {
  const reasons = check.reasons
  return reasons && reasons.length > 0 ? `原因：${reasons.join('；')}` : ''
}

export function reviewSummary(review: JmSegmentReviewView): string {
  const check = review.check
  const parts = [REVIEW_STATUS_LABELS[review.status]]
  if (check) {
    parts.push(
      missedWordsPart(check),
      silencesPart(check),
      medianPitchPart(check),
      check.voiceNotice ?? '',
      reasonsPart(check),
    )
  }
  return parts.filter((part) => part.length > 0).join(' · ')
}

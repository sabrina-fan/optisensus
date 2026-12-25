'use client'

import type { JmSegmentCheck } from '../../../../../../lib/jm-review-types.ts'
import { formatPercent, formatPitch, hasCheckMetrics } from './segment-review-format.ts'
import styles from './segment-review.module.css'

type CheckProps = {
  index: number
  check: JmSegmentCheck
}

function CoverageLine({ index, check }: CheckProps) {
  const hasCoverage = check.coverage !== undefined
  const hasTail = check.tailCoverage !== undefined
  if (!hasCoverage && !hasTail) return null
  return (
    <p className={styles.metaText} data-testid={`segment-coverage-${index}`}>
      {hasCoverage ? `台词覆盖率 ${formatPercent(check.coverage!)}（低于 85% 提示）` : ''}
      {hasCoverage && hasTail ? ' · ' : ''}
      {hasTail ? `尾段覆盖 ${formatPercent(check.tailCoverage!)}（低于 70% 提示）` : ''}
    </p>
  )
}

function MissedWordsLine({ index, check }: CheckProps) {
  if (check.missedWords === undefined) return null
  const missed = check.missedWords.length > 0
  return (
    <p className={missed ? styles.dangerText : styles.metaText} data-testid={`segment-missed-${index}`}>
      {missed ? `漏词：${check.missedWords.join('、')}` : '漏词：未发现'}
    </p>
  )
}

function SilencesLine({ index, check }: CheckProps) {
  if (check.silences === undefined) return null
  const detected = check.silences.length > 0
  const text = detected
    ? `长静音：${check.silences.map(([begin, end]) => `${begin.toFixed(2)}–${end.toFixed(2)} 秒`).join('、')}`
    : '长静音（≥ 1500 ms）：未检出'
  return (
    <p className={detected ? styles.dangerText : styles.metaText} data-testid={`segment-silences-${index}`}>
      {text}
    </p>
  )
}

function RecognizedLine({ index, check }: CheckProps) {
  if (check.recognizedText === undefined) return null
  return (
    <p className={styles.metaText} data-testid={`segment-recognized-${index}`}>
      识别台词：{check.recognizedText}
    </p>
  )
}

function pitchSummary(check: JmSegmentCheck): string {
  const parts: string[] = []
  if (check.medianPitchHz === null) parts.push('本段常用音区：未能测量')
  else if (check.medianPitchHz !== undefined) {
    parts.push(`本段常用音区：${formatPitch(check.medianPitchHz)}`)
  }
  if (check.referencePitchHz !== undefined && check.referencePitchHz !== null) {
    parts.push(`参考音区：${formatPitch(check.referencePitchHz)}`)
  }
  if (check.duration !== undefined) parts.push(`片段时长：${check.duration.toFixed(2)} 秒`)
  return parts.join(' · ')
}

function PitchLine({ index, check }: CheckProps) {
  if (check.medianPitchHz === undefined && check.referencePitchHz === undefined) return null
  return (
    <p className={styles.metaText} data-testid={`segment-pitch-${index}`}>
      {pitchSummary(check)}
    </p>
  )
}

function VoiceNoticeLine({ index, check }: CheckProps) {
  if (!check.voiceNotice) return null
  return (
    <p className={styles.warningBox} data-testid={`segment-voice-notice-${index}`}>
      {check.voiceNotice}
    </p>
  )
}

function ReasonsBlock({ index, check }: CheckProps) {
  if (check.reasons === undefined || check.reasons.length === 0) return null
  return (
    <div className={styles.reasonBox} data-testid={`segment-reasons-${index}`}>
      <strong>复核原因：</strong>
      <ul>
        {check.reasons.map((reason, reasonIndex) => (
          <li key={`${reasonIndex}-${reason}`}>{reason}</li>
        ))}
      </ul>
    </div>
  )
}

function NoteLine({ index, check }: CheckProps) {
  if (!check.note) return null
  return (
    <p className={styles.metaText} data-testid={`segment-note-${index}`}>
      {check.note}
    </p>
  )
}

export function CheckSummary({ index, check }: { index: number; check: JmSegmentCheck | null }) {
  if (!check) return null
  if (!hasCheckMetrics(check)) return null
  return (
    <div className={styles.checkBox} data-testid={`segment-check-${index}`}>
      <CoverageLine index={index} check={check} />
      <MissedWordsLine index={index} check={check} />
      <SilencesLine index={index} check={check} />
      <RecognizedLine index={index} check={check} />
      <PitchLine index={index} check={check} />
      <VoiceNoticeLine index={index} check={check} />
      <ReasonsBlock index={index} check={check} />
      <NoteLine index={index} check={check} />
    </div>
  )
}

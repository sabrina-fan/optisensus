'use client'

import {
  formatClockSeconds,
  progressStepIndex,
  transcriptionStatusLabel,
} from '../../../../../../lib/jm-transcription-form.ts'
import type { JmTranscriptionView } from '../../../../../../lib/jm-transcription-types.ts'
import styles from './transcription.module.css'

const STEPS = ['提取音轨', '加载模型', '识别文字', '保存文案'] as const
const STATUS_STEPS: Partial<Record<JmTranscriptionView['status'], number>> = {
  normalizing: 0,
  transcribing: 2,
  saving: 3,
}

function isInterruptedStatus(status: JmTranscriptionView['status']): boolean {
  return status === 'failed' || status === 'cancelled'
}

function progressStageStep(transcription: JmTranscriptionView): number | null {
  const stage = transcription.progress?.stage
  if (stage === undefined || stage === 'queued' || stage === 'failed') return null
  return progressStepIndex(stage)
}

function stepIndexFor(transcription: JmTranscriptionView): number {
  if (transcription.status === 'succeeded') return 4
  if (isInterruptedStatus(transcription.status)) return -1
  return progressStageStep(transcription) ?? STATUS_STEPS[transcription.status] ?? -1
}

function progressPercent(transcription: JmTranscriptionView): number | null {
  if (transcription.status === 'succeeded') return 100
  return transcription.progress?.percent ?? null
}

function interruptedMessage(transcription: JmTranscriptionView): string {
  const fallback =
    transcription.status === 'failed' ? (transcription.error?.message ?? '识别失败') : '已取消转写'
  return transcription.progress?.message ?? fallback
}

function progressMessage(transcription: JmTranscriptionView): string {
  if (transcription.status === 'succeeded') return '识别完成，已保存识别原文与校对信息'
  if (isInterruptedStatus(transcription.status)) return interruptedMessage(transcription)
  return transcription.progress?.message ?? transcriptionStatusLabel(transcription.status)
}

function progressTimeText(transcription: JmTranscriptionView): string | null {
  const progress = transcription.progress
  if (!progress) return null
  const processed = formatClockSeconds(progress.processedSeconds)
  if (progress.totalSeconds === null) return `已识别音频 ${processed}`
  return `已识别音频 ${processed} / ${formatClockSeconds(progress.totalSeconds)}`
}

function ProgressBar({ percent, active }: { percent: number | null; active: boolean }) {
  if (percent === null) {
    if (!active) return null
    return (
      <div
        className={styles.progressTrackIndeterminate}
        role="progressbar"
        aria-label="转写进度"
        data-testid="transcription-progressbar"
        aria-valuetext="处理中"
        data-indeterminate="true"
      >
        <span className={styles.progressFillIndeterminate} />
      </div>
    )
  }
  return (
    <div
      className={styles.progressTrack}
      role="progressbar"
      aria-label="转写进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%`}
      data-testid="transcription-progressbar"
      data-indeterminate="false"
    >
      <span className={styles.progressFill} style={{ width: `${percent}%` }} />
    </div>
  )
}

function StepList({ current }: { current: number }) {
  return (
    <ol className={styles.steps}>
      {STEPS.map((label, index) => {
        const state =
          current >= 4 ? 'done' : index < current ? 'done' : index === current ? 'active' : 'pending'
        return (
          <li
            key={label}
            className={styles[`step_${state}`]}
            data-testid={`transcription-step-${index}`}
            data-step-status={state}
          >
            {label}
          </li>
        )
      })}
    </ol>
  )
}

export function TranscriptionProgress({ transcription }: { transcription: JmTranscriptionView }) {
  const percent = progressPercent(transcription)
  const active = ['queued', 'normalizing', 'transcribing', 'saving'].includes(transcription.status)
  const interrupted = isInterruptedStatus(transcription.status)
  const valueText = percent === null ? (interrupted ? '未完成' : '处理中') : `${percent}%`
  const timeText = progressTimeText(transcription)
  return (
    <div
      className={styles.progress}
      aria-live="polite"
      data-testid="transcription-progress"
      data-status={transcription.status}
      data-progress-stage={transcription.progress?.stage ?? ''}
      data-percent={percent === null ? 'indeterminate' : String(percent)}
    >
      <div className={styles.progressHead}>
        <strong data-testid="transcription-status">{transcriptionStatusLabel(transcription.status)}</strong>
        <span className={styles.progressValue} data-testid="transcription-progress-percent">
          {valueText}
        </span>
      </div>
      <ProgressBar percent={percent} active={active} />
      <StepList current={stepIndexFor(transcription)} />
      <p className={styles.progressMessage} data-testid="transcription-progress-message">
        {progressMessage(transcription)}
      </p>
      {timeText ? (
        <p className={styles.metaText} data-testid="transcription-progress-time">
          {timeText}
        </p>
      ) : null}
    </div>
  )
}

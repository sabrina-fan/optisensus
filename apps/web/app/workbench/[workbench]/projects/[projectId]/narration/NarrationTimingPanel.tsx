'use client'

import {
  parsePaceEvidence,
  type PaceEvidence,
  type PaceInterval,
} from '../../../../../../lib/narration-pace.ts'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { JmPaceProfile, JmTask } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'

type FieldChange = (field: keyof NarrationForm, value: string) => void

type TimingPanelProps = {
  form: NarrationForm
  currentTask: JmTask | null
  disabled: boolean
  onFieldChange: FieldChange
  onPlan: () => void
  onCalibrate: () => void
}

function percent(value: number, total: number): number {
  if (total <= 0) return 0
  return Math.max(0, Math.min(100, (value / total) * 100))
}

function TimelineMarks({
  intervals,
  total,
  kind,
}: {
  intervals: PaceInterval[]
  total: number
  kind: string
}) {
  return (
    <>
      {intervals.map((interval, index) => {
        const left = percent(interval.beginMs, total)
        const width = Math.max(0.3, percent(interval.endMs - interval.beginMs, total))
        return (
          <rect
            key={`${kind}-${index}`}
            className={kind === 'voice' ? styles.timelineVoice : styles.timelineSilence}
            data-interval-kind={kind}
            x={left}
            y={kind === 'voice' ? 4 : 1}
            width={Math.min(width, 100 - left)}
            height={kind === 'voice' ? 16 : 22}
          />
        )
      })}
    </>
  )
}

function PaceTimeline({ evidence }: { evidence: PaceEvidence }) {
  const rate = evidence.speechRate
  return (
    <div className={styles.paceEvidence} data-testid="narration-pace-evidence">
      <p className={styles.metaText} data-testid="narration-pace-metrics">
        样本总长 {(evidence.durationMs / 1000).toFixed(1)} 秒
        {rate
          ? ` · 有效口播 ${rate.spokenCharacters} 字 · 有效时长 ${((rate.effectiveMs ?? 0) / 1000).toFixed(1)} 秒 · 排除停顿 ${(rate.excludedPauseMs / 1000).toFixed(1)} 秒`
          : ''}
      </p>
      <svg
        className={styles.paceTimeline}
        data-testid="narration-pace-timeline"
        viewBox="0 0 100 24"
        preserveAspectRatio="none"
        role="img"
        aria-label="语音分析人声与静音时间线"
      >
        <rect className={styles.timelineTrack} x="0" y="0" width="100" height="24" />
        <TimelineMarks intervals={evidence.silence} total={evidence.durationMs} kind="silence" />
        <TimelineMarks intervals={evidence.voice} total={evidence.durationMs} kind="voice" />
      </svg>
      <div className={styles.timelineLegend}>
        <span>
          <i className={styles.legendVoice} />
          人声区间 {evidence.voice.length} 段
        </span>
        <span>
          <i className={styles.legendSilence} />
          静音区间 {evidence.silence.length} 段
        </span>
        {evidence.sampleRate ? <span>标准化 {evidence.sampleRate} Hz</span> : null}
      </div>
    </div>
  )
}

function PaceProfileBlock({ profile }: { profile: JmPaceProfile }) {
  return (
    <div className={styles.paceProfile} data-testid="narration-pace-profile">
      <p className={styles.selectedLine}>
        参考语速 {profile.speed} 字/秒 · 样本 {profile.sample_seconds} 秒 · 有效口播{' '}
        {profile.spoken_characters} 字 · {profile.source}
      </p>
      <p className={styles.metaText}>{profile.note}</p>
    </div>
  )
}

function TimingSummary({ currentTask }: { currentTask: JmTask | null }) {
  const timing = currentTask?.timing
  if (!timing) {
    return (
      <p className={styles.metaText} data-testid="narration-timing-summary">
        尚未保存分段规划；保存草稿后可规划或校准语速。
      </p>
    )
  }
  return (
    <p className={styles.selectedLine} data-testid="narration-timing-summary">
      {timing.segments} 段 · 总时长 {timing.total_seconds} 秒 · 语速 {timing.speech_rate} 字/秒 ·{' '}
      {timing.source}
    </p>
  )
}

function TimingControls({
  form,
  disabled,
  onFieldChange,
}: Pick<TimingPanelProps, 'form' | 'disabled' | 'onFieldChange'>) {
  return (
    <div className={styles.twoColumns}>
      <label className={styles.field}>
        <span>时长来源</span>
        <select
          className={styles.select}
          data-testid="narration-duration-source"
          value={form.durationSource}
          disabled={disabled}
          onChange={(event) => onFieldChange('durationSource', event.target.value)}
        >
          <option value="auto">自动估算（优先对标视频）</option>
          <option value="text">按目标总时长</option>
          <option value="benchmark">按对标视频基准</option>
        </select>
      </label>
      <label className={styles.field}>
        <span>预计总时长（秒）</span>
        <input
          className={styles.input}
          data-testid="narration-expected-seconds"
          type="number"
          step="0.1"
          min="0"
          placeholder="留空按所选来源估算"
          value={form.expectedSeconds}
          disabled={disabled}
          onChange={(event) => onFieldChange('expectedSeconds', event.target.value)}
        />
      </label>
    </div>
  )
}

function TimingHeader({ currentTask }: { currentTask: JmTask | null }) {
  const profile = currentTask?.pace_profile ?? null
  return (
    <div className={styles.subHead}>
      <h3>语速校准与均衡分段</h3>
      {profile ? (
        <span className={styles.okBadge} data-testid="narration-pace-badge">
          {currentTask?.speed === profile.speed ? '已校准' : '已测量，未应用'}
        </span>
      ) : null}
    </div>
  )
}

function TimingActions({
  currentTask,
  disabled,
  onPlan,
  onCalibrate,
}: Pick<TimingPanelProps, 'currentTask' | 'disabled' | 'onPlan' | 'onCalibrate'>) {
  const hasTask = currentTask !== null
  const hasVoice = currentTask !== null && currentTask.media.voice !== null
  const planDisabled = disabled || !hasTask
  return (
    <div className={styles.actions}>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-plan"
        disabled={planDisabled}
        onClick={onPlan}
      >
        按目标均衡分段
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-calibrate-pace"
        disabled={planDisabled || !hasVoice}
        onClick={onCalibrate}
      >
        重新测量并应用参考语速
      </button>
      {hasTask ? null : <span className={styles.metaText}>先保存草稿再规划或校准。</span>}
      {hasTask && !hasVoice ? (
        <span className={styles.metaText}>先套用含音色的授权素材库再校准。</span>
      ) : null}
    </div>
  )
}

function TimingEvidence({ currentTask }: { currentTask: JmTask | null }) {
  const profile = currentTask?.pace_profile ?? null
  const evidence = parsePaceEvidence(currentTask?.pace_analysis ?? null)
  return (
    <>
      {profile ? <PaceProfileBlock profile={profile} /> : null}
      {evidence ? <PaceTimeline evidence={evidence} /> : null}
    </>
  )
}

export function NarrationTimingPanel({
  form,
  currentTask,
  disabled,
  onFieldChange,
  onPlan,
  onCalibrate,
}: TimingPanelProps) {
  return (
    <div className={styles.sectionBlock} data-testid="narration-timing-panel">
      <TimingHeader currentTask={currentTask} />
      <TimingControls form={form} disabled={disabled} onFieldChange={onFieldChange} />
      <TimingActions
        currentTask={currentTask}
        disabled={disabled}
        onPlan={onPlan}
        onCalibrate={onCalibrate}
      />
      {currentTask?.media.voice && (
        <p className={styles.metaText} data-testid="narration-pace-recovery">
          测量中断后，请用原账号在当前任务再次校准。系统优先查找原单，重新测量可能产生费用。
        </p>
      )}
      <TimingSummary currentTask={currentTask} />
      <TimingEvidence currentTask={currentTask} />
    </div>
  )
}

export function VoiceReferenceActions({
  currentTask,
  libraryId,
  disabled,
  onApplyLibrary,
}: {
  currentTask: JmTask | null
  libraryId: string
  disabled: boolean
  onApplyLibrary: (measure?: boolean) => void
}) {
  return (
    <div className={styles.actions}>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-apply-library"
        disabled={disabled || !currentTask || !libraryId}
        onClick={() => onApplyLibrary()}
      >
        套用人物与音色
      </button>
      {currentTask?.kind === 'narration' ? (
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-apply-and-measure"
          disabled={disabled || !libraryId}
          onClick={() => onApplyLibrary(true)}
        >
          套用并测量参考语速
        </button>
      ) : null}
      {!currentTask ? <span className={styles.metaText}>先保存草稿再套用素材库。</span> : null}
    </div>
  )
}

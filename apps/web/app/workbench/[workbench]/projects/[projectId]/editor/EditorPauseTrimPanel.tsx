'use client'

import {
  pauseCutReasonLabel,
  pauseCutStatusLabel,
  pauseIntervalLabel,
  pauseOptionsLabel,
} from '../../../../../../lib/editor-model.ts'
import type { EditorPauseTrimCutPoint, EditorPauseTrimEvidence } from '../../../../../../lib/editor-types.ts'
import type { EditorPauseTrimState } from './use-editor-pause-trim.ts'
import styles from './editor.module.css'
import pauseStyles from './editor-pause.module.css'

function PauseStatus({
  pause,
  canWrite,
  busy,
}: {
  pause: EditorPauseTrimState
  canWrite: boolean
  busy: boolean
}) {
  const state = pause.error ? 'error' : pause.loading ? 'loading' : pause.draft.enabled ? 'ready' : 'off'
  const label = pause.error
    ? pause.analysis
      ? '重新分析失败，已保留原分析'
      : '分析失败，停顿剪辑保持关闭'
    : pause.loading
      ? '正在分析原片停顿…'
      : pause.draft.enabled
        ? `已开启 · 分析 ${pause.draft.analysisId ?? '—'}`
        : '已关闭 · 保留全片与全部原音轨'
  return (
    <div className={pauseStyles.pauseHead}>
      {canWrite && (
        <label className={pauseStyles.pauseToggle}>
          <input
            type="checkbox"
            checked={pause.draft.enabled}
            disabled={busy}
            data-testid="editor-pause-toggle"
            onChange={(event) => void pause.toggle(event.currentTarget.checked)}
          />
          <span>开启按停顿剪辑口播</span>
        </label>
      )}
      <span
        className={pauseStyles.pauseStatus}
        data-testid="editor-pause-status"
        data-state={state}
        data-enabled={String(pause.draft.enabled)}
      >
        {label}
      </span>
    </div>
  )
}

function IntervalList({
  label,
  intervals,
  totalMs,
  testId,
}: {
  label: string
  intervals: readonly { beginMs: number; endMs: number }[]
  totalMs?: number | undefined
  testId: string
}) {
  return (
    <div className={pauseStyles.pauseBlock}>
      <span className={styles.fieldLabel}>
        {label}（{intervals.length} 段{totalMs === undefined ? '' : `，共 ${totalMs}ms`}）
      </span>
      {intervals.length === 0 ? (
        <span className={styles.emptyNote}>无</span>
      ) : (
        <ul className={pauseStyles.pauseIntervals} data-testid={testId}>
          {intervals.map((interval, index) => (
            <li key={`${interval.beginMs}-${interval.endMs}-${index}`}>{pauseIntervalLabel(interval)}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PauseEvidence({ evidence }: { evidence: EditorPauseTrimEvidence }) {
  return (
    <div className={pauseStyles.pauseEvidence} data-testid="editor-pause-evidence">
      <IntervalList
        label="静音区间"
        intervals={evidence.silence.intervals}
        totalMs={evidence.silence.totalMs}
        testId="editor-pause-silence-interval"
      />
      {evidence.engine === 'ffmpeg' && evidence.schemaVersion === 'ffmpeg.silence.v1' ? (
        <p className={styles.warning} data-testid="editor-pause-review">
          FFmpeg 仅检测静音，未检测人声。请回听原片，逐处手动确认后才会剪短停顿。
        </p>
      ) : (
        <VoiceEvidence evidence={evidence} />
      )}
    </div>
  )
}

function VoiceEvidence({ evidence }: { evidence: Exclude<EditorPauseTrimEvidence, { engine: 'ffmpeg' }> }) {
  const comparison = evidence.voiceComparison
  return (
    <>
      <IntervalList
        label="云端人声区间"
        intervals={evidence.voice.intervals}
        totalMs={evidence.voice.totalMs}
        testId="editor-pause-voice-interval"
      />
      <IntervalList
        label="本地人声区间"
        intervals={evidence.localVoice.intervals}
        totalMs={evidence.localVoice.totalMs}
        testId="editor-pause-local-voice-interval"
      />
      <div
        className={comparison.consistent ? pauseStyles.pauseCompareOk : styles.warning}
        data-testid="editor-pause-comparison"
        data-consistent={String(comparison.consistent)}
      >
        云端/本地人声对照：{comparison.consistent ? '一致' : '不一致'}
        {comparison.overlapMs === undefined ? '' : ` · 重叠 ${comparison.overlapMs}ms`}
        {comparison.cloudVoiceMs === undefined ? '' : ` · 云端 ${comparison.cloudVoiceMs}ms`}
        {comparison.localVoiceMs === undefined ? '' : ` · 本地 ${comparison.localVoiceMs}ms`}
      </div>
      {evidence.review.required ? (
        <p className={styles.warning} data-testid="editor-pause-review">
          分析结果需人工复核：
          {evidence.review.reasons.length > 0
            ? evidence.review.reasons.map((reason) => pauseCutReasonLabel(reason)).join('、')
            : '证据不足'}
          ；不确定的剪辑点不会应用。
        </p>
      ) : (
        <p className={pauseStyles.pauseCompareOk} data-testid="editor-pause-review">
          分析证据无需人工复核。
        </p>
      )}
    </>
  )
}

function PauseCutRow({
  cut,
  index,
  checked,
  disabled,
  onToggle,
}: {
  cut: EditorPauseTrimCutPoint
  index: number
  checked: boolean
  disabled: boolean
  onToggle: (id: string, checked: boolean) => void
}) {
  const blocked = cut.status !== 'pending' || cut.reasons.length > 0
  return (
    <li
      className={pauseStyles.pauseCut}
      data-testid="editor-pause-cut"
      data-id={cut.id}
      data-status={cut.status}
      data-from-frame={cut.fromFrame}
      data-to-frame={cut.toFrame}
      data-reasons={cut.reasons.join(',')}
    >
      <label className={pauseStyles.pauseCutHead}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled || blocked}
          data-testid="editor-pause-cut-confirm"
          onChange={(event) => onToggle(cut.id, event.currentTarget.checked)}
        />
        <span>
          #{index + 1} · 源 {cut.fromFrame}–{cut.toFrame} 帧（
          {pauseIntervalLabel({ beginMs: cut.cutStartMs, endMs: cut.cutEndMs })}） ·{' '}
          {pauseCutStatusLabel(cut.status)}
        </span>
      </label>
      <p className={styles.historyMeta}>
        静音 {pauseIntervalLabel({ beginMs: cut.silenceStartMs, endMs: cut.silenceEndMs })} · 两端留白 200ms ·
        应用后移除 {cut.toFrame - cut.fromFrame} 帧
      </p>
      {cut.reasons.length > 0 ? (
        <p className={styles.errorText} data-testid="editor-pause-cut-reasons">
          {cut.reasons.map((reason) => pauseCutReasonLabel(reason)).join('、')}
        </p>
      ) : null}
    </li>
  )
}

function PauseCuts({
  pause,
  canWrite,
  busy,
}: {
  pause: EditorPauseTrimState
  canWrite: boolean
  busy: boolean
}) {
  const analysis = pause.analysis
  if (pause.loading) {
    return (
      <p className={styles.note} data-testid="editor-pause-loading">
        正在检测原片中的静音区间…
      </p>
    )
  }
  if (!analysis) return null
  const cuts = analysis.cutPoints
  return (
    <div className={pauseStyles.pauseCutsBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>可复核停顿剪辑点（仅勾选且待确认的剪辑点会应用）</span>
        <span className={styles.hint} data-testid="editor-pause-cut-count">
          共 {cuts.length} 处 · 已勾选 {pause.draft.confirmedCutPointIds.length} 处
        </span>
      </div>
      <span className={styles.hint} data-testid="editor-pause-options">
        {pauseOptionsLabel(analysis.options)}
      </span>
      <PauseEvidence evidence={analysis.evidence} />
      {cuts.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-pause-empty">
          未找到可复核的停顿剪辑点，保存时保留全片与全部原音轨。
        </p>
      ) : (
        <ul className={pauseStyles.pauseCuts} data-testid="editor-pause-cuts">
          {cuts.map((cut, index) => (
            <PauseCutRow
              key={cut.id}
              cut={cut}
              index={index}
              checked={pause.draft.confirmedCutPointIds.includes(cut.id)}
              disabled={!canWrite || busy}
              onToggle={pause.toggleCut}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

export function EditorPauseTrimPanel({
  pause,
  canWrite,
  busy,
}: {
  pause: EditorPauseTrimState
  canWrite: boolean
  busy: boolean
}) {
  return (
    <div
      className={pauseStyles.pausePanel}
      data-testid="editor-pause-panel"
      data-enabled={String(pause.draft.enabled)}
    >
      <div className={pauseStyles.pauseIntro}>
        <span className={styles.fieldLabel}>按停顿剪辑口播</span>
        {canWrite && (
          <p className={styles.note}>
            默认关闭，保留全片与原音轨。开启后请逐处复核静音区间。仅剪去手动确认的停顿，保留字幕和替换时段。
          </p>
        )}
      </div>
      <PauseStatus pause={pause} canWrite={canWrite} busy={busy} />
      {canWrite && pause.draft.enabled && pause.analysis && !pause.loading ? (
        <button
          type="button"
          className="os-button os-button--secondary"
          data-testid="editor-pause-redo"
          disabled={busy}
          onClick={() => {
            const previous = pause.analysis?.analysisId
            if (previous && window.confirm('重新分析可能产生费用，成功后会清除当前剪辑点勾选。继续吗？')) {
              void pause.toggle(true, previous)
            }
          }}
        >
          重新分析停顿
        </button>
      ) : null}
      {pause.error ? (
        <div className={styles.errorAlert} role="alert" data-testid="editor-pause-error">
          {pause.error}
        </div>
      ) : null}

      {pause.draft.enabled ? <PauseCuts pause={pause} canWrite={canWrite} busy={busy} /> : null}
    </div>
  )
}

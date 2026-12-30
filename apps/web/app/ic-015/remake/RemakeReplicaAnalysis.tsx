'use client'

import type {
  RemakePlanAnalysis,
  RemakePlanDetail,
  RemakePlanVoiceAudit,
} from '../../../lib/remake-plan-types.ts'
import contentStyles from './RemakeContent.module.css'
import styles from './Remake.module.css'

function audioSummaryLabel(sound: RemakePlanAnalysis['sound']): string {
  if (!sound.hasAudio) return '无音轨'
  return sound.silent ? '静音' : '有声音'
}

function VoiceIntervals({ speech }: { speech: RemakePlanAnalysis['sound']['speech'] }) {
  if (!speech?.voice) return null
  const { voice, speechRate } = speech
  return (
    <p className={styles.hint} data-testid="replica-voice-intervals">
      {voice.intervals.length} 段人声，共 {voice.totalMs} 毫秒
      {speechRate?.wordCount === 0 && speechRate.value === null ? ' · 无逐词时间戳' : ''}
    </p>
  )
}

function AnalysisMeta({ analysis }: { analysis: RemakePlanAnalysis }) {
  return (
    <dl className={contentStyles.frameMeta}>
      <div>
        <dt>时间线</dt>
        <dd data-testid="replica-timeline">{`${analysis.width}×${analysis.height} · ${analysis.frames} 帧 @ ${analysis.fps}fps`}</dd>
      </div>
      <div>
        <dt>切点 / 分镜</dt>
        <dd data-testid="replica-shot-count">{`${analysis.shotCount} 镜（检出 ${analysis.officialCuts} 切点）`}</dd>
      </div>
      <div>
        <dt>深度辅助</dt>
        <dd data-testid="replica-depth-flag">{analysis.depthApplied ? '已应用' : '未启用（普通复刻）'}</dd>
      </div>
      <div>
        <dt>音轨</dt>
        <dd>{audioSummaryLabel(analysis.sound)}</dd>
      </div>
    </dl>
  )
}

function VoiceAuditBox({ audit }: { audit: RemakePlanVoiceAudit }) {
  const flags = [
    audit.shortVoiceMissed ? '存在短人声漏检风险' : '',
    audit.musicFalsePositive ? '存在背景音乐误报风险' : '',
    audit.noValidVoice ? '无有效人声' : '',
    `语速：${audit.speechRate === null ? '空（不输出虚假语速）' : `${audit.speechRate} 字/秒`}`,
  ].filter(Boolean)
  return (
    <div
      className={audit.reviewRequired ? styles.notice : contentStyles.basisBox}
      data-testid="replica-voice-audit"
      data-short-voice-missed={String(audit.shortVoiceMissed)}
      data-music-false-positive={String(audit.musicFalsePositive)}
      data-no-valid-voice={String(audit.noValidVoice)}
      data-review-required={String(audit.reviewRequired)}
    >
      <div>
        <strong>语音核对：</strong>
        <span>{flags.join(' · ')}</span>
      </div>
      {audit.notes.length > 0 ? <p className={styles.muted}>{audit.notes.join(' ')}</p> : null}
    </div>
  )
}

export function RemakeReplicaAnalysis({
  detail,
  canWrite,
  busy,
  onReconcile,
  onCancel,
}: {
  detail: RemakePlanDetail
  canWrite: boolean
  busy: string | null
  onReconcile: () => void
  onCancel: () => void
}) {
  const { plan } = detail
  const analysis = plan.analysis
  const audit = analysis?.sound.voiceAudit ?? null
  return (
    <div className={styles.extractBox} data-testid="replica-analysis-box" data-status={plan.analysisStatus}>
      <div className={styles.panelHeader}>
        <h3>分镜与人声区间核对</h3>
        <span className={styles.lockBadge} data-testid="replica-analysis-status">
          {plan.analysisStatus}
        </span>
      </div>
      {analysis && (
        <>
          <AnalysisMeta analysis={analysis} />
          <VoiceIntervals speech={analysis.sound.speech} />
        </>
      )}
      {audit ? <VoiceAuditBox audit={audit} /> : null}
      {analysis?.notes.length ? <p className={styles.muted}>{analysis.notes.join(' · ')}</p> : null}
      {plan.analysisStatus === 'analyzing' && canWrite ? (
        <div className={styles.importControls}>
          <button
            type="button"
            className={styles.button}
            data-testid="replica-reconcile-analysis"
            disabled={busy !== null}
            onClick={onReconcile}
          >
            刷新分析
          </button>
          <button
            type="button"
            className={styles.button}
            data-testid="replica-cancel-analysis"
            disabled={busy !== null}
            onClick={onCancel}
          >
            取消分析
          </button>
        </div>
      ) : null}
    </div>
  )
}

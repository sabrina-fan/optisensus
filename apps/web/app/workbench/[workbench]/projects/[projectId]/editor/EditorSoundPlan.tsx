'use client'

import { SoundLocate } from './EditorSoundTrack.tsx'
import {
  effectiveActionsOf,
  formatDb,
  formatSeconds,
  mutedShotsLabel,
  previewCuesOf,
  soundActionStatusLabel,
  soundProfileLabel,
} from '../../../../../../lib/sound-model.ts'
import type { SoundPreviewCue } from '../../../../../../lib/sound-draft-types.ts'
import type { SoundProfile, SoundSnapshot } from '../../../../../../lib/sound-types.ts'
import type { EditorSoundState } from './use-editor-sound.ts'
import styles from './editor.module.css'
import sound from './editor-sound.module.css'

function SoundActionRow({
  action,
  active,
  state,
  plan,
}: {
  action: SoundSnapshot['actions'][number]
  active: boolean
  state: EditorSoundState
  plan: SoundSnapshot
}) {
  const muted = state.draft.mutedShots.includes(action.shotIndex)
  const gain = state.draft.profile === 'natural' ? action.naturalGainDb : action.softGainDb
  const stateLabel = soundActionStatusLabel(action, state.draft)
  return (
    <li
      className={styles.row}
      data-testid="editor-sound-action"
      data-action-id={action.id}
      data-frame={action.frame}
      data-time={action.timeSeconds}
      data-shot-index={action.shotIndex}
      data-kind={action.kind}
      data-active={String(active)}
      data-muted={String(muted)}
      data-soft-eligible={String(action.softEligible)}
      data-builtin={String(action.builtin)}
      data-source={action.source}
      data-license={action.license}
      data-catalog-id={action.catalogId}
      data-asset-id={action.asset?.assetId ?? ''}
      data-version-id={action.asset?.versionId ?? ''}
    >
      <span className={sound.soundRowMain}>
        <strong>{action.label}</strong> · 帧 {action.frame}（{formatSeconds(action.timeSeconds)}）· 镜头{' '}
        {action.shotIndex + 1} · {stateLabel}
        {active ? ` · ${formatDb(gain)}` : ''}
      </span>
      <SoundLocate frame={action.frame} />
      <SoundCredits action={action} plan={plan} />
    </li>
  )
}

function SoundActionList({
  state,
  plan,
  actions,
  cues,
}: {
  state: EditorSoundState
  plan: SoundSnapshot
  actions: SoundSnapshot['actions']
  cues: SoundPreviewCue[]
}) {
  const activeIds = new Set(cues.map((cue) => cue.actionId))
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>动作点与音效编排</span>
        <span className={styles.hint} data-testid="editor-sound-counts">
          {actions.length} 个动作 · 生效 {cues.length} 个音效 · 关闭镜头{' '}
          {mutedShotsLabel(state.draft.mutedShots)}
        </span>
      </div>
      <ul className={styles.rows}>
        {actions.map((action) => (
          <SoundActionRow
            key={action.id}
            action={action}
            active={activeIds.has(action.id)}
            state={state}
            plan={plan}
          />
        ))}
      </ul>
    </div>
  )
}

function SoundCueList({ cues, profile }: { cues: SoundPreviewCue[]; profile: SoundProfile }) {
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>当前模式音效时间点（{soundProfileLabel(profile)}）</span>
        <span className={styles.hint}>按动作帧换算 48000Hz sample 起音位置</span>
      </div>
      {cues.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-sound-cues-empty">
          当前模式无动作音效：完整口播与固定配乐仍然保留。
        </p>
      ) : (
        <ul className={styles.rows}>
          {cues.map((cue) => (
            <li
              key={cue.actionId}
              className={styles.row}
              data-testid="editor-sound-cue"
              data-action-id={cue.actionId}
              data-frame={cue.frame}
              data-sample-start={cue.sampleStart}
              data-shot-index={cue.shotIndex}
              data-gain-db={cue.gainDb}
              data-source={cue.source}
              data-license={cue.license}
              data-builtin={String(cue.builtin)}
              data-soft-eligible={String(cue.softEligible)}
            >
              <span className={sound.soundRowMain}>
                帧 {cue.frame} · {formatSeconds(cue.timeSeconds)}（{soundProfileLabel(profile)}）· sample{' '}
                {cue.sampleStart} · {cue.label} · {formatDb(cue.gainDb)}
              </span>
              <span className={styles.hint}>
                {cue.builtin ? '内置合成' : '外部素材'} · {cue.source} · {cue.license}
                {cue.durationSeconds > 0 ? ` · ${formatSeconds(cue.durationSeconds)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function SoundRevisionList({ state }: { state: EditorSoundState }) {
  const revisions = state.sound?.revisions ?? []
  const current = state.sound?.currentRevision ?? null
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>音效修订历史</span>
        <span className={styles.hint} data-testid="editor-sound-revision-count">
          {revisions.length} 个修订
        </span>
      </div>
      {revisions.length === 0 ? (
        <p className={styles.emptyNote} data-testid="editor-sound-revisions-empty">
          尚未保存音效修订。
        </p>
      ) : (
        <ul className={styles.rows}>
          {revisions.map((summary) => (
            <li
              key={summary.revision}
              className={styles.row}
              data-testid="editor-sound-revision-item"
              data-revision={summary.revision}
              data-profile={summary.profile}
              data-muted-shots={summary.mutedShots.join(',')}
              data-cue-count={summary.activeCueCount}
              data-external-count={summary.externalCount}
              data-editor-revision={summary.editorRevision}
              data-active={String(summary.revision === current)}
            >
              <span className={sound.soundRowMain}>
                <strong>修订 {summary.revision}</strong> · {summary.profileLabel}模式 · 生效{' '}
                {summary.activeCueCount}/{summary.actionCount} · 外部 {summary.externalCount}
              </span>
              <span className={styles.hint}>
                关闭镜头：{mutedShotsLabel(summary.mutedShots)} · 工程修订 {summary.editorRevision} ·{' '}
                {summary.description}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function EditorSoundPlan({ state, plan }: { state: EditorSoundState; plan: SoundSnapshot }) {
  const actions = effectiveActionsOf(plan, state.draft)
  const cues = previewCuesOf(plan, state.draft)
  return (
    <>
      <SoundActionList state={state} plan={plan} actions={actions} cues={cues} />
      <SoundCueList cues={cues} profile={state.draft.profile} />
      <SoundRevisionList state={state} />
    </>
  )
}

function SoundCredits({ action, plan }: { action: SoundSnapshot['actions'][number]; plan: SoundSnapshot }) {
  return (
    <details className={styles.hint}>
      <summary>{action.builtin ? '内置合成' : action.asset?.fileName} · 授权与采样</summary>
      {action.builtin ? '内置合成' : '外部素材'} · {action.source} · {action.license}
      {action.author ? ` · ${action.author}` : ''} · {action.softEligible ? '轻柔可用' : '仅自动'} · sample{' '}
      {Math.round((action.frame * plan.music.sampleRate) / plan.music.fps)}
    </details>
  )
}

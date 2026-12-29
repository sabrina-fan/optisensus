'use client'

import { usePlayhead } from './EditorSoundTrack.tsx'
import { formatSeconds, soundProfileDescription } from '../../../../../../lib/sound-model.ts'
import type { SoundProfile, SoundSnapshot } from '../../../../../../lib/sound-types.ts'
import type { EditorSoundState } from './use-editor-sound.ts'
import styles from './editor.module.css'
import sound from './editor-sound.module.css'
import picker from './sound-picker.module.css'
export function SoundModePanel({ state, plan }: { state: EditorSoundState; plan: SoundSnapshot }) {
  const disabled = state.busy !== null
  const spec = plan.music.spec
  const music = state.draft.externalSounds.find((x) => x.actionId === 'music')
  return (
    <div className={picker.mode}>
      <label className={styles.field}>
        全片音效
        <select
          data-testid="editor-sound-profile"
          value={state.draft.profile}
          disabled={disabled}
          onChange={(event) => state.setProfile(event.target.value as SoundProfile)}
        >
          <option value="natural">自动 · {soundProfileDescription('natural')}</option>
          <option value="soft">轻柔 · {soundProfileDescription('soft')}</option>
          <option value="off">关闭 · {soundProfileDescription('off')}</option>
        </select>
      </label>
      {music ? (
        <div className={picker.music} data-testid="editor-sound-music">
          <strong>替换配乐 · {music.fileName}</strong>
          <span>
            {music.author} · {music.license} · {formatSeconds(plan.music.durationSeconds)}
          </span>
          <small>随口播压低，按画面长度循环或截取。移除此登记可恢复固定配乐。</small>
        </div>
      ) : (
        <div
          className={picker.music}
          data-testid="editor-sound-music"
          data-music-id={spec.id}
          data-music-version={spec.version}
          data-bpm={spec.bpm}
          data-key={spec.key}
          data-samples={plan.music.samples}
          data-frames={plan.music.frames}
          data-fps={plan.music.fps}
          data-duration-seconds={plan.music.durationSeconds}
        >
          <details>
            <summary>
              配乐「{spec.title}」· {formatSeconds(plan.music.durationSeconds)}
            </summary>
            <span>
              v{spec.version} · {spec.bpm} BPM · {spec.key} {spec.scale} · {plan.music.frames} 帧 /{' '}
              {plan.music.fps}fps · {plan.music.samples} samples @ {plan.music.sampleRate}Hz/{spec.channels}ch
              · {plan.music.bars} 小节
            </span>
          </details>
        </div>
      )}
    </div>
  )
}

export function SoundShotList({
  state,
  plan,
  canWrite,
}: {
  state: EditorSoundState
  plan: SoundSnapshot
  canWrite: boolean
}) {
  const { frame } = usePlayhead()
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <span className={styles.fieldLabel}>镜头与单镜关闭</span>
        {canWrite && <RestoreSound state={state} />}
      </div>
      <ul className={[styles.rows, picker.shotsActive].join(' ')}>
        {plan.shots.map((shot) => {
          const muted = state.draft.mutedShots.includes(shot.index)
          return (
            <li
              key={shot.index}
              aria-current={frame >= shot.fromFrame && frame < shot.toFrame ? 'true' : undefined}
              className={styles.row}
              data-testid="editor-sound-shot"
              data-shot-index={shot.index}
              data-from-frame={shot.fromFrame}
              data-to-frame={shot.toFrame}
              data-muted={String(muted)}
            >
              <span className={sound.soundRowMain}>
                <strong>镜头 {shot.index + 1}</strong> · 帧 {shot.fromFrame}-{shot.toFrame} ·{' '}
                {formatSeconds(shot.startSeconds)}-{formatSeconds(shot.endSeconds)}
              </span>
              <label className={sound.soundToggle}>
                <input
                  type="checkbox"
                  data-testid="editor-sound-shot-toggle"
                  data-shot-index={shot.index}
                  checked={muted}
                  disabled={state.busy !== null}
                  onChange={() => state.toggleShot(shot.index)}
                />
                {muted ? '恢复本镜音效' : '关闭本镜音效'}
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function RestoreSound({ state }: { state: EditorSoundState }) {
  return (
    <button
      type="button"
      className="os-button os-button--ghost"
      disabled={state.busy !== null || state.loading}
      title="还原为工程内置音效，保留配乐"
      onClick={state.restore}
    >
      {state.canUndo ? '撤销还原' : '还原全部音效'}
    </button>
  )
}

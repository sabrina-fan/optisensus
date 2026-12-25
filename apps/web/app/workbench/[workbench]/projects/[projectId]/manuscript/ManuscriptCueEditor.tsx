'use client'

import type { ManuscriptWorkspaceState } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

function CueRow({
  cue,
  busy,
  onUpdate,
  onRestore,
}: {
  cue: ManuscriptWorkspaceState['draft']['cues'][number]
  busy: boolean
  onUpdate: (id: string, text: string) => void
  onRestore: (id: string) => void
}) {
  const corrected = cue.autoText !== cue.heardText
  const edited = cue.text !== cue.autoText
  return (
    <li
      className={styles.cueRow}
      data-testid="manuscript-cue-row"
      data-cue-id={cue.id}
      data-corrected={String(corrected)}
      data-edited={String(edited)}
    >
      <div className={styles.cueHead}>
        <strong>{cue.id}</strong>
        <span className={styles.hint}>
          第 {cue.fromFrame}–{cue.toFrame} 帧
        </span>
        {corrected ? <span className={styles.badgeOk}>自动校正</span> : null}
        {edited ? <span className={styles.badgeWarn}>人工修订</span> : null}
      </div>
      <div className={styles.cueCompare}>
        <span data-testid="manuscript-cue-heard">听到：{cue.heardText}</span>
        <span data-testid="manuscript-cue-auto">匹配：{cue.autoText}</span>
      </div>
      <label className={styles.compactField}>
        最终字幕
        <input
          type="text"
          value={cue.text}
          disabled={busy}
          data-testid="manuscript-cue-text"
          onChange={(event) => onUpdate(cue.id, event.target.value)}
        />
      </label>
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={busy || !edited}
        data-testid="manuscript-cue-restore"
        onClick={() => onRestore(cue.id)}
      >
        恢复自动匹配
      </button>
    </li>
  )
}

export function ManuscriptCueEditor({ state }: { state: ManuscriptWorkspaceState }) {
  const { cues } = state.draft
  return (
    <section className={styles.panel} data-testid="manuscript-cue-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>第二步 · 人工核对</p>
          <h2>逐条核对字幕与标点</h2>
          <p className={styles.note}>
            可对照听到的字幕与自动匹配结果修订最终字幕；人工修订会随修订快照保留。
          </p>
        </div>
        <span className={styles.badge}>{cues.length} 条字幕</span>
      </div>
      {cues.length === 0 ? (
        <p className={styles.emptyNote} data-testid="manuscript-cue-empty">
          完成自动匹配后在此核对与修订字幕。
        </p>
      ) : (
        <ul className={styles.rows} data-testid="manuscript-cue-list">
          {cues.map((cue) => (
            <CueRow
              key={cue.id}
              cue={cue}
              busy={state.busy}
              onUpdate={state.updateCue}
              onRestore={state.restoreCue}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

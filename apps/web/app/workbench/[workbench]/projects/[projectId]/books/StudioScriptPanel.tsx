'use client'

import { STUDIO_CATEGORIES, type StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { stageLabel } from './book-studio-format.ts'
import styles from './book-studio.module.css'
import copyStyles from './manuscript.module.css'
import statusStyles from './status.module.css'

function ScriptHeader({ draft }: { draft: StudioDraft }) {
  return (
    <div className={styles.cardHead}>
      <div className={copyStyles.scriptHeading}>
        <label className={copyStyles.manuscript}>
          <input
            aria-label="标题"
            data-testid="book-studio-title-input"
            value={draft.title}
            readOnly
            aria-readonly="true"
          />
        </label>
        <p className={styles.hint}>
          当前修订 v{draft.revision} · {stageLabel(draft.stage)} · 引用书页{' '}
          {draft.pageRefs.length > 0 ? draft.pageRefs.join('、') : '无'}
        </p>
      </div>
      <span className={copyStyles.badge}>{draft.locked ? '已锁定快照' : '待锁定'}</span>
    </div>
  )
}

function ScriptFields({
  script,
  onScriptChange,
  category,
  onCategoryChange,
  canWrite,
  busy,
}: {
  script: string
  onScriptChange: (value: string) => void
  category: string
  onCategoryChange: (value: string) => void
  canWrite: boolean
  busy: string | null
}) {
  return (
    <>
      <label className={copyStyles.manuscript}>
        <textarea
          id="studio-script"
          aria-label="口播文案"
          data-testid="book-studio-script-input"
          rows={6}
          value={script}
          disabled={!canWrite || busy !== null}
          onChange={(event) => onScriptChange(event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>分类</span>
        <select
          data-testid="book-studio-category-select"
          value={category}
          disabled={!canWrite || busy !== null}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          {STUDIO_CATEGORIES.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}

export function ScriptPanel({
  draft,
  script,
  onScriptChange,
  category,
  onCategoryChange,
  canWrite,
  busy,
  onSave,
}: {
  draft: StudioDraft
  script: string
  onScriptChange: (value: string) => void
  category: string
  onCategoryChange: (value: string) => void
  canWrite: boolean
  busy: string | null
  onSave: () => void
}) {
  return (
    <div className={styles.subPanel} data-testid="book-studio-script-panel">
      <ScriptHeader draft={draft} />
      <ScriptFields
        script={script}
        onScriptChange={onScriptChange}
        category={category}
        onCategoryChange={onCategoryChange}
        canWrite={canWrite}
        busy={busy}
      />
      {canWrite && (
        <>
          <p className={styles.hint}>改稿或更换配音后需重新对齐和确认排版，原音频与历史成片保留。</p>
          <div className={styles.actions}>
            <button
              type="button"
              className="os-button os-button--primary"
              data-testid="book-studio-save-draft"
              disabled={busy !== null || !canWrite}
              onClick={onSave}
            >
              {busy === 'save' ? '保存中…' : '保存文案'}
            </button>
          </div>
        </>
      )}
      {draft.alignmentNotice ? (
        <p className={statusStyles.warning} data-testid="book-studio-alignment-notice" role="status">
          {draft.alignmentNotice}
        </p>
      ) : null}
    </div>
  )
}

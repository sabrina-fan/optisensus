'use client'

import { STUDIO_CATEGORIES, type StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { stageLabel } from './book-studio-format.ts'
import styles from './book-studio.module.css'

function ScriptHeader({ draft }: { draft: StudioDraft }) {
  return (
    <div className={styles.cardHead}>
      <div>
        <h3>文案与受众分类</h3>
        <p className={styles.hint}>
          当前修订 v{draft.revision} · {stageLabel(draft.stage)} · 引用书页{' '}
          {draft.pageRefs.length > 0 ? draft.pageRefs.join('、') : '无'}
        </p>
      </div>
      <span className={styles.badge}>{draft.locked ? '已锁定快照' : '待锁定'}</span>
    </div>
  )
}

function ScriptFields({
  draft,
  script,
  onScriptChange,
  category,
  onCategoryChange,
  canWrite,
  busy,
}: {
  draft: StudioDraft
  script: string
  onScriptChange: (value: string) => void
  category: string
  onCategoryChange: (value: string) => void
  canWrite: boolean
  busy: string | null
}) {
  return (
    <>
      <label className={styles.field}>
        <span>标题</span>
        <input data-testid="book-studio-title-input" value={draft.title} readOnly aria-readonly="true" />
      </label>
      <label className={styles.field}>
        <span>口播文案</span>
        <textarea
          data-testid="book-studio-script-input"
          rows={7}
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
        draft={draft}
        script={script}
        onScriptChange={onScriptChange}
        category={category}
        onCategoryChange={onCategoryChange}
        canWrite={canWrite}
        busy={busy}
      />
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
      {draft.alignmentNotice ? (
        <p className={styles.warning} data-testid="book-studio-alignment-notice" role="status">
          {draft.alignmentNotice}
        </p>
      ) : null}
    </div>
  )
}

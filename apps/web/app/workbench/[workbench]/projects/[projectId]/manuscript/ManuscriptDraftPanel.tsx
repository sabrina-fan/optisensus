'use client'

import { ManuscriptCueEditor } from './ManuscriptCueEditor.tsx'
import { ManuscriptImportPanel } from './ManuscriptImportPanel.tsx'
import { ManuscriptInsertionEditor } from './ManuscriptInsertionEditor.tsx'
import { ManuscriptPlanPreview } from './ManuscriptPlanPreview.tsx'
import type { ManuscriptWorkspaceState } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

function saveLabel(state: ManuscriptWorkspaceState): string {
  const current = state.documents.manuscript?.currentRevision
  if (current === null || current === undefined) return '保存初版修订 0'
  return `另存为修订 ${current + 1}`
}

function saveHint(state: ManuscriptWorkspaceState): string {
  if (!state.draft.source) return '请先导入 DOCX、TXT、MD 或粘贴文案。'
  if (!state.draft.analyzed) return '点击“自动匹配与标点核对”后可保存初版或追加修订。'
  const current = state.documents.manuscript?.currentRevision
  if (current === null || current === undefined) {
    return '保存后生成初版修订 0；之后可继续修订并保留旧版。'
  }
  return `当前草稿基于最新修订 ${current}，保存将新增修订 ${current + 1}，旧修订仍完整保留。`
}

function SaveActions({ state }: { state: ManuscriptWorkspaceState }) {
  const { draft } = state
  return (
    <section className={styles.panel} data-testid="manuscript-save-panel">
      <div className={styles.actions}>
        <button
          type="button"
          className="os-button os-button--primary"
          disabled={state.busy || !draft.source || !draft.analyzed}
          data-testid="manuscript-save"
          onClick={() => {
            void state.save()
          }}
        >
          {state.busy ? '处理中…' : saveLabel(state)}
        </button>
        <span className={styles.hint} data-testid="manuscript-draft-counts">
          {draft.cues.length} 条字幕 · {draft.insertions.length} 张插图
        </span>
      </div>
      <p className={styles.note} data-testid="manuscript-save-hint">
        {saveHint(state)}
      </p>
    </section>
  )
}

export function ManuscriptDraftPanel({ state }: { state: ManuscriptWorkspaceState }) {
  return (
    <div className={styles.draftColumn} data-testid="manuscript-draft-panel">
      <ManuscriptImportPanel state={state} />
      {state.draft.analyzed && <ManuscriptCueEditor state={state} />}
      <ManuscriptInsertionEditor state={state} />
      {state.timeline && <ManuscriptPlanPreview state={state} />}
      {state.draft.source && <SaveActions state={state} />}
    </div>
  )
}

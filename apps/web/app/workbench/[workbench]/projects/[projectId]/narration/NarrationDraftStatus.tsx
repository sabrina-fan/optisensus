'use client'

import type { NarrationDraftController } from './use-narration-draft.ts'
import styles from './narration.module.css'

function DraftMessage({ state }: { state: NarrationDraftController['status'] }): string {
  if (state === 'pending') return '草稿备份中…'
  if (state === 'backed_up') return '已备份 · 未写入正式任务'
  if (state === 'restored') return '已恢复草稿 · 未写入正式任务'
  if (state === 'saved') return '已保存到任务'
  if (state === 'conflict') return '检测到草稿与当前任务版本不一致，尚未覆盖当前表单或正式任务。'
  return '自动暂存草稿'
}

export function NarrationDraftStatus({ draft }: { draft: NarrationDraftController }) {
  const message = DraftMessage({ state: draft.status })
  return (
    <div
      className={draft.conflict ? styles.draftConflict : styles.draftBar}
      data-testid="narration-draft-status"
      data-state={draft.status}
      title={message}
    >
      <span>{message}</span>
      {draft.conflict ? (
        <div className={styles.actions}>
          <button
            className={styles.ghostButton}
            type="button"
            data-testid="narration-draft-restore"
            onClick={draft.restoreConflict}
          >
            查看并恢复编辑草稿
          </button>
          <button
            className={styles.dangerLink}
            type="button"
            data-testid="narration-draft-discard"
            onClick={draft.discardConflict}
          >
            放弃草稿
          </button>
        </div>
      ) : null}
    </div>
  )
}

'use client'

import type { NarrationDraftController } from './use-narration-draft.ts'
import styles from './narration.module.css'

function DraftMessage({ state }: { state: NarrationDraftController['status'] }): string {
  if (state === 'pending') return '未保存草稿已本地暂存，正在备份…'
  if (state === 'backed_up') return '未保存草稿已备份（未写入正式任务）'
  if (state === 'restored') return '已恢复未保存草稿（未写入正式任务）'
  if (state === 'saved') return '未保存草稿已清除（正式任务已更新）'
  if (state === 'conflict') return '检测到草稿与当前任务版本不一致，尚未覆盖当前表单或正式任务。'
  return '编辑内容会自动暂存为草稿，显式保存后才更新正式任务。'
}

export function NarrationDraftStatus({ draft }: { draft: NarrationDraftController }) {
  return (
    <div
      className={draft.conflict ? styles.draftConflict : styles.draftBar}
      data-testid="narration-draft-status"
      data-state={draft.status}
    >
      <span>{DraftMessage({ state: draft.status })}</span>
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

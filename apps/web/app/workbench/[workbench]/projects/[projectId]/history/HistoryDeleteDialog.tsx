'use client'

import { useLayoutEffect, useRef } from 'react'
import { historyDeleteConfirmText, historyExpiryLabel } from '../../../../../../lib/project-history-model.ts'
import type { ProjectHistoryEntry } from '../../../../../../lib/project-history-types.ts'
import styles from './history.module.css'

export function HistoryDeleteDialog({
  target,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  target: ProjectHistoryEntry
  error: string | null
  busy: string | null
  onCancel: () => void
  onConfirm: () => void
}) {
  const confirming = busy === `delete:${target.historyId}`
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        if (!confirming) onCancel()
      }}
      className={styles.dialog}
      aria-describedby="history-delete-description"
      aria-modal="true"
      aria-labelledby="history-delete-title"
      data-testid="history-delete-dialog"
      data-history-id={target.historyId}
    >
      <p className={styles.eyebrow}>删除确认 · 移入回收区</p>
      <h2 id="history-delete-title">确认删除历史成片？</h2>
      <p id="history-delete-description" className={styles.warning} data-testid="history-delete-confirm-text">
        {historyDeleteConfirmText(target)}
      </p>
      <p className={styles.note}>
        确认后该版本移入「已删除回收区」，旧预览与下载链接会立即失效；
        {target.expiresAt
          ? `当前保留至 ${historyExpiryLabel(target.expiresAt)}。`
          : '保留 60 天，到期前可恢复。'}
      </p>
      {error && (
        <p role="alert" className={styles.warning}>
          {error}
        </p>
      )}
      <DeleteActions onCancel={onCancel} onConfirm={onConfirm} confirming={confirming} />
    </dialog>
  )
}

function DeleteActions({
  onCancel,
  onConfirm,
  confirming,
}: {
  onCancel: () => void
  onConfirm: () => void
  confirming: boolean
}) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="history-delete-cancel"
        disabled={confirming}
        onClick={onCancel}
      >
        取消
      </button>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="history-delete-confirm"
        disabled={confirming}
        onClick={onConfirm}
      >
        {confirming ? '正在移入回收区…' : '确认删除并移入回收区'}
      </button>
    </div>
  )
}

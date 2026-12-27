'use client'

import { useRef } from 'react'
import { ActionButton, ThemeToggle } from '@optisensus/ui'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import styles from './CanvasArchive.module.css'

export function CanvasManagement({ state }: { state: CanvasWorkspaceController }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { collection, busy, canWrite, manage } = state
  const { canvas, detailLoading, listLoading, actionState } = collection
  const locked = !canWrite || busy !== null || detailLoading || listLoading
  return (
    <>
      <ActionButton label="新建空白画布" disabled={locked} onClick={() => manage({ kind: 'create' })} />
      {canvas && (
        <>
          <ActionButton
            variant="secondary"
            label="复制画布"
            disabled={locked}
            onClick={() => manage({ kind: 'copy', project: canvas })}
          />
          <ActionButton
            variant="ghost"
            label="删除画布"
            disabled={locked}
            onClick={() => dialog.current?.showModal()}
          />
          <dialog ref={dialog} aria-label="删除画布" className={styles.confirm}>
            <h2>删除「{canvas.name}」？</h2>
            <p>此画布将从当前工作空间的列表移除。</p>
            <ActionButton label="取消" variant="secondary" onClick={() => dialog.current?.close()} />
            <ActionButton
              label="确认删除"
              disabled={locked}
              onClick={() => {
                dialog.current?.close()
                manage({ kind: 'delete', project: canvas })
              }}
            />
          </dialog>
        </>
      )}
      {!canvas && actionState.state === 'error' && <p role="alert">{actionState.message}</p>}
      <ThemeToggle />
    </>
  )
}

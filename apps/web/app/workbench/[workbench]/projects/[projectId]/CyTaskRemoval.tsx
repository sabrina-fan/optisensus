'use client'

import { useId, useRef, useState } from 'react'
import styles from './cy-task-removal.module.css'

type Props = { label: string; disabled: boolean; onRemove: () => Promise<void> }

function useRemoval({ disabled, onRemove }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const id = useId()

  async function confirm() {
    if (pending.current || disabled) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await onRemove()
      dialog.current?.close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法确认移除结果，请刷新列表。')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { dialog, pending, busy, error, setError, id, confirm }
}

export function CyTaskRemoval(props: Props) {
  const { label, disabled } = props
  const { dialog, pending, busy, error, setError, id, confirm } = useRemoval(props)
  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          setError('')
          dialog.current?.showModal()
        }}
      >
        移除任务
      </button>
      <dialog
        className={styles.dialog}
        ref={dialog}
        aria-labelledby={id}
        aria-describedby={id + '-reason'}
        onCancel={(e) => {
          if (pending.current) e.preventDefault()
        }}
      >
        <h2 id={id}>移除任务</h2>
        <p id={id + '-reason'}>
          将从任务列表移除「{label}」。此操作不可撤销，原素材、已导出的成片和工程都会保留。
        </p>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <footer>
          <button
            type="button"
            className="os-button os-button--ghost"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            取消
          </button>
          <button
            type="button"
            className={styles.confirm}
            disabled={busy || disabled}
            onClick={() => void confirm()}
          >
            {busy ? '正在移除…' : '确认移除'}
          </button>
        </footer>
      </dialog>
    </>
  )
}

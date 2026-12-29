'use client'

import { useState, type ChangeEvent, type FormEvent } from 'react'
import type { ClipboardStatus } from './use-clipboard-import.ts'
import shellStyles from './CanvasLab.module.css'
import styles from './CanvasClipboard.module.css'

export type ClipboardPanelProps = {
  status: ClipboardStatus
  isReading: boolean
  onReadClipboard: () => void
  onImportFile: (file: File) => void
  onManualSubmit: (text: string) => boolean
}

function statusClassName(state: ClipboardStatus['state']): string {
  switch (state) {
    case 'ok':
      return styles.statusOk ?? ''
    case 'warning':
      return styles.statusWarning ?? ''
    case 'error':
      return styles.statusError ?? ''
    case 'idle':
      return styles.statusIdle ?? ''
  }
}

function ClipboardHeader({
  status,
  isReading,
  onReadClipboard,
}: {
  status: ClipboardStatus
  isReading: boolean
  onReadClipboard: () => void
}) {
  return (
    <div className={styles.clipboardHeader}>
      <h2 className={shellStyles.panelTitle}>剪贴板导入与回退</h2>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="paste-clipboard"
        aria-busy={isReading}
        aria-disabled={isReading || undefined}
        onClick={onReadClipboard}
      >
        读取剪贴板
      </button>
      <span
        className={`${styles.clipboardStatus ?? ''} ${statusClassName(status.state)}`}
        data-testid="canvas-clipboard-status"
        data-state={status.state}
        role="status"
        aria-live="polite"
      >
        {status.message}
      </span>
    </div>
  )
}

function FilePicker({ onImportFile }: { onImportFile: (file: File) => void }) {
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (file !== undefined) {
      onImportFile(file)
    }
    input.value = ''
  }
  return (
    <label className={styles.fileLabel}>
      选择图片或视频文件
      <input
        className={styles.fileInput}
        data-testid="clipboard-file-input"
        type="file"
        accept="image/*,video/*"
        onChange={handleFileChange}
      />
    </label>
  )
}

function ManualTextForm({ onManualSubmit }: { onManualSubmit: (text: string) => boolean }) {
  const [manualText, setManualText] = useState('')
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (onManualSubmit(manualText)) {
      setManualText('')
    }
  }
  return (
    <form className={styles.manualForm} onSubmit={handleSubmit}>
      <textarea
        className={styles.manualInput}
        data-testid="manual-text-input"
        rows={2}
        placeholder="剪贴板读取被拒绝时，可在此手动输入文本（保留换行）"
        value={manualText}
        onChange={(event) => setManualText(event.currentTarget.value)}
      />
      <button type="submit" className={styles.secondaryButton} data-testid="manual-text-add">
        添加文本
      </button>
    </form>
  )
}

export function ClipboardPanel(props: ClipboardPanelProps) {
  return (
    <section className={styles.clipboardPanel} aria-label="剪贴板导入与回退">
      <ClipboardHeader
        status={props.status}
        isReading={props.isReading}
        onReadClipboard={props.onReadClipboard}
      />
      <div className={styles.clipboardRow}>
        <FilePicker onImportFile={props.onImportFile} />
        <ManualTextForm onManualSubmit={props.onManualSubmit} />
      </div>
    </section>
  )
}

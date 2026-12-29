'use client'

import { ActionButton } from '@optisensus/ui'
import type { ChangeEvent } from 'react'
import type { ScriptPairingUploadsState, UploadKind } from './use-script-pairing-uploads.ts'
import layout from '../library/copy-layout.module.css'
import styles from './script-pairing.module.css'

function fileHandler(
  kind: UploadKind,
  uploadFiles: ScriptPairingUploadsState['uploadFiles'],
): (event: ChangeEvent<HTMLInputElement>) => void {
  return (event) => {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (files.length > 0) void uploadFiles(kind, files)
  }
}

function UploadFailures({ uploads, busy }: { uploads: ScriptPairingUploadsState; busy: boolean }) {
  if (uploads.failures.length === 0) return null
  return (
    <div className={styles.failureList} data-testid="pairing-upload-failures">
      <ul className={styles.failureList}>
        {uploads.failures.map((item) => (
          <li
            key={item.id}
            className={styles.failureItem}
            data-testid="pairing-upload-failure"
            data-kind={item.kind}
            data-file-name={item.fileName}
          >
            {item.fileName}：{item.message}
          </li>
        ))}
      </ul>
      <div className={styles.row}>
        <ActionButton
          label="重试失败项"
          testId="pairing-retry-failed"
          variant="secondary"
          busy={busy}
          disabled={busy}
          onClick={() => void uploads.retryFailures()}
        />
        <ActionButton
          label="清除失败项"
          testId="pairing-dismiss-failed"
          variant="ghost"
          disabled={busy}
          onClick={uploads.clearFailures}
        />
      </div>
    </div>
  )
}

export function PairingUploadPanel({
  uploads,
  canWrite,
  busy,
}: {
  uploads: ScriptPairingUploadsState
  canWrite: boolean
  busy: boolean
}) {
  const disabled = !canWrite || busy
  return (
    <section className={styles.panel} data-testid="pairing-upload-panel">
      <div className={styles.uploadGrid}>
        <label className={`${styles.uploadBox} ${layout.filePicker}`}>
          <span className={styles.fileName}>导入原片</span>
          <input
            data-testid="pairing-video-input"
            type="file"
            multiple
            accept=".mp4,.mov,.mkv,.m4v,.webm,video/*"
            disabled={disabled}
            onChange={fileHandler('video', uploads.uploadFiles)}
          />
        </label>
        <label className={`${styles.uploadBox} ${layout.filePicker}`}>
          <span className={styles.fileName}>导入文案</span>
          <input
            data-testid="pairing-script-input"
            type="file"
            multiple
            accept=".txt,.md,text/plain,text/markdown"
            disabled={disabled}
            onChange={fileHandler('script', uploads.uploadFiles)}
          />
        </label>
      </div>
      <span className={styles.hint}>MP4 / MOV / MKV / M4V / WebM · 同名 TXT 或 MD 自动配对</span>
      {uploads.progress ? (
        <p className={styles.note} data-testid="pairing-upload-progress" role="status">
          {uploads.progress}
        </p>
      ) : null}
      <UploadFailures uploads={uploads} busy={busy} />
    </section>
  )
}

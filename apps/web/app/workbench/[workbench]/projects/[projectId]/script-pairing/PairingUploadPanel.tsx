'use client'

import { ActionButton } from '@optisensus/ui'
import type { ChangeEvent } from 'react'
import type { ScriptPairingUploadsState, UploadKind } from './use-script-pairing-uploads.ts'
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
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>批量导入</p>
          <h2>多选原片与文案</h2>
          <p className={styles.note}>
            原片与文案分别多选上传：原片按同名（忽略扩展名）匹配 TXT 或
            MD；同名多份保留候选，等待用户选择，不静默覆盖。
          </p>
        </div>
      </div>
      <div className={styles.uploadGrid}>
        <label className={styles.uploadBox}>
          <span className={styles.fileName}>多选原片（MP4 / MOV / MKV / M4V / WEBM）</span>
          <input
            data-testid="pairing-video-input"
            type="file"
            multiple
            accept=".mp4,.mov,.mkv,.m4v,.webm,video/*"
            disabled={disabled}
            onChange={fileHandler('video', uploads.uploadFiles)}
          />
          <small className={styles.hint}>使用合成视频样例，上传后自动登记原片并匹配文案。</small>
        </label>
        <label className={styles.uploadBox}>
          <span className={styles.fileName}>多选文案（TXT / MD）</span>
          <input
            data-testid="pairing-script-input"
            type="file"
            multiple
            accept=".txt,.md,text/plain,text/markdown"
            disabled={disabled}
            onChange={fileHandler('script', uploads.uploadFiles)}
          />
          <small className={styles.hint}>同名 TXT 与 MD 并存时进入待选择，不覆盖已有文件。</small>
        </label>
      </div>
      {uploads.progress ? (
        <p className={styles.note} data-testid="pairing-upload-progress" role="status">
          {uploads.progress}
        </p>
      ) : null}
      <UploadFailures uploads={uploads} busy={busy} />
    </section>
  )
}

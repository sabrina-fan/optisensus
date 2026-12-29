'use client'

import { jobAttachmentOf, type StudioAttachment } from '../../../../../../lib/frame-studio-attachments.ts'
import styles from './frame-studio.module.css'
import type { AttachmentFailure } from '../../../../../../lib/frame-studio-attachments.ts'

export type SubmitPanelProps = {
  attachments: readonly StudioAttachment[]
  submitBusy: boolean
  submitDisabledReason: string
  attachmentValidation: AttachmentFailure | undefined
  onSubmit: () => void
}

export function SubmitPanel({
  attachments,
  submitBusy,
  submitDisabledReason,
  attachmentValidation,
  onSubmit,
}: SubmitPanelProps) {
  return (
    <section className={styles.panel} data-testid="studio-submit-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>提交取帧</h2>
          <p className={styles.note}>提交前请核对视频版本、帧位置和附图顺序。</p>
        </div>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="studio-submit"
          disabled={submitDisabledReason.length > 0}
          onClick={onSubmit}
        >
          {submitBusy ? '提交中…' : '提交任务'}
        </button>
      </div>
      {submitDisabledReason ? (
        <p className={styles.warning} data-testid="studio-submit-blocked">
          {submitDisabledReason}
        </p>
      ) : (
        <p className={styles.okText} data-testid="studio-submit-ready">
          画面和附图已核对，可以提交。
        </p>
      )}
      {attachmentValidation ? (
        <p
          className={styles.errorText}
          data-testid="studio-attachment-validation"
          data-code={attachmentValidation.code}
        >
          {attachmentValidation.message}
        </p>
      ) : null}
      <ul className={styles.evidenceList} data-testid="studio-submit-evidence">
        {attachments.map((entry) => (
          <li key={entry.id}>
            <code>{entry.marker}</code> · {entry.label} · {jobAttachmentOf(entry).byteSize as number} 字节
          </li>
        ))}
      </ul>
    </section>
  )
}

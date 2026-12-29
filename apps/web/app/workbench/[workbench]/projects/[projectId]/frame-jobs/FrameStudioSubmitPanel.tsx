'use client'

import { jobAttachmentOf, type StudioAttachment } from '../../../../../../lib/frame-studio-attachments.ts'
import styles from './frame-studio.module.css'
import type { AttachmentFailure } from '../../../../../../lib/frame-studio-attachments.ts'

export type SubmitPanelProps = {
  attachments: readonly StudioAttachment[]
  previewUrls: Readonly<Record<string, string>>
  hasJob: boolean
  submitBusy: boolean
  submitDisabledReason: string
  attachmentValidation: AttachmentFailure | undefined
  onSubmit: () => void
}

export function SubmitPanel({
  attachments,
  previewUrls,
  hasJob,
  submitBusy,
  submitDisabledReason,
  attachmentValidation,
  onSubmit,
}: SubmitPanelProps) {
  return (
    <section className={styles.submitBar} data-testid="studio-submit-panel">
      <div className={styles.panelHead}>
        <AttachmentStrip attachments={attachments} previewUrls={previewUrls} />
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
          请核对视频版本、帧位置和附图顺序。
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
      <div className={styles.buttonRow}>
        <AttachmentEvidence attachments={attachments} />
        {hasJob && (
          <a className={styles.linkButton} href="#frame-current-job">
            查看当前任务
          </a>
        )}
      </div>
    </section>
  )
}

function AttachmentEvidence({ attachments }: Pick<SubmitPanelProps, 'attachments'>) {
  if (!attachments.length) return null
  return (
    <details>
      <summary>核对附图标记</summary>
      <ul className={styles.evidenceList} data-testid="studio-submit-evidence">
        {attachments.map((entry) => (
          <li key={entry.id}>
            <code>{entry.marker}</code> · {entry.label} · {jobAttachmentOf(entry).byteSize as number} 字节
          </li>
        ))}
      </ul>
    </details>
  )
}

function AttachmentStrip({
  attachments,
  previewUrls,
}: Pick<SubmitPanelProps, 'attachments' | 'previewUrls'>) {
  return (
    <div className={styles.submitStrip}>
      <strong>附图 {attachments.length} 张</strong>
      {attachments.map((entry) =>
        previewUrls[entry.id] ? (
          <img
            key={entry.id}
            src={previewUrls[entry.id]}
            alt={`第 ${entry.sequence} 张 · ${entry.label}`}
            title={entry.label}
          />
        ) : null,
      )}
    </div>
  )
}

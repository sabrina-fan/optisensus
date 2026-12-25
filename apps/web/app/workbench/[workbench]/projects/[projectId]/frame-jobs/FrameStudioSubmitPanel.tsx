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
          <p className={styles.eyebrow}>提交本轮</p>
          <h2>附上当前帧并提交 Studio 取帧任务</h2>
          <p className={styles.note}>
            提交时携带所看版本、工程修订、精确请求点、映射帧、附图序号与标记；提交前移除同步删标记并释放名额。
          </p>
        </div>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="studio-submit"
          disabled={submitDisabledReason.length > 0}
          onClick={onSubmit}
        >
          {submitBusy ? '提交中…' : '提交 Studio 取帧任务'}
        </button>
      </div>
      {submitDisabledReason ? (
        <p className={styles.warning} data-testid="studio-submit-blocked">
          {submitDisabledReason}
        </p>
      ) : (
        <p className={styles.okText} data-testid="studio-submit-ready">
          条件齐备：源版本可定位、浏览器显示帧已证明、当前帧截图与附图校验通过。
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

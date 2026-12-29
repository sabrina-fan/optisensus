'use client'
import { useRef } from 'react'
import type { Report } from '../../../lib/bundle-admin.ts'
import { batchHeading, bindingText } from './bundle-format.ts'
import styles from './BundleWorkspace.module.css'

export function BundleConfirm({
  report,
  publishing,
  submit,
}: {
  report: Report
  publishing: boolean
  submit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const action = publishing ? '发布' : '撤回'
  const style = publishing ? 'os-button os-button--primary' : 'os-button ' + styles.dangerButton
  return (
    <div className={styles.actions}>
      <button className={style} onClick={() => dialog.current?.showModal()}>
        {action}
      </button>
      <dialog ref={dialog} aria-labelledby="confirm-title" className={styles.dialog}>
        <h2 id="confirm-title">确认{action}此批次？</h2>
        <p>{batchHeading(report)}</p>
        <code className={styles.code}>{report.release}</code>
        <p>{bindingText(report)}</p>
        <p>
          共享原件只读。
          {publishing
            ? '发布或更新会改变工作台内可见的资料版本，旧版本仍保留。'
            : '撤回会使本批次不再可见，停止新取用。'}
          已有副本和合法引用保留。
        </p>
        <div className={styles.actions}>
          <button className="os-button os-button--secondary" onClick={() => dialog.current?.close()}>
            取消
          </button>
          <button
            className={style}
            onClick={() => {
              if (dialog.current?.open) {
                dialog.current.close()
                submit()
              }
            }}
          >
            确认{action}
          </button>
        </div>
      </dialog>
    </div>
  )
}

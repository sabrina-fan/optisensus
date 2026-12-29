'use client'
import { useEffect, useRef, useState } from 'react'
import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { releasePattern, type Report } from '../../../lib/bundle-admin.ts'
import { AdminNoticeBanner } from '../../workbench/admin/AdminShared.tsx'
import styles from './Bundles.module.css'
import { binding, Counts, BundleReport, heading, stateName } from './BundleReport.tsx'
import { useBundles } from './use-bundles.ts'

function Confirm({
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
        <p>{heading(report)}</p>
        <code className={styles.code}>{report.release}</code>
        <p>{binding(report)}</p>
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
type Controls = ReturnType<typeof useBundles>
function Input({ controls, inspect }: { controls: Controls; inspect: () => void }) {
  const { input, busy, change } = controls
  const valid = releasePattern.test(input)
  return (
    <>
      <form
        className={styles.inlineForm}
        onSubmit={(e) => {
          e.preventDefault()
          inspect()
        }}
      >
        <label className={styles.field}>
          批次摘要
          <input
            className="os-input"
            autoComplete="off"
            spellCheck={false}
            value={input}
            onChange={(e) => change(e.target.value)}
            placeholder="64 位小写 SHA-256"
            disabled={!!busy && busy !== 'preview'}
          />
        </label>
        <button type="submit" disabled={!!busy || !valid} className="os-button os-button--primary">
          预检
        </button>
      </form>
      {input && !valid && <p role="alert">请输入 64 位小写十六进制摘要。</p>}
    </>
  )
}
function Records({ controls }: { controls: Controls }) {
  const { batches, busy, view, refresh, selection } = controls
  return (
    <section className={styles.records}>
      <div className={styles.head}>
        <h2 className={selection ? styles.inspected : undefined}>发布记录</h2>
        <button className="os-button os-button--secondary" disabled={!!busy} onClick={() => void refresh()}>
          刷新记录
        </button>
      </div>
      {batches?.length === 0 && <p className={styles.meta}>暂无发布记录</p>}
      {batches?.map((batch) => (
        <section key={batch.release} className={styles.record}>
          <div className={styles.head}>
            <h3>
              {heading(batch)} · <span data-state={batch.status}>{stateName(batch.status)}</span>
            </h3>
            <button
              className="os-button os-button--ghost"
              disabled={!!busy}
              aria-current={selection?.mode === 'withdraw' && selection.report.release === batch.release}
              onClick={() => void view(batch)}
            >
              查看详情
            </button>
          </div>
          <code className={styles.code}>{batch.release}</code>
          <Counts batch={batch} />
        </section>
      ))}
    </section>
  )
}
function Result({ controls }: { controls: Controls }) {
  const { selection, allowed, confirm } = controls
  if (!selection) return null
  const publishing = selection.mode === 'publish'
  return (
    <BundleReport report={selection.report} history={!publishing}>
      {allowed ? (
        <Confirm report={selection.report} publishing={publishing} submit={() => void confirm()} />
      ) : (
        publishing && <p role="alert">存在失败条目，无法发布。请修复后重新预检。</p>
      )}
    </BundleReport>
  )
}
export function BundlePanel() {
  const controls = useBundles()
  const { batches, selection, busy, notice } = controls
  const [open, setOpen] = useState(true)
  const message = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (notice) message.current?.focus()
  }, [notice])
  const toolbar = (
    <div>
      <div tabIndex={-1} ref={message}>
        <AdminNoticeBanner notice={notice} testId="bundle-notice" />
      </div>
      {busy && (
        <p role="status" className={styles.meta}>
          {busy === 'write' ? '正在提交，请勿重复操作…' : '正在核对批次…'}
        </p>
      )}
      {batches && (
        <Input
          controls={controls}
          inspect={() => {
            setOpen(true)
            void controls.inspect()
          }}
        />
      )}
    </div>
  )
  const records = <Records controls={controls} />
  const layout = selection
    ? {
        label: '批次审核结果',
        inspector: { label: '发布记录', open, onOpenChange: setOpen, children: records },
      }
    : { label: '发布记录' }
  return (
    <WorkspaceLayout variant="management" toolbar={toolbar} {...layout}>
      {selection ? <Result controls={controls} /> : records}
    </WorkspaceLayout>
  )
}

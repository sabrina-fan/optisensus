'use client'
import { useRef } from 'react'
import { releasePattern, type Report } from '../../../lib/bundle-admin.ts'
import { AdminNoticeBanner } from '../../workbench/admin/AdminShared.tsx'
import styles from '../../workbench/settings/models/ModelSettingsPanel.module.css'
import { binding, BundleReport, heading, stateName } from './BundleReport.tsx'
import { useBundles } from './use-bundles.ts'

const dialogStyle = {
  maxWidth: 'min(540px,90vw)',
  background: 'var(--os-color-surface)',
  color: 'inherit',
  border: '1px solid var(--os-color-border)',
  borderRadius: 'var(--os-radius-md)',
}
const panelStyle = { gridTemplateColumns: 'minmax(0,1fr)' }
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
  const style = publishing ? styles.primaryButton : styles.dangerButton
  return (
    <div className={styles.actions}>
      <button className={style} onClick={() => dialog.current?.showModal()}>
        {action}
      </button>
      <dialog ref={dialog} aria-labelledby="confirm-title" style={dialogStyle}>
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
          <button className={styles.button} onClick={() => dialog.current?.close()}>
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
function Input({ controls }: { controls: Controls }) {
  const { input, busy, inspect, change } = controls
  const valid = releasePattern.test(input)
  return (
    <>
      <form
        className={styles.inlineForm}
        onSubmit={(e) => {
          e.preventDefault()
          void inspect()
        }}
      >
        <label className={styles.field + ' ' + styles.grow}>
          批次摘要
          <input
            className={styles.input}
            autoComplete="off"
            spellCheck={false}
            value={input}
            onChange={(e) => change(e.target.value)}
            placeholder="64 位小写 SHA-256"
            disabled={!!busy && busy !== 'preview'}
          />
        </label>
        <button type="submit" disabled={!!busy || !valid} className={styles.primaryButton}>
          预检
        </button>
      </form>
      {input && !valid && <p className={styles.hint}>请输入 64 位小写十六进制摘要。</p>}
    </>
  )
}
function Records({ controls }: { controls: Controls }) {
  const { batches, busy, view, refresh } = controls
  return (
    <>
      <div className={styles.panelHeader}>
        <h2>发布记录</h2>
        <button className={styles.button} disabled={!!busy} onClick={() => void refresh()}>
          刷新记录
        </button>
      </div>
      {batches?.length === 0 && <p className={styles.metaText}>暂无发布记录</p>}
      {batches?.map((batch) => (
        <section key={batch.release} className={styles.card}>
          <div className={styles.cardHead}>
            <h4>
              {heading(batch)} · {stateName(batch.status)}
            </h4>
            <button className={styles.smallButton} disabled={!!busy} onClick={() => void view(batch)}>
              查看详情
            </button>
          </div>
          <code className={styles.code}>{batch.release}</code>
          <p className={styles.metaText}>
            发现 {batch.counts.discovered} · 共享 {batch.counts.shared} · 个人 {batch.counts.personal} ·
            待核实 {batch.counts.held} · 排除 {batch.counts.excluded} · 失败 {batch.counts.failed}
          </p>
        </section>
      ))}
    </>
  )
}
export function BundlePanel() {
  const controls = useBundles()
  const { batches, selection, busy, notice, allowed, confirm } = controls
  return (
    <div className={styles.panel} style={panelStyle}>
      <AdminNoticeBanner notice={notice} testId="bundle-notice" />
      {busy && (
        <p role="status" className={styles.metaText}>
          {busy === 'write' ? '正在提交，请勿重复操作…' : '正在核对批次…'}
        </p>
      )}
      {batches && (
        <>
          <Input controls={controls} />
          {selection && (
            <>
              <BundleReport report={selection.report} history={selection.mode === 'withdraw'} />
              {allowed ? (
                <Confirm
                  report={selection.report}
                  publishing={selection.mode === 'publish'}
                  submit={() => void confirm()}
                />
              ) : (
                selection.mode === 'publish' && (
                  <p role="alert" className={styles.noticeError}>
                    存在失败条目，无法发布。请修复后重新预检。
                  </p>
                )
              )}
            </>
          )}
        </>
      )}
      <Records controls={controls} />
    </div>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Report } from '../../../lib/bundle-admin.ts'
import { batchHeading, bindingText, reasonText, stateName } from './bundle-format.ts'
import { BundleCounts } from './BundleCounts.tsx'
import styles from './BundleWorkspace.module.css'
import reportStyles from './BundleReport.module.css'

export function BundleReport({
  report,
  history,
  children,
}: {
  report: Report
  history: boolean
  children: ReactNode
}) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus()
  }, [report])
  return (
    <section>
      <div className={styles.head + ' ' + styles.reportHead}>
        <h2 ref={title} tabIndex={-1}>
          {batchHeading(report)}
        </h2>
        <span className={styles.state}>{history ? stateName(report.status) : '预检结果'}</span>
        {children}
      </div>
      <p className={styles.meta}>{bindingText(report)}</p>
      <code className={styles.code}>{report.release}</code>
      <BundleCounts batch={report} className={styles.reportCounts} />
      <ReviewRows key={report.release} report={report} />
    </section>
  )
}

function ReviewRows({ report }: { report: Report }) {
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const rows = report.rows.filter((r) => !filter || r.status === filter)
  const size = 30
  return (
    <>
      <div className={styles.reportActions}>
        <label className={styles.field}>
          审核去向
          <select
            className="os-input"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setPage(0)
            }}
          >
            <option value="">全部条目</option>
            {Array.from(new Set(report.rows.map((r) => r.status))).map((status) => (
              <option key={status} value={status}>
                {stateName(status)}
              </option>
            ))}
          </select>
        </label>
        <span className={styles.meta}>共 {rows.length} 项</span>
        {rows.length > size && (
          <>
            <button
              className="os-button os-button--secondary"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </button>
            <span>
              {page + 1} / {Math.ceil(rows.length / size)}
            </span>
            <button
              className="os-button os-button--secondary"
              disabled={(page + 1) * size >= rows.length}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </button>
          </>
        )}
      </div>
      <Rows rows={rows.slice(page * size, (page + 1) * size)} />
    </>
  )
}

function Rows({ rows }: { rows: Report['rows'] }) {
  return (
    <table className={reportStyles.table} aria-label="逐项审核结果">
      <thead>
        <tr>
          <th>资源标识</th>
          <th>状态</th>
          <th>原因</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.key + '-' + i}>
            <td>{r.key}</td>
            <td>{stateName(r.status)}</td>
            <td>{reasonText(r.reason)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

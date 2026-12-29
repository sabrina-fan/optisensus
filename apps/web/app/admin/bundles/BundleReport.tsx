import { useEffect, useRef, useState, type ReactNode } from 'react'
import { labels, sources, type Report, type Batch } from '../../../lib/bundle-admin.ts'
import styles from './Bundles.module.css'
export function heading(batch: Batch) {
  return sources[batch.source] + ' · 版本 ' + batch.version
}
export function binding(report: Report) {
  if (report.targetUserId === undefined) return '个人绑定信息未提供'
  return report.targetUserId ? '个人绑定账号：' + report.targetUserId : '未绑定账号，个人资料暂缓。'
}
const statusLabels = new Map([
  ['active', '已发布'],
  ['withdrawn', '已撤回'],
  ['superseded', '历史版本'],
  ['failed', '失败'],
  ['shared', '工作台共享'],
  ['personal', '个人专用'],
  ['excluded', '排除'],
  ['hold', '待核实'],
  ['held', '待核实'],
])
export function stateName(status: string) {
  return statusLabels.get(status) ?? (/^[-.\w]{1,48}$/u.test(status) ? status : '状态待核实')
}
function reasonText(reason: string) {
  switch (reason) {
    case 'approved':
      return '审核通过'
    case 'rights':
      return '使用许可待核实'
    case 'mixed':
      return '含个人资料，暂缓共享'
    case 'sensitive':
      return '含敏感内容'
    case 'media_unavailable':
      return '媒体缺失或校验未通过'
    case 'unbound':
      return '未绑定账号'
    case 'cache':
      return '缓存文件'
    case 'missing_media':
      return '缺少媒体'
    default:
      return reason || '—'
  }
}
export function Counts({ batch }: { batch: Batch }) {
  return (
    <div className={styles.counts}>
      {Object.entries(labels).map(([key, label]) => (
        <span key={key} className={key === 'failed' && batch.counts.failed ? styles.failed : undefined}>
          {label} {batch.counts[key as keyof typeof labels]}
        </span>
      ))}
    </div>
  )
}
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
      <div className={styles.head}>
        <h2 ref={title} tabIndex={-1}>
          {heading(report)}
        </h2>
        <span className={styles.state}>{history ? stateName(report.status) : '预检结果'}</span>
        {children}
      </div>
      <p className={styles.meta}>{binding(report)}</p>
      <code className={styles.code}>{report.release}</code>
      <Counts batch={report} />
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
      <div className={styles.actions}>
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
    <table className={styles.table} aria-label="逐项审核结果">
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

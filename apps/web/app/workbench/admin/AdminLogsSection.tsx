'use client'

import { fetchAdminLogs } from '../../../lib/admin-console-client.ts'
import type { AdminLogRow } from '../../../lib/admin-console-model.ts'
import styles from '../settings/models/SettingsPrimitives.module.css'
import local from './admin-sections.module.css'
import { AdminSectionHeader } from './AdminShared.tsx'
import { formatTime, shortId } from './admin-console-ui.ts'
import { useAdminData } from './use-admin-data.ts'

function outcomeClass(outcome: string): string {
  return outcome === 'ok' ? (styles.okBadge ?? '') : (styles.warnBadge ?? '')
}

function resourceText(row: AdminLogRow): string {
  if (!row.resourceType && !row.resourceId) return '—'
  const type = row.resourceType ?? 'resource'
  return row.resourceId ? `${type}:${shortId(row.resourceId)}` : type
}

function LogRow({ row }: { row: AdminLogRow }) {
  return (
    <tr
      data-testid="admin-log-row"
      data-action={row.action}
      data-category={row.category}
      data-outcome={row.outcome}
      data-actor-id={row.actorId ?? ''}
    >
      <td>{formatTime(row.createdAt)}</td>
      <td>{row.category}</td>
      <td>
        <code className={styles.code}>{row.action}</code>
      </td>
      <td>
        <span className={outcomeClass(row.outcome)}>{row.outcome}</span>
        {row.errorCode ? ` · ${row.errorCode}` : ''}
      </td>
      <td>
        <details>
          <summary aria-label={`诊断 · ${row.action} · ${formatTime(row.createdAt)}`}>诊断</summary>
          <dl>
            <dt>操作者</dt>
            <dd>{shortId(row.actorId)}</dd>
            <dt>资源</dt>
            <dd>{resourceText(row)}</dd>
            <dt>耗时</dt>
            <dd>{row.durationMs} ms</dd>
          </dl>
        </details>
      </td>
    </tr>
  )
}

function LogsTable({ logs }: { logs: readonly AdminLogRow[] }) {
  if (logs.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-log-empty">
        暂无运行日志。
      </p>
    )
  }
  return (
    <div
      className={`${styles.tableWrap} ${local.records}`}
      role="region"
      aria-label="运行与审计日志表格"
      tabIndex={0}
    >
      <table className={styles.table} data-testid="admin-logs-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>类别</th>
            <th>动作</th>
            <th>结果</th>
            <th>请求详情</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((row) => (
            <LogRow key={`${row.traceId}:${row.action}:${row.createdAt}`} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function LogsHeader({ count }: { count: number }) {
  return (
    <AdminSectionHeader
      title="运行与审计日志"
      description="最近 50 条请求、事件与审计记录。"
      badge={
        <span className={styles.countBadge} data-testid="admin-logs-count">
          {count} 条日志
        </span>
      }
    />
  )
}

export function AdminLogsSection({
  workspaceId,
  workbench,
  refreshToken,
}: {
  workspaceId: string
  workbench: string | undefined
  refreshToken: number
}) {
  const state = useAdminData(
    () => (workbench ? fetchAdminLogs(workspaceId, workbench, 50) : Promise.resolve([])),
    [workspaceId, workbench, refreshToken],
  )
  if (!workbench) {
    return (
      <section className={styles.section} data-testid="admin-logs-section">
        <LogsHeader count={0} />
        <p className={styles.hint} data-testid="admin-logs-skip">
          当前工作空间尚未开通工作台，无法查看日志。
        </p>
      </section>
    )
  }
  return (
    <section className={styles.section} data-testid="admin-logs-section">
      <LogsHeader count={state.data?.length ?? 0} />
      {state.loading && !state.data ? (
        <p className={styles.metaText} data-testid="admin-logs-loading">
          正在加载日志…
        </p>
      ) : null}
      {state.error ? (
        <p className={styles.noticeError} data-testid="admin-logs-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.data ? <LogsTable logs={state.data} /> : null}
    </section>
  )
}

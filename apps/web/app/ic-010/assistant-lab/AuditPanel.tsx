'use client'

import { useEffect, useState } from 'react'
import { listAudit } from './assistant-api.ts'
import { AUDIT_OUTCOME_LABELS, formatTime, type AssistantAudit } from './assistant-types.ts'
import styles from './AssistantLab.module.css'

type Props = {
  workspaceId: string
  canvasId: string
  refreshKey: number
  embedded?: boolean | undefined
}

function AuditRow({ item }: { item: AssistantAudit }) {
  return (
    <li
      className={styles.card}
      data-testid={`audit-row-${item.id}`}
      data-action={item.action}
      data-outcome={item.outcome}
      data-tool={item.toolName ?? ''}
    >
      <div className={styles.row}>
        <span className={styles.badge} data-outcome={item.outcome}>
          {AUDIT_OUTCOME_LABELS[item.outcome]}
        </span>
        <span className={styles.mono}>{item.action}</span>
        {item.toolName ? <span className={styles.mono}>工具 {item.toolName}</span> : null}
        {item.reason ? <span className={styles.mono}>原因 {item.reason}</span> : null}
        <span className={styles.muted}>{formatTime(item.createdAt)}</span>
      </div>
      <div className={styles.muted}>
        授权 {item.grantId ?? '—'} · 变更 {item.changeId ?? '—'} · 追踪 {item.traceId ?? '—'}
      </div>
    </li>
  )
}

function AuditPanelHeader(props: {
  count: number
  deniedCount: number
  onRefresh: () => void
  embedded?: boolean | undefined
}) {
  return (
    <div className={styles.panelHeader}>
      <h2 className={styles.panelTitle}>{props.embedded ? '审计记录' : '5. 审计记录'}</h2>
      <span className={styles.muted} data-testid="audit-summary">
        共 {props.count} 条 · 拒绝/失败 {props.deniedCount} 条
      </span>
      <button type="button" className={styles.button} data-testid="audit-refresh" onClick={props.onRefresh}>
        刷新审计
      </button>
    </div>
  )
}

export function AuditPanel({ workspaceId, canvasId, refreshKey, embedded }: Props) {
  const [audit, setAudit] = useState<AssistantAudit[]>([])
  const [error, setError] = useState<string | null>(null)
  const [manualRefresh, setManualRefresh] = useState(0)

  useEffect(() => {
    let active = true
    if (!canvasId) {
      setAudit([])
      return
    }
    void listAudit(workspaceId, canvasId).then((result) => {
      if (!active) return
      if (!result.ok) {
        setError(`${result.error.message}（${result.error.code}）`)
        return
      }
      setError(null)
      setAudit(result.value)
    })
    return () => {
      active = false
    }
  }, [workspaceId, canvasId, refreshKey, manualRefresh])

  if (!canvasId) return null
  const deniedCount = audit.filter((item) => item.outcome !== 'ok').length
  return (
    <section className={styles.panel} data-testid="assistant-audit-panel">
      <AuditPanelHeader
        count={audit.length}
        deniedCount={deniedCount}
        embedded={embedded}
        onRefresh={() => setManualRefresh((value) => value + 1)}
      />
      <p className={styles.hint}>
        {embedded
          ? '授权、调用、变更与拒绝都会留痕；不记录令牌、密钥或对话正文。'
          : '授权创建与撤销、助手调用、工具执行、变更确认/拒绝/撤销和 MCP 拒绝均追加审计记录；不记录令牌、密钥和模型正文。'}
      </p>
      {error ? (
        <p className={styles.errorBanner} role="alert" data-testid="audit-error">
          {error}
        </p>
      ) : null}
      {audit.length === 0 ? (
        <p className={styles.hint} data-testid="audit-empty">
          暂无审计记录。
        </p>
      ) : (
        <ul className={styles.cardList} data-testid="audit-list">
          {audit.map((item) => (
            <AuditRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </section>
  )
}

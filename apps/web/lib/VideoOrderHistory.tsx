'use client'
import { useEffect, useState } from 'react'
import {
  videoHistory,
  collectVideoGeneration,
  recoverVideoGeneration,
  videoPath,
} from './video-generation-client.ts'
import type { VideoGenerationResult } from './video-generation-types.ts'
import { videoFeeText, type VideoWorkbench } from './video-price.ts'
import styles from './video-order-history.module.css'

type Entry = Awaited<ReturnType<typeof videoHistory>>[number]
type Props = {
  workspaceId: string
  projectId: string
  workbench?: VideoWorkbench
  onReceipt?: (key: string, result: VideoGenerationResult) => void
}
function useOrders(path: string) {
  const [rows, setRows] = useState<Entry[]>([])
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    function refresh() {
      setVersion((n) => n + 1)
    }
    window.addEventListener('video-order-change', refresh)
    videoHistory(path)
      .then((data) => {
        if (live) {
          setRows(data)
          setError('')
        }
      })
      .catch(() => {
        if (live) {
          setRows([])
          setError('账单暂不可用')
        }
      })
    return () => {
      live = false
      window.removeEventListener('video-order-change', refresh)
    }
  }, [path, version])
  return { rows, error, reload: () => setVersion((n) => n + 1) }
}
const statuses: Record<string, string> = {
  running: '生成中',
  pending: '排队中',
  accepted: '已受理',
  cancelled: '已取消',
  succeeded: '已完成',
  failed: '失败',
  rejected: '未受理',
  submitting: '受理待核',
}
export function VideoOrderHistory(props: Props) {
  const path = videoPath(props.workspaceId, props.projectId, props.workbench)
  return <History key={path} {...props} path={path} />
}
function History({ path, workspaceId, projectId, workbench, onReceipt }: Props & { path: string }) {
  const { rows, error, reload } = useOrders(path)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  async function check(row: Entry, cancel = false) {
    if (busy) return
    if (cancel && !window.confirm('确认取消这笔视频生成？已产生的费用仍会按账单结算。')) return
    setBusy(true)
    try {
      const result = row.invocationId
        ? await collectVideoGeneration(workspaceId, projectId, row.invocationId, workbench, cancel)
        : await recoverVideoGeneration(path, { purpose: row.operation, idempotencyKey: row.idempotencyKey })
      onReceipt?.(row.idempotencyKey, result)
      setNotice(cancel ? '已请求取消，费用以最终账单为准。' : '原单已更新')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : '查询原单失败')
    } finally {
      setBusy(false)
      reload()
    }
  }
  return (
    <details className={styles.orders} open={rows.length > 0}>
      <summary>我的视频账单 · 最近 {rows.length} 笔</summary>
      <button type="button" disabled={busy} onClick={reload}>
        刷新账单
      </button>
      <span aria-live="polite">{error || notice}</span>
      {rows.map((row) => (
        <article key={row.taskId}>
          <strong>
            {row.model} · {statuses[row.status] ?? '待核'}
          </strong>
          <small>
            {row.invocationId ?? row.taskId} · {row.fee.priceVersion}
          </small>
          <p>{row.status === 'rejected' ? '未受理，预留已撤销' : videoFeeText(row.fee)}</p>
          {row.status !== 'rejected' && (
            <button type="button" disabled={busy} onClick={() => void check(row)}>
              查询原单
            </button>
          )}
          {row.invocationId && ['running', 'pending', 'accepted'].includes(row.status) && (
            <button type="button" disabled={busy} onClick={() => void check(row, true)}>
              取消生成
            </button>
          )}
        </article>
      ))}
    </details>
  )
}

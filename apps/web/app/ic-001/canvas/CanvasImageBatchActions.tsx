'use client'
import { useEffect, useRef, useState } from 'react'
import { attempted, retryImage, runImageOrders, type Batch, type ImageOrder } from './canvas-image-orders.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import type { ImageProfile } from '../../../lib/image-creation-capabilities.ts'
import { imageOrderPlan } from '../../../lib/image-order-plan.ts'
import styles from './CanvasArchive.module.css'

type Props = Batch & { locked: boolean; setBusy: (busy: boolean) => void }
function useBatch(props: Props) {
  const { locked, source, setBusy } = props
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [items, setItems] = useState<ImageOrder[]>([])
  const running = useRef(false)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const sent = attempted(source)
  async function execute() {
    if (locked || running.current || (!confirm && !sent)) return
    running.current = true
    setBusy(true)
    setError('')
    setConfirm(false)
    try {
      await runImageOrders(
        props,
        !!sent,
        () => active.current,
        (index, result) => {
          setItems((previous) => {
            const next = previous.slice()
            next[index] = result
            return next
          })
        },
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : '生成中断，请核对原单')
    } finally {
      setBusy(false)
      running.current = false
    }
  }
  async function retry(item: ImageOrder) {
    if (locked || running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      const next = await retryImage(props, item)
      if (!active.current) return
      setItems((rows) => rows.map((row) => (row.id === item.id ? next : row)))
      if (next.status === 'succeeded') await props.run.onWritten?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : '重试失败')
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { retry, running, confirm, setConfirm, sent, execute, error, items }
}

export function ImageBatchActions(props: Props) {
  const { locked, run } = props
  const { retry, running, confirm, setConfirm, sent, execute, error, items } = useBatch(props)
  if (sent < 0) return <p role="alert">分张记录损坏，请核对原单</p>
  return (
    <div>
      {confirm ? (
        <div className={styles.status}>
          <p>
            {run.profile.profileKey} v{run.profile.configVersion} · 每笔 1 张，共 {run.splitTotal}{' '}
            笔。逐笔计费，失败或结果不明时停止后续提交。
          </p>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={locked}
            onClick={() => void execute()}
          >
            确认分张生成
          </button>
          <button type="button" disabled={locked} onClick={() => setConfirm(false)}>
            取消
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={styles.primaryButton}
          disabled={locked}
          onClick={() => (sent ? void execute() : setConfirm(true))}
        >
          {running.current ? '请求中…' : sent ? '查询原单' : '提交生成'}
        </button>
      )}
      {sent > 0 && (
        <p>
          已尝试 {sent}/{run.splitTotal} 笔，查询不续发剩余任务。
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {items.map((item, index) => (
        <div key={item.id} role="status" className={styles.status}>
          第 {index + 1} 张 · {item.id} · {item.status}
          {'\n'}
          {item.output}
          {run.writeback && item.status === 'failed' && (
            <button disabled={locked} onClick={() => void retry(item)}>
              重试第 {index + 1} 张
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
export function useImageCounts(node: CanvasNode, kind: string, profile: ImageProfile | undefined) {
  const [total, setTotal] = useState(Number(node.metadata.count ?? 1))
  const orders = kind === 'image' ? imageOrderPlan(total, profile?.imageLimit) : undefined
  const options = { imageCount: orders?.perOrder ?? total, ...(orders?.split ? { splitTotal: total } : {}) }
  return { total, setTotal, orders, options, selected: !!profile }
}

export function previewMetadata(node: CanvasNode, kind: string, count: number) {
  if (kind !== 'image') return node.metadata
  if (!Number.isSafeInteger(count) || count < 1 || count > 15) throw new Error('生成图片数量应为 1 至 15')
  return { ...node.metadata, count }
}

export function ImageOptions({
  counts,
  locked,
  change,
}: {
  counts: ReturnType<typeof useImageCounts>
  locked: boolean
  change: (v: number) => void
}) {
  return (
    <div className={styles.inlineControls}>
      <label>
        生成图片数量
        <input
          type="number"
          className={styles.select}
          min={1}
          max={15}
          value={counts.total || ''}
          disabled={locked}
          onChange={(e) => change(Number(e.target.value))}
        />
      </label>
      <span>{counts.orders?.summary ?? (counts.selected ? '请核对张数与档案上限' : '请选择图片档案')}</span>
    </div>
  )
}

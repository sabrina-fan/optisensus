'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { triggerBlobDownload, type CanvasProjectSummary } from '../../../lib/canvas-archive-client.ts'
import {
  exportCanvasPackage,
  exportCanvasSelectionArchive,
} from '../../../lib/ic/canvas/canvas-package-client.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { useCanvasActionGate } from './CanvasArchiveControl.tsx'
import { CanvasDelete } from './CanvasDelete.tsx'
import styles from './CanvasBatch.module.css'

type Props = {
  detail: WorkbenchDetail | undefined
  canvases: CanvasProjectSummary[]
  disabled: boolean
  className?: string | undefined
  onFinish: (removed: Set<string>) => void
  children: (item: CanvasProjectSummary) => ReactNode
}

async function download(
  detail: WorkbenchDetail,
  items: CanvasProjectSummary[],
  format: 'ZIP' | 'JSON',
  signal: AbortSignal,
) {
  if (format === 'ZIP') {
    const result = await exportCanvasSelectionArchive(detail, items, signal)
    if (!result.ok) return result.error.message
    if (!signal.aborted) triggerBlobDownload(result.value.blob, result.value.fileName)
  } else {
    const result = await exportCanvasPackage(detail.workspace.id, {
      projectIds: items.map((item) => item.id),
    })
    if (!result.ok) return result.error.message
    if (!signal.aborted)
      triggerBlobDownload(
        new Blob([JSON.stringify(result.value)], { type: 'application/json' }),
        'projects.json',
      )
  }
  return ''
}

function useBatch({ detail, canvases, disabled }: Props) {
  const [ids, setIds] = useState<string[]>([])
  const [format, setFormat] = useState<'ZIP' | 'JSON' | null>(null)
  const [error, setError] = useState('')
  const gate = useCanvasActionGate()
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const active = new Map(
    canvases.filter((item) => item.status === 'active' && !item.deletedAt).map((item) => [item.id, item]),
  )
  const checked = new Set(ids)
  const items = ids.flatMap((id) => active.get(id) ?? [])
  const locked = disabled || format !== null
  async function save(kind: 'ZIP' | 'JSON') {
    if (!detail || locked || !items.length || !gate.beginAction()) return
    const controller = new AbortController()
    request.current = controller
    setError('')
    setFormat(kind)
    try {
      setError(await download(detail, items, kind, controller.signal))
    } catch {
      setError('下载失败，请重新导出。')
    } finally {
      gate.endAction()
      setFormat(null)
    }
  }
  function toggle(id: string) {
    setError('')
    setIds((previous) =>
      previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id],
    )
  }
  return { active, checked, items, locked, format, error, save, toggle }
}

export function CanvasBatch(props: Props) {
  const { detail, canvases, className, children } = props
  const { active, checked, items, locked, format, error, save, toggle } = useBatch(props)
  return (
    <>
      {detail && active.size > 0 && (
        <div className={styles.actions}>
          <span role="status">{format ? '正在导出 ' + format + '…' : '已选 ' + items.length + ' 张'}</span>
          <button type="button" disabled={locked || !items.length} onClick={() => void save('JSON')}>
            导出 JSON
          </button>
          <button type="button" disabled={locked || !items.length} onClick={() => void save('ZIP')}>
            导出 ZIP
          </button>
          {detail.canWrite && (
            <CanvasDelete
              selected={items}
              all={[...active.values()]}
              detail={detail}
              disabled={locked}
              onFinish={props.onFinish}
            />
          )}
          {error && <span role="alert">{error}</span>}
        </div>
      )}
      <ul className={className}>
        {canvases.map((item) => (
          <li key={item.id} className={styles.row}>
            {detail && active.has(item.id) && (
              <label>
                <input
                  type="checkbox"
                  data-batch-id={item.id}
                  aria-label={'选择画布 ' + item.name}
                  disabled={locked}
                  checked={checked.has(item.id)}
                  onChange={() => toggle(item.id)}
                />
              </label>
            )}
            {children(item)}
          </li>
        ))}
      </ul>
    </>
  )
}

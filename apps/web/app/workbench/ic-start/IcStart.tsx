'use client'

import { useState } from 'react'
import { manageCanvas } from '../../../lib/canvas-archive-client.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { workspaceTools } from '../[workbench]/project-links.ts'
import { useRecentCanvases } from './useRecentCanvases.ts'
import styles from './library.module.css'

function NewCanvas({ workspaceId }: { workspaceId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function create() {
    if (busy) return
    setBusy(true)
    setError('')
    const result = await manageCanvas(workspaceId, { kind: 'create' })
    if (!result.ok) {
      setError(result.error.message)
      setBusy(false)
      return
    }
    window.location.assign(
      '/ic-001/canvas?' + new URLSearchParams({ workspaceId, canvasId: result.value.id }),
    )
  }
  return (
    <>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={busy}
        onClick={() => void create()}
      >
        {busy ? '正在创建…' : '新建画布'}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  )
}

export function IcStart({ detail }: { detail: WorkbenchDetail }) {
  const workspaceId = detail.workspace.id
  const catalog = useRecentCanvases(workspaceId)
  return (
    <section className={styles.library} aria-label="我的画布">
      <nav aria-label="画布创作">
        {workspaceTools('ic', workspaceId).map(({ href, label, primary }) =>
          primary ? (
            <a key={href} data-testid="ic-start" href={href}>
              {detail.canWrite ? '打开画布项目' : '查看画布项目'}
            </a>
          ) : (
            <a key={href} href={href}>
              {label}
            </a>
          ),
        )}
        {detail.canWrite && Array.isArray(catalog.recent) && <NewCanvas workspaceId={workspaceId} />}
      </nav>
      <section aria-label="最近画布">
        <h2>我的画布</h2>
        <CanvasList {...catalog} workspaceId={workspaceId} />
      </section>
    </section>
  )
}

const updated = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

function CanvasList({
  recent,
  reload,
  workspaceId,
}: ReturnType<typeof useRecentCanvases> & { workspaceId: string }) {
  if (recent === 'loading') return <p role="status">正在读取画布…</p>
  if (recent === 'denied') return <p role="status">无权查看画布</p>
  if (recent === 'error')
    return (
      <p role="alert">
        暂时无法读取画布。
        <button type="button" onClick={reload}>
          重试
        </button>
      </p>
    )
  if (!recent.length) return <p>暂无画布</p>
  return (
    <ul>
      {recent.map(({ id, name, updatedAt, version }) => (
        <li key={id}>
          <a href={'/ic-001/canvas?' + new URLSearchParams({ workspaceId, canvasId: id })}>
            <strong>{name}</strong>
            <small>版本 {version}</small>
            <time dateTime={updatedAt}>
              {Number.isFinite(Date.parse(updatedAt)) ? updated.format(new Date(updatedAt)) : '—'}
            </time>
            <span>打开</span>
          </a>
        </li>
      ))}
    </ul>
  )
}

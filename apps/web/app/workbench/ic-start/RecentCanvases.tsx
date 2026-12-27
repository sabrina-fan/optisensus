'use client'

import { useEffect, useState } from 'react'
import { listCanvases, type CanvasProjectSummary } from '../../../lib/canvas-archive-client.ts'
import styles from './RecentCanvases.module.css'

type Recent = 'loading' | 'error' | 'denied' | CanvasProjectSummary[]

function useRecentCanvases(workspaceId: string) {
  const [recent, setRecent] = useState<Recent>('loading')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    async function load() {
      const result = await listCanvases(workspaceId)
      if (!active) return
      if (!result.ok) {
        setRecent([401, 403, 404].includes(result.error.status) ? 'denied' : 'error')
        return
      }
      setRecent(
        result.value
          .filter((item) => item.status === 'active' && item.deletedAt === null)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
          .slice(0, 3),
      )
    }
    void load()
    return () => {
      active = false
    }
  }, [workspaceId, attempt])

  function reload() {
    setRecent('loading')
    retry((n) => n + 1)
  }
  return { recent, reload }
}

function CanvasLinks({ workspaceId }: { workspaceId: string }) {
  const { recent, reload } = useRecentCanvases(workspaceId)
  if (recent === 'denied') return null
  return (
    <section className={styles.recent} aria-label="最近画布">
      <strong>最近画布</strong>
      {recent === 'loading' && (
        <span data-resume-loading role="status">
          正在读取画布…
        </span>
      )}
      {recent === 'error' && (
        <span role="status">
          暂时无法读取画布。
          <button type="button" onClick={reload}>
            重试
          </button>
        </span>
      )}
      {Array.isArray(recent) && recent.length === 0 && <span>暂无画布</span>}
      {Array.isArray(recent) &&
        recent.map(({ id, name }) => (
          <a
            data-resume-project
            key={id}
            href={'/ic-001/canvas?' + new URLSearchParams({ workspaceId, canvasId: id })}
          >
            <span>{name}</span>
            <span aria-hidden="true">↗</span>
          </a>
        ))}
    </section>
  )
}

export function RecentCanvases({ workspaceId }: { workspaceId: string }) {
  return workspaceId ? <CanvasLinks key={workspaceId} workspaceId={workspaceId} /> : null
}

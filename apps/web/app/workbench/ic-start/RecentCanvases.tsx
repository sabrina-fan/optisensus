'use client'

import { useRecentCanvases } from './useRecentCanvases.ts'
import styles from './RecentCanvases.module.css'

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
        recent.slice(0, 3).map(({ id, name }) => (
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

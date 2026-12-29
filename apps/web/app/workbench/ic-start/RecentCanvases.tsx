'use client'

import { CanvasLayoutPreview } from './CanvasLayoutPreview.tsx'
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
        recent.slice(0, 3).map((canvas) => (
          <a
            className={canvas.layout ? styles.layout : undefined}
            data-resume-project
            key={canvas.id}
            href={'/ic-001/canvas?' + new URLSearchParams({ workspaceId, canvasId: canvas.id })}
          >
            {canvas.layout ? <CanvasLayoutPreview canvas={canvas} /> : <BlankCanvas />}
            <span>{canvas.name}</span>
            <span aria-hidden="true">↗</span>
          </a>
        ))}
    </section>
  )
}

export function RecentCanvases({ workspaceId }: { workspaceId: string }) {
  return workspaceId ? <CanvasLinks key={workspaceId} workspaceId={workspaceId} /> : null
}

function BlankCanvas() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M7 16h10M7 12h6" />
    </svg>
  )
}

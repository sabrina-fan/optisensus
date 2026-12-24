'use client'

import { useEffect, useRef, useState } from 'react'
import type { PanoramaSource } from './fixtures.ts'
import { paintCanvas } from './panorama-canvas.ts'
import type { PanoramaView } from './panorama-view.ts'
import { usePanoramaControls } from './use-panorama-controls.ts'
import { usePanoramaSource } from './use-panorama-source.ts'
import styles from './PanoramaLab.module.css'

type PanoramaViewerProps = {
  source: PanoramaSource
  view: PanoramaView
  onViewChange: (next: PanoramaView) => void
}

export function PanoramaViewer(props: PanoramaViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const loaded = usePanoramaSource(props.source.path)
  const handlers = usePanoramaControls(canvasRef, props.view, props.onViewChange)
  const [paintedKey, setPaintedKey] = useState('')
  const ready =
    loaded.path === props.source.path && loaded.status === 'ready'
      ? { path: loaded.path, buffer: loaded.buffer }
      : null
  const paintKey =
    ready === null ? '' : `${props.source.path}|${props.view.yaw}|${props.view.pitch}|${props.view.fov}`
  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null || ready === null) return
    paintCanvas(canvas, ready.buffer, props.view)
    setPaintedKey(paintKey)
  }, [paintKey, props.view, ready])
  const rendered = paintKey.length > 0 && paintedKey === paintKey
  return (
    <div className={styles.viewerFrame}>
      <div className={styles.viewerStage}>
        <canvas
          ref={canvasRef}
          className={styles.viewerCanvas}
          width={360}
          height={180}
          data-testid="panorama-canvas"
          data-rendered={rendered ? 'true' : 'false'}
          aria-label="等距柱状全景浏览画布"
          {...handlers}
        />
        {loaded.path === props.source.path && loaded.status === 'error' ? (
          <p className={styles.viewerError} data-testid="panorama-fallback">
            {loaded.reason}
          </p>
        ) : null}
        <span className={styles.viewerBadge}>等距柱状 · 2:1</span>
        <span className={styles.viewerHint}>拖拽旋转 · 滚轮缩放</span>
      </div>
    </div>
  )
}

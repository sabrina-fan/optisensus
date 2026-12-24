'use client'

import type { CanvasLabViewport } from './model.ts'
import styles from './CanvasLab.module.css'

export type CanvasZoomControlsProps = {
  viewport: CanvasLabViewport
  minimapOpen: boolean
  shortcutsOpen: boolean
  onToggleMinimap: () => void
  onToggleShortcuts: () => void
  onZoomScale: (scale: number) => void
  onResetViewport: () => void
}

type ToggleButtonProps = {
  testId: string
  label: string
  active?: boolean
  onClick: () => void
}

function ToggleButton(props: ToggleButtonProps) {
  const className = props.active === true ? styles.toggleButtonActive : styles.toggleButton
  return (
    <button
      type="button"
      className={className}
      data-testid={props.testId}
      aria-pressed={props.active}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  )
}

function ZoomStepper({
  viewport,
  onZoomScale,
}: {
  viewport: CanvasLabViewport
  onZoomScale: (scale: number) => void
}) {
  const percent = Math.round(viewport.k * 100)
  return (
    <>
      <button
        type="button"
        className={styles.zoomButton}
        data-testid="zoom-out"
        aria-label="缩小"
        title="缩小"
        onClick={() => onZoomScale(viewport.k / 1.2)}
      >
        −
      </button>
      <input
        className={styles.zoomRange}
        data-testid="zoom-range"
        type="range"
        min={5}
        max={500}
        step={1}
        aria-label="画布缩放"
        value={Math.min(500, Math.max(5, percent))}
        onChange={(event) => onZoomScale(Number(event.currentTarget.value) / 100)}
      />
      <button
        type="button"
        className={styles.zoomButton}
        data-testid="zoom-in"
        aria-label="放大"
        title="放大"
        onClick={() => onZoomScale(viewport.k * 1.2)}
      >
        +
      </button>
      <span className={styles.zoomValue}>{percent}%</span>
    </>
  )
}

export function CanvasZoomControls(props: CanvasZoomControlsProps) {
  return (
    <div
      className={styles.zoomControls}
      data-canvas-overlay=""
      role="group"
      aria-label="画布视图控制"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <ToggleButton
        testId="minimap-toggle"
        label="小地图"
        active={props.minimapOpen}
        onClick={props.onToggleMinimap}
      />
      <ZoomStepper viewport={props.viewport} onZoomScale={props.onZoomScale} />
      <ToggleButton testId="zoom-reset" label="重置视图" onClick={props.onResetViewport} />
      <ToggleButton
        testId="shortcuts-toggle"
        label="快捷键"
        active={props.shortcutsOpen}
        onClick={props.onToggleShortcuts}
      />
    </div>
  )
}

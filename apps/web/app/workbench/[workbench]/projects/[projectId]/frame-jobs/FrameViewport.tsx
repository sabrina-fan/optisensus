import { useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { deriveFrameTable } from '../../../../../../lib/frame-studio-frame-table.ts'
import type { StudioProbe } from '../../../../../../lib/frame-studio-api.ts'
import type { FrameMapping, FrameMediaTime } from '../../../../../../lib/frame-studio-rational.ts'
import styles from './viewport.module.css'

export type FrameControls = {
  probe: StudioProbe | null
  mapping: FrameMapping | null
  busy: boolean
  onFrame: (point: FrameMediaTime) => void
}

function FrameSteps({ probe, mapping, busy, onFrame }: FrameControls) {
  const table = useMemo(() => (probe ? deriveFrameTable(probe) : undefined), [probe])
  if (!table || !mapping) return null
  const { timeBaseNumerator, timeBaseDenominator, frames } = table
  const index = mapping.frameIndex
  function step(to: number) {
    const frame = frames[to]
    if (frame) onFrame({ pts: frame.startPts, timeBaseNumerator, timeBaseDenominator })
  }
  return (
    <div className={styles.row}>
      <button type="button" disabled={busy || index === 0} onClick={() => step(index - 1)}>
        上一帧
      </button>
      <output>
        帧 {index} / {frames.length - 1}
      </output>
      <button type="button" disabled={busy || index >= frames.length - 1} onClick={() => step(index + 1)}>
        下一帧
      </button>
    </div>
  )
}

function usePan() {
  const origin = useRef({ x: 0, y: 0 })
  function begin(event: PointerEvent<HTMLDivElement>) {
    const el = event.currentTarget
    if (event.button !== 0) return
    el.setPointerCapture(event.pointerId)
    origin.current = { x: event.clientX + el.scrollLeft, y: event.clientY + el.scrollTop }
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const el = event.currentTarget
    if (el.hasPointerCapture(event.pointerId))
      el.scrollTo(origin.current.x - event.clientX, origin.current.y - event.clientY)
  }
  return { onPointerDown: begin, onPointerMove: move }
}

export function FrameViewport({ children, ...props }: FrameControls & { children: ReactNode }) {
  const [zoom, setZoom] = useState(100)
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const pan = usePan()
  const size = useMemo(() => ({ width: zoom + '%' }), [zoom])
  function expand() {
    setExpanded(!expanded)
    toggle.current?.focus()
  }
  return (
    <div
      className={styles.viewport}
      data-expanded={expanded}
      onBlur={(event) => {
        if (expanded && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setExpanded(false)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) expand()
      }}
    >
      <div className={styles.row}>
        <button type="button" aria-label="缩小画面" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}>
          −
        </button>
        <button type="button" aria-label="恢复原始比例" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <button type="button" aria-label="放大画面" disabled={zoom >= 400} onClick={() => setZoom(zoom + 25)}>
          +
        </button>
        <button ref={toggle} type="button" aria-pressed={expanded} onClick={expand}>
          {expanded ? '恢复预览' : '展开预览'}
        </button>
      </div>
      <div
        role="region"
        aria-label="视频画面"
        tabIndex={0}
        className={styles.scroll}
        data-pan={zoom > 100}
        {...(zoom > 100 ? pan : {})}
      >
        <div style={size}>{children}</div>
      </div>
      <FrameSteps {...props} />
    </div>
  )
}

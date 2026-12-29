import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { deriveFrameTable } from '../../../../../../lib/frame-studio-frame-table.ts'
import type { StudioProbe } from '../../../../../../lib/frame-studio-api.ts'
import type { FrameObservation } from './frame-studio-workspace-model.ts'
import {
  reconstructPtsFromMediaTime,
  type FrameMapping,
  type FrameMediaTime,
} from '../../../../../../lib/frame-studio-rational.ts'
import styles from './viewport.module.css'

export type FrameControls = {
  observation: FrameObservation | null
  probe: StudioProbe | null
  mapping: FrameMapping | null
  busy: boolean
  onFrame: (point: FrameMediaTime) => void
}

function FrameScrubber({
  index,
  last,
  busy,
  step,
}: {
  index: number
  last: number
  busy: boolean
  step: (to: number) => void
}) {
  const [pending, setPending] = useState<number | null>(null)
  function cancel() {
    setPending(null)
  }
  return (
    <input
      type="range"
      aria-label="取帧时间轴"
      min={0}
      max={last}
      value={pending ?? index}
      aria-valuetext={'帧 ' + (pending ?? index)}
      aria-disabled={busy}
      onPointerDown={(event) => {
        if (busy || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setPending(index)
      }}
      onChange={(event) => {
        if (busy) return
        const value = event.currentTarget.valueAsNumber
        if (pending === null) step(value)
        else setPending(value)
      }}
      onPointerUp={(event) => {
        const value = event.currentTarget.valueAsNumber
        if (!busy && pending !== null && value !== index) step(value)
        cancel()
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onBlur={cancel}
    />
  )
}

// 只移动阅读位置。附图仍须由定位接口及浏览器共同核对。
function observedIndex(observation: FrameObservation | null, mapping: FrameMapping, firstPts: number) {
  if (!observation) return undefined
  const current = reconstructPtsFromMediaTime(observation.mediaTime, mapping)
  if (!current.ok) return undefined
  const start = reconstructPtsFromMediaTime(observation.firstMediaTime ?? 0, mapping)
  if (firstPts !== 0 && observation.firstMediaTime === null) return undefined
  if (!start.ok || (start.pts !== 0 && start.pts !== firstPts)) return undefined
  const span = mapping.frameEndPts - mapping.frameStartPts
  const index = (current.pts - start.pts) / span
  return Number.isSafeInteger(index) ? index : undefined
}

export function FrameSteps({ probe, mapping, busy, onFrame, observation }: FrameControls) {
  const table = useMemo(() => (probe ? deriveFrameTable(probe) : undefined), [probe])
  if (!table || !mapping) return null
  const { timeBaseNumerator, timeBaseDenominator, frames } = table
  const observed = observedIndex(observation, mapping, table.firstPts)
  const index = observed !== undefined && frames[observed] ? observed : mapping.frameIndex
  function step(to: number) {
    const frame = frames[to]
    if (frame) onFrame({ pts: frame.startPts, timeBaseNumerator, timeBaseDenominator })
  }
  return (
    <div className={styles.row}>
      <FrameScrubber index={index} last={frames.length - 1} busy={busy} step={step} />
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

function usePreviewModal(expanded: boolean) {
  const viewport = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!expanded) return
    // Keep the same video mounted so expansion preserves the verified frame.
    const hidden: HTMLElement[] = []
    let node: HTMLElement | null = viewport.current
    while (node?.parentElement && node !== document.body) {
      for (const sibling of node.parentElement.children) {
        if (sibling instanceof HTMLElement && sibling !== node && !sibling.inert) {
          sibling.inert = true
          hidden.push(sibling)
        }
      }
      node = node.parentElement
    }
    return () => {
      for (const sibling of hidden) sibling.inert = false
    }
  }, [expanded])
  return viewport
}

function cycleFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'Tab') return
  const items = event.currentTarget.querySelectorAll<HTMLElement>(
    'button:enabled, input:enabled, [tabindex="0"]',
  )
  const first = items[0]
  const last = items[items.length - 1]
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    ;(event.shiftKey ? last : first)?.focus()
  }
}

type ViewportProps = FrameControls & {
  children: ReactNode
  expanded: boolean
  setExpanded: (next: boolean) => void
}

export function FrameViewport({ children, expanded, setExpanded, ...props }: ViewportProps) {
  const [zoom, setZoom] = useState(100)
  const toggle = useRef<HTMLButtonElement>(null)
  const pan = usePan()
  const viewport = usePreviewModal(expanded)
  const size = useMemo(() => ({ width: zoom + '%' }), [zoom])
  function expand() {
    setExpanded(!expanded)
    toggle.current?.focus()
  }
  return (
    <div
      className={styles.viewport}
      data-expanded={expanded}
      ref={viewport}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded || undefined}
      aria-label={expanded ? '视频预览' : undefined}
      onKeyDown={(event) => {
        if (!expanded) return
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          expand()
        }
        cycleFocus(event)
      }}
    >
      <div className={styles.row}>
        <button type="button" aria-label="缩小画面" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}>
          −
        </button>
        <button type="button" aria-label={`恢复原始比例，当前 ${zoom}%`} onClick={() => setZoom(100)}>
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
      {expanded && <FrameSteps {...props} />}
    </div>
  )
}

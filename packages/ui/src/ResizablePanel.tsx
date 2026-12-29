'use client'

import {
  useMemo,
  useId,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
  type KeyboardEvent,
} from 'react'

export type ResizablePanelProps = {
  title: string
  side?: 'left' | 'right'
  defaultWidth?: number
  minWidth?: number
  maxWidth?: number
  onContentKeyDown?: (event: KeyboardEvent<HTMLDivElement>, collapse: () => void) => void
  children: ReactNode
}

function useWidth(initial: number, min: number, max: number, direction: number) {
  const bound = (value: number) => Math.max(min, Math.min(max, Math.round(value)))
  const [size, setSize] = useState(initial)
  const width = bound(size)
  const start = useRef<{ id: number; x: number; width: number } | null>(null)
  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || start.current) return
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = { id: event.pointerId, x: event.clientX, width }
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const drag = start.current
    if (drag?.id === event.pointerId) setSize(bound(drag.width + (event.clientX - drag.x) * direction))
  }
  function cancel() {
    if (start.current) setSize(start.current.width)
    start.current = null
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && start.current) {
      event.stopPropagation()
      cancel()
      return
    }
    const steps: Record<string, number> = {
      Home: min,
      End: max,
      ArrowLeft: width - 10 * direction,
      ArrowRight: width + 10 * direction,
    }
    const next = steps[event.key]
    if (typeof next !== 'number' || start.current) return
    event.preventDefault()
    setSize(bound(next))
  }
  function finish(event: PointerEvent<HTMLDivElement>) {
    if (start.current?.id === event.pointerId) {
      move(event)
      start.current = null
    }
  }
  return {
    width,
    events: {
      onPointerDown: begin,
      onPointerMove: move,
      onPointerUp: finish,
      onLostPointerCapture: cancel,
      onKeyDown: key,
      onBlur: cancel,
    },
  }
}

export function ResizablePanel({
  title,
  side = 'left',
  defaultWidth = 288,
  minWidth = 200,
  maxWidth = 560,
  onContentKeyDown,
  children,
}: ResizablePanelProps) {
  const toggle = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [collapsed, setCollapsed] = useState(false)
  function collapse() {
    setCollapsed(true)
    toggle.current?.focus({ preventScroll: true })
  }
  const { width, events } = useWidth(defaultWidth, minWidth, maxWidth, side === 'left' ? 1 : -1)
  const style = useMemo(() => ({ width: collapsed ? 48 : width }), [collapsed, width])
  return (
    <section className="os-panel" aria-label={title} data-side={side} style={style}>
      <header>
        {!collapsed && <strong>{title}</strong>}
        <button
          ref={toggle}
          type="button"
          className="os-button os-button--ghost"
          aria-expanded={!collapsed}
          aria-controls={id}
          aria-label={(collapsed ? '展开' : '折叠') + title}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed === (side === 'left') ? '›' : '‹'}
        </button>
      </header>
      <div
        id={id}
        hidden={collapsed}
        className="os-panel-content"
        onKeyDown={(event) => onContentKeyDown?.(event, collapse)}
      >
        {children}
      </div>
      {!collapsed && (
        <div
          role="separator"
          tabIndex={0}
          aria-label={'调整' + title + '宽度'}
          aria-controls={id}
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={width}
          className="os-panel-grip"
          {...events}
        />
      )}
    </section>
  )
}

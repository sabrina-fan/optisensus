'use client'

import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { formatNumber } from './format.ts'
import {
  MINIMAP_HEIGHT,
  MINIMAP_WIDTH,
  createMinimapLayout,
  minimapClickViewport,
  minimapViewportRect,
  worldToMinimap,
  type MinimapLayout,
  type MinimapViewportRect,
  type ViewportSize,
} from './minimap.ts'
import type { CanvasLabNode, CanvasLabViewport } from './model.ts'
import styles from './CanvasSurface.module.css'

export type MinimapProps = {
  nodes: readonly CanvasLabNode[]
  viewport: CanvasLabViewport
  viewportSize: ViewportSize
  onViewportChange: (viewport: CanvasLabViewport) => void
}

type MinimapPointerOptions = {
  layout: MinimapLayout
  viewport: CanvasLabViewport
  viewportSize: ViewportSize
  containerRef: RefObject<HTMLDivElement | null>
  onViewportChange: (viewport: CanvasLabViewport) => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function useMinimapPointer(options: MinimapPointerOptions) {
  const { layout, viewport, viewportSize, containerRef, onViewportChange } = options
  const draggingRef = useRef(false)
  const applyClientPoint = (clientX: number, clientY: number) => {
    const container = containerRef.current
    if (container === null || viewportSize.width <= 0 || viewportSize.height <= 0) {
      return
    }
    const rect = container.getBoundingClientRect()
    const point = {
      x: clamp(clientX - rect.left, 0, MINIMAP_WIDTH),
      y: clamp(clientY - rect.top, 0, MINIMAP_HEIGHT),
    }
    onViewportChange(minimapClickViewport(layout, point, viewportSize, viewport.k))
  }
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    draggingRef.current = true
    applyClientPoint(event.clientX, event.clientY)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) {
      return
    }
    event.preventDefault()
    applyClientPoint(event.clientX, event.clientY)
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }
  return { onPointerDown, onPointerMove, onPointerUp }
}

function MinimapNodeRect({ node, layout }: { node: CanvasLabNode; layout: MinimapLayout }) {
  const topLeft = worldToMinimap(layout, node.position)
  const bottomRight = worldToMinimap(layout, {
    x: node.position.x + node.width,
    y: node.position.y + node.height,
  })
  return (
    <div
      className={node.type === 'group' ? styles.minimapGroup : styles.minimapNode}
      style={{
        left: topLeft.x,
        top: topLeft.y,
        width: Math.max(bottomRight.x - topLeft.x, 3),
        height: Math.max(bottomRight.y - topLeft.y, 3),
      }}
    />
  )
}

function MinimapViewportBox({ rect }: { rect: MinimapViewportRect }) {
  return (
    <div
      className={styles.minimapViewport}
      data-testid="minimap-viewport"
      data-left={formatNumber(rect.left)}
      data-top={formatNumber(rect.top)}
      data-width={formatNumber(rect.width)}
      data-height={formatNumber(rect.height)}
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    />
  )
}

export function Minimap(props: MinimapProps) {
  const { nodes, viewport, viewportSize, onViewportChange } = props
  const containerRef = useRef<HTMLDivElement | null>(null)
  const layout = createMinimapLayout(nodes)
  const viewportRect = minimapViewportRect(layout, viewport, viewportSize)
  const pointerHandlers = useMinimapPointer({
    layout,
    viewport,
    viewportSize,
    containerRef,
    onViewportChange,
  })
  return (
    <div
      ref={containerRef}
      className={styles.minimap}
      data-testid="minimap"
      data-canvas-overlay=""
      aria-label="画布小地图"
      onPointerDown={pointerHandlers.onPointerDown}
      onPointerMove={pointerHandlers.onPointerMove}
      onPointerUp={pointerHandlers.onPointerUp}
      onPointerCancel={pointerHandlers.onPointerUp}
    >
      {nodes.map((node) => (
        <MinimapNodeRect key={node.id} node={node} layout={layout} />
      ))}
      <MinimapViewportBox rect={viewportRect} />
    </div>
  )
}

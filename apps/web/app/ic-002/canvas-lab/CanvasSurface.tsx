'use client'

import { useEffect, useState, type CSSProperties } from 'react'
import { CanvasNodeView } from './CanvasNodeView.tsx'
import { CanvasZoomControls } from './CanvasZoomControls.tsx'
import type { AlignmentGuides } from './alignment.ts'
import type { Bounds } from './geometry.ts'
import { Minimap } from './Minimap.tsx'
import { formatNumber } from './format.ts'
import {
  metadataString,
  type CanvasLabDocument,
  type CanvasLabNode,
  type CanvasLabViewport,
} from './model.ts'
import type { CanvasInteractions } from './use-canvas-interactions.ts'
import styles from './CanvasSurface.module.css'

export type CanvasSurfaceProps = {
  document: CanvasLabDocument
  selection: ReadonlySet<string>
  interactions: CanvasInteractions
  minimapOpen: boolean
  onToggleMinimap: () => void
  onViewportChange: (viewport: CanvasLabViewport) => void
  onZoomScale: (scale: number) => void
  onResetViewport: () => void
  onWheelZoom: (clientX: number, clientY: number, deltaY: number) => void
  shortcutsOpen: boolean
  onToggleShortcuts: () => void
}

type SurfaceSize = { width: number; height: number }

const ORDERED_TYPE: Record<CanvasLabNode['type'], number> = {
  group: 0,
  text: 1,
  audio: 1,
  image: 1,
  video: 1,
  config: 1,
}

function orderedNodes(nodes: readonly CanvasLabNode[]): CanvasLabNode[] {
  return [...nodes].sort((a, b) => ORDERED_TYPE[a.type] - ORDERED_TYPE[b.type])
}

function countGroupChildren(nodes: readonly CanvasLabNode[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const node of nodes) {
    const groupId = metadataString(node, 'groupId')
    if (groupId !== undefined) {
      counts.set(groupId, (counts.get(groupId) ?? 0) + 1)
    }
  }
  return counts
}

function GuideOverlay({ viewport, guides }: { viewport: CanvasLabViewport; guides: AlignmentGuides }) {
  const vertical = guides.vertical
  const horizontal = guides.horizontal
  return (
    <>
      {vertical === undefined ? null : (
        <div
          className={styles.guideVertical}
          data-testid="alignment-guide-vertical"
          data-coordinate={formatNumber(vertical)}
          style={{ left: vertical * viewport.k + viewport.x }}
        />
      )}
      {horizontal === undefined ? null : (
        <div
          className={styles.guideHorizontal}
          data-testid="alignment-guide-horizontal"
          data-coordinate={formatNumber(horizontal)}
          style={{ top: horizontal * viewport.k + viewport.y }}
        />
      )}
    </>
  )
}

function SelectionBoxOverlay({ box, viewport }: { box: Bounds | null; viewport: CanvasLabViewport }) {
  if (box === null) {
    return null
  }
  const style: CSSProperties = {
    left: box.left * viewport.k + viewport.x,
    top: box.top * viewport.k + viewport.y,
    width: (box.right - box.left) * viewport.k,
    height: (box.bottom - box.top) * viewport.k,
  }
  return <div className={styles.selectionBox} data-testid="selection-box" style={style} />
}

function useSurfaceObservers(
  interactions: CanvasInteractions,
  onWheelZoom: CanvasSurfaceProps['onWheelZoom'],
): SurfaceSize {
  const [size, setSize] = useState<SurfaceSize>({ width: 0, height: 0 })
  const { surfaceRef } = interactions
  useEffect(() => {
    const element = surfaceRef.current
    if (element === null) {
      return
    }
    const update = () => {
      const rect = element.getBoundingClientRect()
      setSize({ width: rect.width, height: rect.height })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [surfaceRef])
  useEffect(() => {
    const element = surfaceRef.current
    if (element === null) {
      return
    }
    const handleWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-canvas-overlay]') !== null) {
        return
      }
      event.preventDefault()
      onWheelZoom(event.clientX, event.clientY, event.deltaY)
    }
    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [onWheelZoom, surfaceRef])
  return size
}

export function CanvasSurface(props: CanvasSurfaceProps) {
  const { document, selection, interactions } = props
  const size = useSurfaceObservers(interactions, props.onWheelZoom)
  const groupCounts = countGroupChildren(document.nodes)
  const gridStyle: CSSProperties = {
    backgroundPosition: `${document.viewport.x}px ${document.viewport.y}px`,
    backgroundSize: `${24 * document.viewport.k}px ${24 * document.viewport.k}px`,
  }
  const viewportStyle: CSSProperties = {
    transform: `translate(${document.viewport.x}px, ${document.viewport.y}px) scale(${document.viewport.k})`,
  }
  return (
    <div
      ref={interactions.surfaceRef}
      className={styles.surface}
      data-testid="canvas-surface"
      data-tool={interactions.effectiveTool}
      style={{ cursor: interactions.effectiveTool === 'pan' ? 'grab' : 'default' }}
      onPointerDown={interactions.onSurfacePointerDown}
      onPointerMove={interactions.onSurfacePointerMove}
      onPointerUp={interactions.onSurfacePointerUp}
      onPointerCancel={interactions.onSurfacePointerCancel}
    >
      <div className={styles.grid} style={gridStyle} />
      <div className={styles.viewport} style={viewportStyle}>
        {orderedNodes(document.nodes).map((node) => (
          <CanvasNodeView
            key={node.id}
            node={node}
            selected={selection.has(node.id)}
            dropTarget={interactions.dropTargetGroupId === node.id}
            groupChildCount={groupCounts.get(node.id) ?? 0}
            onPointerDown={interactions.onNodePointerDown}
          />
        ))}
      </div>
      <GuideOverlay viewport={document.viewport} guides={interactions.alignmentGuides} />
      <SelectionBoxOverlay box={interactions.selectionBox} viewport={document.viewport} />
      {props.minimapOpen ? (
        <Minimap
          nodes={document.nodes}
          viewport={document.viewport}
          viewportSize={size}
          onViewportChange={props.onViewportChange}
        />
      ) : null}
      <CanvasZoomControls
        viewport={document.viewport}
        minimapOpen={props.minimapOpen}
        shortcutsOpen={props.shortcutsOpen}
        onToggleMinimap={props.onToggleMinimap}
        onToggleShortcuts={props.onToggleShortcuts}
        onZoomScale={props.onZoomScale}
        onResetViewport={props.onResetViewport}
      />
    </div>
  )
}

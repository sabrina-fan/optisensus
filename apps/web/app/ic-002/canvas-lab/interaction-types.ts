import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import type { AlignmentGuides } from './alignment.ts'
import type { NodeMoveStart } from './editing.ts'
import type { Bounds } from './geometry.ts'
import type { CanvasLabDocument, CanvasLabSnapshot, CanvasLabViewport, Point } from './model.ts'

export type CanvasTool = 'select' | 'pan'

export type CanvasInteractionOptions = {
  tool: CanvasTool
  spaceHeld: boolean
  getDocument: () => CanvasLabDocument
  getSelection: () => ReadonlySet<string>
  setSelection: (selection: ReadonlySet<string>) => void
  replaceDocument: (document: CanvasLabDocument) => void
  commitSnapshot: (previous: CanvasLabSnapshot, next: CanvasLabDocument) => void
}

export type CanvasInteractions = {
  surfaceRef: RefObject<HTMLDivElement | null>
  effectiveTool: CanvasTool
  selectionBox: Bounds | null
  alignmentGuides: AlignmentGuides
  dropTargetGroupId: string | null
  onNodePointerDown: (event: ReactPointerEvent<HTMLDivElement>, nodeId: string) => void
  onSurfacePointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
  onSurfacePointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void
  onSurfacePointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void
  onSurfacePointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void
}

export type DragInteraction = {
  kind: 'drag'
  pointerId: number
  startClient: Point
  viewport: CanvasLabViewport
  nodeIds: ReadonlySet<string>
  initial: NodeMoveStart[]
  initialDocument: CanvasLabDocument
  initialSnapshot: CanvasLabSnapshot
  hasMoved: boolean
}

export type PanInteraction = {
  kind: 'pan'
  pointerId: number
  startClient: Point
  initialViewport: CanvasLabViewport
  initialDocument: CanvasLabDocument
}

export type MarqueeInteraction = {
  kind: 'marquee'
  pointerId: number
  startClient: Point
  startWorld: Point
  viewport: CanvasLabViewport
  startSelection: ReadonlySet<string>
  previousSelection: ReadonlySet<string>
}

export type Interaction = DragInteraction | PanInteraction | MarqueeInteraction

export type DragPreview = {
  rawOffset: Point
  offset: Point
  guides: AlignmentGuides
  dropTargetGroupId: string | null
  previewDocument: CanvasLabDocument
}

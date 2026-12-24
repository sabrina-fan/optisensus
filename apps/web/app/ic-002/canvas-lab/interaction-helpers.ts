import type { PointerEvent as ReactPointerEvent } from 'react'
import { ALIGNMENT_SNAP_THRESHOLD, calculateAlignment, createAlignmentContext } from './alignment.ts'
import { applyNodeMove } from './editing.ts'
import { boundsFromPoints, type Bounds } from './geometry.ts'
import { expandDragIds, findGroupDropTarget } from './grouping.ts'
import { snapshotOf } from './history.ts'
import type {
  CanvasInteractionOptions,
  DragInteraction,
  DragPreview,
  MarqueeInteraction,
} from './interaction-types.ts'
import type { CanvasLabDocument } from './model.ts'
import type { InteractionStore } from './use-canvas-interaction-store.ts'
import { screenToWorld } from './viewport.ts'

function capturePointer(element: HTMLDivElement | null, pointerId: number): void {
  if (element !== null && !element.hasPointerCapture(pointerId)) {
    element.setPointerCapture(pointerId)
  }
}

export function releasePointer(element: HTMLDivElement | null, pointerId: number): void {
  if (element !== null && element.hasPointerCapture(pointerId)) {
    element.releasePointerCapture(pointerId)
  }
}

function nextNodePointerSelection(
  nodeId: string,
  event: ReactPointerEvent<HTMLDivElement>,
  options: CanvasInteractionOptions,
): ReadonlySet<string> | null {
  const current = options.getSelection()
  const additive = event.shiftKey || event.metaKey || event.ctrlKey
  if (!additive) {
    if (current.has(nodeId)) {
      return current
    }
    const next = new Set([nodeId])
    options.setSelection(next)
    return next
  }
  const next = new Set(current)
  if (next.has(nodeId)) {
    next.delete(nodeId)
  } else {
    next.add(nodeId)
  }
  options.setSelection(next)
  return next.has(nodeId) ? next : null
}

export function buildDragPreview(
  interaction: DragInteraction,
  clientX: number,
  clientY: number,
): DragPreview {
  const rawOffset = {
    x: (clientX - interaction.startClient.x) / interaction.viewport.k,
    y: (clientY - interaction.startClient.y) / interaction.viewport.k,
  }
  const context = createAlignmentContext(interaction.initialDocument.nodes, interaction.nodeIds)
  const alignment = calculateAlignment(context, rawOffset, ALIGNMENT_SNAP_THRESHOLD / interaction.viewport.k)
  const previewNodes = applyNodeMove(interaction.initialDocument.nodes, interaction.initial, alignment.offset)
  const dropTarget = findGroupDropTarget(interaction.nodeIds, previewNodes)
  return {
    rawOffset,
    offset: alignment.offset,
    guides: alignment.guides,
    dropTargetGroupId: dropTarget?.id ?? null,
    previewDocument: { ...interaction.initialDocument, nodes: previewNodes },
  }
}

export function marqueeBounds(interaction: MarqueeInteraction, clientX: number, clientY: number): Bounds {
  const current = {
    x: interaction.startWorld.x + (clientX - interaction.startClient.x) / interaction.viewport.k,
    y: interaction.startWorld.y + (clientY - interaction.startClient.y) / interaction.viewport.k,
  }
  return boundsFromPoints(interaction.startWorld, current)
}

export function startNodeDrag(
  store: InteractionStore,
  event: ReactPointerEvent<HTMLDivElement>,
  nodeId: string,
): void {
  if (event.button !== 0 || store.effectiveToolRef.current === 'pan') {
    return
  }
  const surface = store.surfaceRef.current
  if (surface === null) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  const owner = store.optionsRef.current
  const selection = nextNodePointerSelection(nodeId, event, owner)
  if (selection === null) {
    return
  }
  const doc = owner.getDocument()
  const movingIds = expandDragIds(doc.nodes, selection)
  const initial = doc.nodes
    .filter((node) => movingIds.has(node.id))
    .map((node) => ({ id: node.id, x: node.position.x, y: node.position.y }))
  store.interactionRef.current = {
    kind: 'drag',
    pointerId: event.pointerId,
    startClient: { x: event.clientX, y: event.clientY },
    viewport: doc.viewport,
    nodeIds: movingIds,
    initial,
    initialDocument: doc,
    initialSnapshot: snapshotOf(doc),
    hasMoved: false,
  }
  capturePointer(surface, event.pointerId)
}

export function startPan(
  store: InteractionStore,
  event: ReactPointerEvent<HTMLDivElement>,
  surface: HTMLDivElement,
  doc: CanvasLabDocument,
): void {
  event.preventDefault()
  store.interactionRef.current = {
    kind: 'pan',
    pointerId: event.pointerId,
    startClient: { x: event.clientX, y: event.clientY },
    initialViewport: doc.viewport,
    initialDocument: doc,
  }
  capturePointer(surface, event.pointerId)
  store.clearTransient()
}

export function startMarquee(
  store: InteractionStore,
  event: ReactPointerEvent<HTMLDivElement>,
  surface: HTMLDivElement,
  doc: CanvasLabDocument,
): void {
  event.preventDefault()
  const rect = surface.getBoundingClientRect()
  const startWorld = screenToWorld(doc.viewport, {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  })
  const owner = store.optionsRef.current
  const previousSelection = owner.getSelection()
  const startSelection = event.shiftKey ? new Set(previousSelection) : new Set<string>()
  if (!event.shiftKey) {
    owner.setSelection(new Set())
  }
  store.interactionRef.current = {
    kind: 'marquee',
    pointerId: event.pointerId,
    startClient: { x: event.clientX, y: event.clientY },
    startWorld,
    viewport: doc.viewport,
    startSelection,
    previousSelection,
  }
  capturePointer(surface, event.pointerId)
  store.setSelectionBox({ left: startWorld.x, top: startWorld.y, right: startWorld.x, bottom: startWorld.y })
}

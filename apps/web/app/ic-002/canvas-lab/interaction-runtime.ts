import type { PointerEvent as ReactPointerEvent } from 'react'
import { finishNodeMove } from './editing.ts'
import { nodesInBounds } from './geometry.ts'
import {
  buildDragPreview,
  marqueeBounds,
  releasePointer,
  startMarquee,
  startPan,
} from './interaction-helpers.ts'
import type {
  CanvasInteractionOptions,
  DragInteraction,
  Interaction,
  MarqueeInteraction,
  PanInteraction,
} from './interaction-types.ts'
import type { InteractionStore } from './use-canvas-interaction-store.ts'
import { panViewport } from './viewport.ts'

function isPanPointer(store: InteractionStore, event: ReactPointerEvent<HTMLDivElement>): boolean {
  if (event.button === 1) {
    return true
  }
  return event.button === 0 && store.effectiveToolRef.current === 'pan'
}

function isIgnoredMarqueePointer(event: ReactPointerEvent<HTMLDivElement>): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey) {
    return true
  }
  return (
    event.target instanceof Element &&
    event.target.closest('[data-canvas-node], [data-canvas-overlay]') !== null
  )
}

export function beginSurfacePointer(store: InteractionStore, event: ReactPointerEvent<HTMLDivElement>): void {
  const surface = store.surfaceRef.current
  if (surface === null) {
    return
  }
  const doc = store.optionsRef.current.getDocument()
  if (isPanPointer(store, event)) {
    startPan(store, event, surface, doc)
    return
  }
  if (isIgnoredMarqueePointer(event)) {
    return
  }
  startMarquee(store, event, surface, doc)
}

function updateDragMove(
  store: InteractionStore,
  interaction: DragInteraction,
  event: ReactPointerEvent<HTMLDivElement>,
): void {
  const preview = buildDragPreview(interaction, event.clientX, event.clientY)
  if (preview.rawOffset.x !== 0 || preview.rawOffset.y !== 0) {
    interaction.hasMoved = true
  }
  store.setAlignmentGuides(preview.guides)
  store.setDropTargetGroupId(preview.dropTargetGroupId)
  store.optionsRef.current.replaceDocument(preview.previewDocument)
}

function updatePanMove(
  store: InteractionStore,
  interaction: PanInteraction,
  event: ReactPointerEvent<HTMLDivElement>,
): void {
  const delta = {
    x: event.clientX - interaction.startClient.x,
    y: event.clientY - interaction.startClient.y,
  }
  store.optionsRef.current.replaceDocument({
    ...interaction.initialDocument,
    viewport: panViewport(interaction.initialViewport, delta),
  })
}

export function handleInteractionMove(
  store: InteractionStore,
  event: ReactPointerEvent<HTMLDivElement>,
): void {
  const interaction = store.interactionRef.current
  if (interaction === null || interaction.pointerId !== event.pointerId) {
    return
  }
  if (interaction.kind === 'drag') {
    updateDragMove(store, interaction, event)
    return
  }
  if (interaction.kind === 'pan') {
    updatePanMove(store, interaction, event)
    return
  }
  store.setSelectionBox(marqueeBounds(interaction, event.clientX, event.clientY))
}

function finalizeDrag(
  owner: CanvasInteractionOptions,
  interaction: DragInteraction,
  event: ReactPointerEvent<HTMLDivElement>,
  cancelled: boolean,
): void {
  if (cancelled) {
    owner.replaceDocument(interaction.initialDocument)
    return
  }
  if (!interaction.hasMoved) {
    return
  }
  const preview = buildDragPreview(interaction, event.clientX, event.clientY)
  const movedNodes = finishNodeMove({
    nodes: interaction.initialDocument.nodes,
    initial: interaction.initial,
    movedIds: interaction.nodeIds,
    offset: preview.offset,
  })
  owner.commitSnapshot(interaction.initialSnapshot, { ...interaction.initialDocument, nodes: movedNodes })
}

function finalizePan(owner: CanvasInteractionOptions, interaction: PanInteraction, cancelled: boolean): void {
  if (cancelled) {
    owner.replaceDocument(interaction.initialDocument)
  }
}

function finalizeMarquee(
  owner: CanvasInteractionOptions,
  interaction: MarqueeInteraction,
  event: ReactPointerEvent<HTMLDivElement>,
  cancelled: boolean,
): void {
  if (cancelled) {
    owner.setSelection(interaction.previousSelection)
    return
  }
  const bounds = marqueeBounds(interaction, event.clientX, event.clientY)
  const merged = new Set(interaction.startSelection)
  for (const id of nodesInBounds(owner.getDocument().nodes, bounds)) {
    merged.add(id)
  }
  owner.setSelection(merged)
}

function finalizeInteraction(
  interaction: Interaction,
  event: ReactPointerEvent<HTMLDivElement>,
  cancelled: boolean,
  owner: CanvasInteractionOptions,
): void {
  if (interaction.kind === 'drag') {
    finalizeDrag(owner, interaction, event, cancelled)
    return
  }
  if (interaction.kind === 'pan') {
    finalizePan(owner, interaction, cancelled)
    return
  }
  finalizeMarquee(owner, interaction, event, cancelled)
}

export function finishInteraction(
  store: InteractionStore,
  event: ReactPointerEvent<HTMLDivElement>,
  cancelled: boolean,
): void {
  const interaction = store.interactionRef.current
  if (interaction === null || interaction.pointerId !== event.pointerId) {
    return
  }
  store.interactionRef.current = null
  releasePointer(store.surfaceRef.current, event.pointerId)
  finalizeInteraction(interaction, event, cancelled, store.optionsRef.current)
  store.clearTransient()
}

import type { CanvasInteractionOptions, CanvasInteractions, CanvasTool } from './interaction-types.ts'
import { useCanvasInteractionHandlers } from './use-canvas-interaction-handlers.ts'
import { useCanvasInteractionStore } from './use-canvas-interaction-store.ts'

export type { CanvasInteractionOptions, CanvasInteractions, CanvasTool }

export function useCanvasInteractions(options: CanvasInteractionOptions): CanvasInteractions {
  const store = useCanvasInteractionStore(options)
  const handlers = useCanvasInteractionHandlers(store)
  return {
    surfaceRef: store.surfaceRef,
    effectiveTool: store.effectiveTool,
    selectionBox: store.selectionBox,
    alignmentGuides: store.alignmentGuides,
    dropTargetGroupId: store.dropTargetGroupId,
    ...handlers,
  }
}

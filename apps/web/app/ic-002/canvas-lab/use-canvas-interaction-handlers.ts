import { useCallback, useRef } from 'react'
import { startNodeDrag } from './interaction-helpers.ts'
import type { CanvasInteractions } from './interaction-types.ts'
import { beginSurfacePointer, finishInteraction, handleInteractionMove } from './interaction-runtime.ts'
import type { InteractionStore } from './use-canvas-interaction-store.ts'

export type CanvasInteractionHandlers = Pick<
  CanvasInteractions,
  | 'onNodePointerDown'
  | 'onSurfacePointerDown'
  | 'onSurfacePointerMove'
  | 'onSurfacePointerUp'
  | 'onSurfacePointerCancel'
>

export function useCanvasInteractionHandlers(store: InteractionStore): CanvasInteractionHandlers {
  const storeRef = useRef(store)
  storeRef.current = store
  const onNodePointerDown = useCallback(
    (event: Parameters<CanvasInteractions['onNodePointerDown']>[0], nodeId: string) =>
      startNodeDrag(storeRef.current, event, nodeId),
    [],
  )
  const onSurfacePointerDown = useCallback(
    (event: Parameters<CanvasInteractions['onSurfacePointerDown']>[0]) =>
      beginSurfacePointer(storeRef.current, event),
    [],
  )
  const onSurfacePointerMove = useCallback(
    (event: Parameters<CanvasInteractions['onSurfacePointerMove']>[0]) =>
      handleInteractionMove(storeRef.current, event),
    [],
  )
  const onSurfacePointerUp = useCallback(
    (event: Parameters<CanvasInteractions['onSurfacePointerUp']>[0]) =>
      finishInteraction(storeRef.current, event, false),
    [],
  )
  const onSurfacePointerCancel = useCallback(
    (event: Parameters<CanvasInteractions['onSurfacePointerCancel']>[0]) =>
      finishInteraction(storeRef.current, event, true),
    [],
  )
  return {
    onNodePointerDown,
    onSurfacePointerDown,
    onSurfacePointerMove,
    onSurfacePointerUp,
    onSurfacePointerCancel,
  }
}

import { useCallback, type RefObject } from 'react'
import type { CanvasLabDocument, CanvasLabViewport } from './model.ts'
import { resetCanvasViewport, wheelZoomViewport, zoomViewportAt } from './viewport.ts'

export type CanvasViewportOptions = {
  surfaceRef: RefObject<HTMLDivElement | null>
  getDocument: () => CanvasLabDocument
  replaceDocument: (next: CanvasLabDocument) => void
}

export type CanvasViewportActions = {
  handleViewportChange: (viewport: CanvasLabViewport) => void
  handleWheelZoom: (clientX: number, clientY: number, deltaY: number) => void
  handleZoomScale: (scale: number) => void
  handleResetViewport: () => void
}

function localPoint(surface: HTMLDivElement, clientX: number, clientY: number) {
  const rect = surface.getBoundingClientRect()
  return { x: clientX - rect.left, y: clientY - rect.top }
}

export function useCanvasViewportActions(options: CanvasViewportOptions): CanvasViewportActions {
  const { surfaceRef, getDocument, replaceDocument } = options

  const handleViewportChange = useCallback(
    (viewport: CanvasLabViewport) => {
      replaceDocument({ ...getDocument(), viewport })
    },
    [getDocument, replaceDocument],
  )

  const handleWheelZoom = useCallback(
    (clientX: number, clientY: number, deltaY: number) => {
      const surface = surfaceRef.current
      if (surface === null) {
        return
      }
      const current = getDocument()
      const anchor = localPoint(surface, clientX, clientY)
      replaceDocument({ ...current, viewport: wheelZoomViewport(current.viewport, anchor, deltaY) })
    },
    [getDocument, replaceDocument, surfaceRef],
  )

  const handleZoomScale = useCallback(
    (scale: number) => {
      const surface = surfaceRef.current
      if (surface === null) {
        return
      }
      const rect = surface.getBoundingClientRect()
      const current = getDocument()
      const anchor = { x: rect.width / 2, y: rect.height / 2 }
      replaceDocument({ ...current, viewport: zoomViewportAt(current.viewport, anchor, scale) })
    },
    [getDocument, replaceDocument, surfaceRef],
  )

  const handleResetViewport = useCallback(() => {
    replaceDocument({ ...getDocument(), viewport: resetCanvasViewport() })
  }, [getDocument, replaceDocument])

  return { handleViewportChange, handleWheelZoom, handleZoomScale, handleResetViewport }
}

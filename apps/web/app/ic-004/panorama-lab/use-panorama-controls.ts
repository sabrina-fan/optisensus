'use client'

import { useEffect, useRef, type PointerEvent, type RefObject } from 'react'
import { dragPanoramaView, zoomPanoramaView, type PanoramaView } from './panorama-view.ts'

type DragOrigin = {
  pointerX: number
  pointerY: number
  view: PanoramaView
  width: number
  height: number
}

export type PanoramaPointerHandlers = {
  onPointerDown: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerMove: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerUp: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerCancel: (event: PointerEvent<HTMLCanvasElement>) => void
}

export function usePanoramaControls(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  view: PanoramaView,
  onViewChange: (next: PanoramaView) => void,
): PanoramaPointerHandlers {
  const dragRef = useRef<DragOrigin | null>(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const changeRef = useRef(onViewChange)
  changeRef.current = onViewChange

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault()
      const delta = event.deltaY > 0 ? 5 : -5
      changeRef.current(zoomPanoramaView(viewRef.current, delta))
    }
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', handleWheel)
  }, [canvasRef])

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      view: viewRef.current,
      width: rect.width,
      height: rect.height,
    }
  }
  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current
    if (drag === null) return
    changeRef.current(
      dragPanoramaView(drag.view, event.clientX - drag.pointerX, event.clientY - drag.pointerY, {
        width: drag.width,
        height: drag.height,
      }),
    )
  }
  const finishDrag = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (dragRef.current === null) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: finishDrag,
    onPointerCancel: finishDrag,
  }
}

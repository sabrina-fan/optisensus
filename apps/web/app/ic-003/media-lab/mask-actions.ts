import type { PointerEvent as ReactPointerEvent } from 'react'
import {
  MAX_MASK_HISTORY,
  buildMarked,
  countCanvasPixels,
  drawStroke,
  naturalPointOnCanvas,
  readProbe,
} from './mask-drawing.ts'
import type { MaskContext } from './use-mask-controller.ts'

function syncHistory(context: MaskContext): void {
  context.setHistory({
    undo: context.undoRef.current.length,
    redo: context.redoRef.current.length,
  })
}

function resetWorkingState(context: MaskContext): void {
  context.undoRef.current = []
  context.redoRef.current = []
  context.setHistory({ undo: 0, redo: 0 })
  context.setPixelCount(0)
  context.setProbe(null)
  context.setMarked(null)
  context.setMessage('')
}

function pushUndo(context: MaskContext, canvasContext: CanvasRenderingContext2D): void {
  canvasContext.globalCompositeOperation = 'source-over'
  context.undoRef.current.push(
    canvasContext.getImageData(0, 0, canvasContext.canvas.width, canvasContext.canvas.height),
  )
  if (context.undoRef.current.length > MAX_MASK_HISTORY) context.undoRef.current.shift()
  context.redoRef.current = []
  syncHistory(context)
  context.setMarked(null)
}

export function maskImageLoad(context: MaskContext): void {
  const image = context.imageRef.current
  if (!image) return
  const size = { width: image.naturalWidth, height: image.naturalHeight }
  context.setImageSize(size)
  resetWorkingState(context)
  if (size.width === 0 || size.height === 0) context.setMessage('蒙版底图尺寸无效')
}

export function maskPointerDown(context: MaskContext, event: ReactPointerEvent<HTMLCanvasElement>): void {
  const canvas = context.canvasRef.current
  const canvasContext = canvas?.getContext('2d')
  if (!canvas || !canvasContext || event.button !== 0) return
  event.preventDefault()
  canvas.setPointerCapture(event.pointerId)
  const point = naturalPointOnCanvas(canvas, event.clientX, event.clientY)
  pushUndo(context, canvasContext)
  context.drawingRef.current = true
  context.lastPointRef.current = point
  drawStroke(canvasContext, point, point, context.mode, context.brushSize)
  context.setProbe(readProbe(canvasContext, point))
  context.setPixelCount(countCanvasPixels(canvas))
}

export function maskPointerMove(context: MaskContext, event: ReactPointerEvent<HTMLCanvasElement>): void {
  const canvas = context.canvasRef.current
  const canvasContext = canvas?.getContext('2d')
  if (!canvas || !canvasContext) return
  const point = naturalPointOnCanvas(canvas, event.clientX, event.clientY)
  context.setProbe(readProbe(canvasContext, point))
  if (!context.drawingRef.current) return
  const previous = context.lastPointRef.current ?? point
  drawStroke(canvasContext, previous, point, context.mode, context.brushSize)
  context.lastPointRef.current = point
  context.setPixelCount(countCanvasPixels(canvas))
}

export function maskPointerUp(context: MaskContext, event: ReactPointerEvent<HTMLCanvasElement>): void {
  if (!context.drawingRef.current) return
  context.drawingRef.current = false
  context.lastPointRef.current = null
  const canvas = context.canvasRef.current
  if (canvas?.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
  if (canvas) context.setPixelCount(countCanvasPixels(canvas))
}

function restoreSnapshot(context: MaskContext, snapshot: ImageData): void {
  const canvas = context.canvasRef.current
  const canvasContext = canvas?.getContext('2d')
  if (!canvas || !canvasContext) return
  canvasContext.globalCompositeOperation = 'source-over'
  canvasContext.putImageData(snapshot, 0, 0)
  context.setPixelCount(countCanvasPixels(canvas))
  context.setMarked(null)
}

export function maskUndo(context: MaskContext): void {
  const canvas = context.canvasRef.current
  const canvasContext = canvas?.getContext('2d')
  const snapshot = context.undoRef.current.pop()
  if (!canvas || !canvasContext || !snapshot) return
  context.redoRef.current.push(canvasContext.getImageData(0, 0, canvas.width, canvas.height))
  restoreSnapshot(context, snapshot)
  syncHistory(context)
}

export function maskRedo(context: MaskContext): void {
  const canvas = context.canvasRef.current
  const canvasContext = canvas?.getContext('2d')
  const snapshot = context.redoRef.current.pop()
  if (!canvas || !canvasContext || !snapshot) return
  context.undoRef.current.push(canvasContext.getImageData(0, 0, canvas.width, canvas.height))
  restoreSnapshot(context, snapshot)
  syncHistory(context)
}

export function maskReset(context: MaskContext): void {
  const canvas = context.canvasRef.current
  const canvasContext = canvas?.getContext('2d')
  if (!canvas || !canvasContext) return
  canvasContext.globalCompositeOperation = 'source-over'
  canvasContext.clearRect(0, 0, canvas.width, canvas.height)
  resetWorkingState(context)
}

export function maskMarked(context: MaskContext): void {
  const image = context.imageRef.current
  const canvas = context.canvasRef.current
  if (!image || !canvas) return
  const preview = buildMarked(image, canvas)
  if (!preview) {
    context.setMessage('合成预览生成失败')
    return
  }
  context.setMarked(preview)
  context.setMessage(`合成预览已生成：${preview.width} × ${preview.height} px`)
}

export function maskSwitchSource(context: MaskContext): void {
  context.setSource((previous) => (previous === 'primary' ? 'alt' : 'primary'))
  context.setImageSize(null)
  context.setZoom(1)
  context.drawingRef.current = false
  context.lastPointRef.current = null
  resetWorkingState(context)
}

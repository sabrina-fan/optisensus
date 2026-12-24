import { FIXTURES } from './document.ts'
import { maskPixelCount, toNaturalPoint } from './mask-math.ts'

export type MaskMode = 'paint' | 'erase'
export type ImageSource = 'primary' | 'alt'
export type MaskSize = { width: number; height: number }
export type Point = { x: number; y: number }
export type Probe = Point & { alpha: number }
export type MaskMarked = { url: string; width: number; height: number }

export const MAX_MASK_HISTORY = 20
export const PAINT_COLOR = 'rgba(37, 99, 235, 0.55)'

export const MASK_SOURCE_IMAGE: Record<ImageSource, string> = {
  primary: FIXTURES.image,
  alt: FIXTURES.imageAlt,
}

export const MASK_SOURCE_LABEL: Record<ImageSource, string> = {
  primary: 'mask-sample.png',
  alt: 'mask-sample-2.png',
}

export function clampBrushSize(value: number): number {
  return Math.max(2, Math.min(160, Math.round(value)))
}

export function configureBrush(context: CanvasRenderingContext2D, mode: MaskMode, size: number): void {
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.lineWidth = Math.max(2, size)
  if (mode === 'erase') {
    context.globalCompositeOperation = 'destination-out'
    context.strokeStyle = 'rgba(0, 0, 0, 1)'
  } else {
    context.globalCompositeOperation = 'source-over'
    context.strokeStyle = PAINT_COLOR
  }
}

export function drawStroke(
  context: CanvasRenderingContext2D,
  from: Point,
  to: Point,
  mode: MaskMode,
  size: number,
): void {
  configureBrush(context, mode, size)
  context.beginPath()
  context.moveTo(from.x, from.y)
  context.lineTo(to.x, to.y)
  context.stroke()
  context.globalCompositeOperation = 'source-over'
}

export function countCanvasPixels(canvas: HTMLCanvasElement): number {
  const context = canvas.getContext('2d')
  if (!context) return 0
  return maskPixelCount(context.getImageData(0, 0, canvas.width, canvas.height).data)
}

function clampPoint(point: Point, width: number, height: number): Point {
  return {
    x: Math.max(0, Math.min(width - 1, point.x)),
    y: Math.max(0, Math.min(height - 1, point.y)),
  }
}

export function naturalPointOnCanvas(canvas: HTMLCanvasElement, clientX: number, clientY: number): Point {
  const rect = canvas.getBoundingClientRect()
  return clampPoint(
    toNaturalPoint(rect, canvas.width, canvas.height, clientX, clientY),
    canvas.width,
    canvas.height,
  )
}

export function readProbe(context: CanvasRenderingContext2D, point: Point): Probe {
  const x = Math.max(0, Math.min(context.canvas.width - 1, Math.floor(point.x)))
  const y = Math.max(0, Math.min(context.canvas.height - 1, Math.floor(point.y)))
  const data = context.getImageData(x, y, 1, 1).data
  return { x, y, alpha: data[3] ?? 0 }
}

export function buildMarked(image: HTMLImageElement, mask: HTMLCanvasElement): MaskMarked | null {
  const width = mask.width
  const height = mask.height
  const output = document.createElement('canvas')
  output.width = width
  output.height = height
  const context = output.getContext('2d')
  if (!context) return null
  context.drawImage(image, 0, 0, width, height)
  context.drawImage(mask, 0, 0)
  context.strokeStyle = '#d63b2f'
  context.lineWidth = 2
  context.setLineDash([6, 4])
  context.strokeRect(1, 1, width - 2, height - 2)
  return { url: output.toDataURL('image/png'), width, height }
}

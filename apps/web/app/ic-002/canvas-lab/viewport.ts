import type { CanvasLabViewport, Point } from './model.ts'

export const MIN_CANVAS_SCALE = 0.05
export const MAX_CANVAS_SCALE = 5

function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) {
    return 1
  }
  return Math.min(MAX_CANVAS_SCALE, Math.max(MIN_CANVAS_SCALE, scale))
}

export function screenToWorld(viewport: CanvasLabViewport, point: Point): Point {
  return { x: (point.x - viewport.x) / viewport.k, y: (point.y - viewport.y) / viewport.k }
}

export function worldToScreen(viewport: CanvasLabViewport, point: Point): Point {
  return { x: point.x * viewport.k + viewport.x, y: point.y * viewport.k + viewport.y }
}

export function panViewport(viewport: CanvasLabViewport, delta: Point): CanvasLabViewport {
  return { x: viewport.x + delta.x, y: viewport.y + delta.y, k: viewport.k }
}

export function zoomViewportAt(
  viewport: CanvasLabViewport,
  anchor: Point,
  nextScale: number,
): CanvasLabViewport {
  const scale = clampScale(nextScale)
  const world = screenToWorld(viewport, anchor)
  return { x: anchor.x - world.x * scale, y: anchor.y - world.y * scale, k: scale }
}

export function wheelZoomViewport(
  viewport: CanvasLabViewport,
  anchor: Point,
  deltaY: number,
): CanvasLabViewport {
  const factor = Math.pow(1.1, -deltaY / 100)
  return zoomViewportAt(viewport, anchor, viewport.k * factor)
}

export function resetCanvasViewport(): CanvasLabViewport {
  return { x: 0, y: 0, k: 1 }
}

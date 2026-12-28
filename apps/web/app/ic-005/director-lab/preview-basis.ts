import { projectPoint, type CameraBasis } from './math.ts'
import type { DirectorCamera } from './model.ts'
const previews = new WeakMap<HTMLCanvasElement, CameraBasis>()
export function rememberPickingBasis(canvas: HTMLCanvasElement, basis: CameraBasis) {
  previews.set(canvas, basis)
}
export function pickingBasis(canvas: HTMLCanvasElement) {
  return previews.get(canvas)
}

// 机位在总览边缘外时留一个画外标记，绘制与点击使用同一位置。
export function cameraMarker(camera: DirectorCamera, basis: CameraBasis, width: number, height: number) {
  if (camera.markerHidden) return
  const p = projectPoint(camera.transform.position, basis, width, height)
  if (!p.visible) return
  const x = Math.max(20, Math.min(width - 20, p.x))
  const y = Math.max(22, Math.min(height - 20, p.y))
  return { x, y, outside: x !== p.x || y !== p.y }
}

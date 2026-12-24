import { createPixelBuffer, renderPanorama, type PixelBuffer } from './panorama-render.ts'
import type { PanoramaView } from './panorama-view.ts'

export function paintCanvas(canvas: HTMLCanvasElement, source: PixelBuffer, view: PanoramaView): void {
  const context = canvas.getContext('2d')
  if (context === null) return
  const target = createPixelBuffer(canvas.width, canvas.height)
  renderPanorama(source, view, target)
  const image = context.createImageData(target.width, target.height)
  image.data.set(target.data)
  context.putImageData(image, 0, 0)
}

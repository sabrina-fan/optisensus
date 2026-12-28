import type { CameraBasis } from './math.ts'
import type { DirectorPanorama } from './model.ts'
import type { PanoramaPixels } from './panorama-source.ts'

type Rgb = [number, number, number]
type Projection = {
  source: PanoramaPixels
  basis: CameraBasis
  panorama: DirectorPanorama
  width: number
  height: number
  focal: number
  offsetSquared: number
  fallback: Rgb
}

type DrawPanoramaInput = {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  source: PanoramaPixels
  basis: CameraBasis
  panorama: DirectorPanorama
  backgroundColor: string
}

function hexRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function projectPixel(projection: Projection, x: number, y: number): Rgb {
  const { source, basis, panorama, width, height, focal, offsetSquared, fallback } = projection
  const cameraY = (height / 2 - (y + 0.5)) / focal
  const cameraX = (x + 0.5 - width / 2) / focal
  let dx = basis.forward[0] + basis.right[0] * cameraX + basis.up[0] * cameraY
  let dy = basis.forward[1] + basis.right[1] * cameraX + basis.up[1] * cameraY
  let dz = basis.forward[2] + basis.right[2] * cameraX + basis.up[2] * cameraY
  const length = Math.hypot(dx, dy, dz)
  dx /= length
  dy /= length
  dz /= length
  const [ox, oy, oz] = basis.position
  const dot = ox * dx + oy * dy + oz * dz
  const radiusSquared = panorama.radius * panorama.radius
  if (offsetSquared >= radiusSquared && dot > 0) return fallback
  const discriminant = dot * dot - (offsetSquared - radiusSquared)
  if (discriminant < 0) return fallback
  const t = -dot + Math.sqrt(discriminant)
  const px = ox + dx * t
  const py = oy + dy * t
  const pz = oz + dz * t
  const longitude = (Math.atan2(px, -pz) * 180) / Math.PI + panorama.yaw
  const latitude = (Math.asin(Math.max(-1, Math.min(1, py / panorama.radius))) * 180) / Math.PI
  const wrapped = ((((longitude + 180) % 360) + 360) % 360) / 360
  const sx = Math.min(source.width - 1, Math.floor(wrapped * source.width))
  const sy = Math.min(source.height - 1, Math.max(0, Math.floor(((90 - latitude) / 180) * source.height)))
  const index = (sy * source.width + sx) * 4
  const alpha = (source.data[index + 3] ?? 255) / 255
  return [
    (source.data[index] ?? 0) * alpha + fallback[0] * (1 - alpha),
    (source.data[index + 1] ?? 0) * alpha + fallback[1] * (1 - alpha),
    (source.data[index + 2] ?? 0) * alpha + fallback[2] * (1 - alpha),
  ]
}

/** 将等距柱状全景图投影到场景球面。机位进入范围后，半径与偏移共同决定透视。 */
export function drawPanorama(input: DrawPanoramaInput): void {
  const { ctx, width, height, source, basis, panorama, backgroundColor } = input
  const projection: Projection = {
    source,
    basis,
    panorama,
    width,
    height,
    focal: height / 2 / Math.tan((basis.fov * Math.PI) / 360),
    offsetSquared: basis.position[0] ** 2 + basis.position[1] ** 2 + basis.position[2] ** 2,
    fallback: hexRgb(backgroundColor),
  }
  const image = ctx.createImageData(width, height)
  let offset = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue] = projectPixel(projection, x, y)
      image.data[offset++] = red
      image.data[offset++] = green
      image.data[offset++] = blue
      image.data[offset++] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
}

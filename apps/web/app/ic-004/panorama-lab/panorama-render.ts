import type { PanoramaView } from './panorama-view.ts'

export type PixelBuffer = { width: number; height: number; data: Uint8ClampedArray }
export type ViewVector = { x: number; y: number; z: number }
export type LonLat = { longitude: number; latitude: number }
export type Pixel = readonly [number, number, number, number]

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

export function createPixelBuffer(width: number, height: number): PixelBuffer {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

export function viewDirection(view: PanoramaView, u: number, v: number, aspect: number): ViewVector {
  const tanHalf = Math.tan(radians(view.fov) / 2)
  const rayX = u * 2 * aspect * tanHalf
  const rayY = -v * 2 * tanHalf
  const pitch = radians(view.pitch)
  const cosPitch = Math.cos(pitch)
  const sinPitch = Math.sin(pitch)
  const pitchedY = rayY * cosPitch + sinPitch
  const pitchedZ = -rayY * sinPitch + cosPitch
  const yaw = radians(view.yaw)
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  return {
    x: rayX * cosYaw + pitchedZ * sinYaw,
    y: pitchedY,
    z: -rayX * sinYaw + pitchedZ * cosYaw,
  }
}

export function vectorToLongitudeLatitude(vector: ViewVector): LonLat {
  const length = Math.hypot(vector.x, vector.y, vector.z)
  const longitude = (Math.atan2(vector.x, vector.z) * 180) / Math.PI
  const latitude = (Math.asin(length === 0 ? 0 : vector.y / length) * 180) / Math.PI
  return { longitude, latitude }
}

export function sampleSourcePixel(source: PixelBuffer, longitudeDeg: number, latitudeDeg: number): Pixel {
  const wrappedLon = (((longitudeDeg + 180) % 360) + 360) % 360
  const x = Math.min(source.width - 1, Math.floor((wrappedLon / 360) * source.width))
  const clampedLat = Math.max(-90, Math.min(90, latitudeDeg))
  const y = Math.min(source.height - 1, Math.max(0, Math.floor(((90 - clampedLat) / 180) * source.height)))
  const index = (y * source.width + x) * 4
  const data = source.data
  return [data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0, data[index + 3] ?? 0]
}

function paintPixel(
  source: PixelBuffer,
  target: PixelBuffer,
  view: PanoramaView,
  x: number,
  y: number,
): void {
  const aspect = target.width / target.height
  const u = (x + 0.5) / target.width - 0.5
  const v = (y + 0.5) / target.height - 0.5
  const direction = viewDirection(view, u, v, aspect)
  const { longitude, latitude } = vectorToLongitudeLatitude(direction)
  const pixel = sampleSourcePixel(source, longitude, latitude)
  const index = (y * target.width + x) * 4
  target.data[index] = pixel[0]
  target.data[index + 1] = pixel[1]
  target.data[index + 2] = pixel[2]
  target.data[index + 3] = pixel[3]
}

export function renderPanorama(source: PixelBuffer, view: PanoramaView, target: PixelBuffer): void {
  for (let y = 0; y < target.height; y += 1) {
    for (let x = 0; x < target.width; x += 1) {
      paintPixel(source, target, view, x, y)
    }
  }
}

import { cameraMarker, rememberPickingBasis } from './preview-basis.ts'
import { drawPanorama } from './panorama-backdrop.ts'
import type { PanoramaPixels } from './panorama-source.ts'
import { drawModels, type SceneRenderInput } from './draw-models.ts'
import type { Mesh } from './geometry.ts'
import {
  basisFromTransform,
  cameraBasis,
  clipPolygonNear,
  clipTriangleNear,
  dot3,
  normalize3,
  objectVertexToWorld,
  overviewBasis,
  projectPoint,
  projectSegment,
  sub3,
  triangleNormal,
} from './math.ts'
import type { DirectorAsset, DirectorProject } from './model.ts'

type Rgb = [number, number, number]

type DrawTriangle = {
  fill: string
  depth: number
  points: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
}

const LIGHT_DIRECTION = normalize3([-0.42, 0.78, 0.62])

function parseHex(hex: string): Rgb {
  const match = /^#([0-9a-fA-F]{6})$/u.exec(hex)
  if (!match) return [122, 162, 247]
  const value = Number.parseInt(match[1]!, 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function rgbText([red, green, blue]: Rgb, alpha = 1): string {
  const clamp = (value: number): number => Math.max(0, Math.min(255, Math.round(value)))
  if (alpha >= 1) return `rgb(${clamp(red)}, ${clamp(green)}, ${clamp(blue)})`
  return `rgba(${clamp(red)}, ${clamp(green)}, ${clamp(blue)}, ${alpha})`
}

function mixRgb(base: Rgb, target: Rgb, amount: number): Rgb {
  return [
    base[0] + (target[0] - base[0]) * amount,
    base[1] + (target[1] - base[1]) * amount,
    base[2] + (target[2] - base[2]) * amount,
  ]
}

function shadeHex(hex: string, intensity: number): string {
  const base = parseHex(hex)
  const lift = Math.max(0, intensity - 0.82) * 95
  return rgbText([base[0] * intensity + lift, base[1] * intensity + lift, base[2] * intensity + lift])
}

function drawBackdrop(ctx: CanvasRenderingContext2D, width: number, height: number, color: string): void {
  const base = parseHex(color)
  const glow = ctx.createLinearGradient(0, 0, 0, height)
  glow.addColorStop(0, rgbText(mixRgb(base, [86, 128, 182], 0.34)))
  glow.addColorStop(0.58, rgbText(base))
  glow.addColorStop(1, rgbText(mixRgb(base, [4, 7, 14], 0.55)))
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, width, height)
  const light = ctx.createRadialGradient(
    width * 0.74,
    height * 0.2,
    0,
    width * 0.74,
    height * 0.2,
    width * 0.42,
  )
  light.addColorStop(0, 'rgba(154, 196, 255, 0.24)')
  light.addColorStop(1, 'rgba(154, 196, 255, 0)')
  ctx.fillStyle = light
  ctx.fillRect(0, 0, width, height)
}

function drawArchiveBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  color: string,
): void {
  const base = parseHex(color)
  // 浏览器渐变抖动会让内嵌 PNG 超出画布 JSON 上限。按相同色标逐像素计算，保持原分辨率。
  const top = mixRgb(base, [86, 128, 182], 0.34)
  const bottom = mixRgb(base, [4, 7, 14], 0.55)
  const image = ctx.createImageData(width, height)
  const pixels = image.data
  let i = 0
  for (let y = 0; y < height; y++) {
    const t = (y + 0.5) / height
    const [r, g, b] = t < 0.58 ? mixRgb(top, base, t / 0.58) : mixRgb(base, bottom, (t - 0.58) / 0.42)
    const dy = y + 0.5 - height * 0.2
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - width * 0.74
      const light = 0.24 * Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / (width * 0.42))
      pixels[i++] = r + (154 - r) * light
      pixels[i++] = g + (196 - g) * light
      pixels[i++] = b + (255 - b) * light
      pixels[i++] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
}

function drawGrid(ctx: CanvasRenderingContext2D, input: SceneRenderInput): void {
  if (!input.project.scene.showGrid) return
  const y = input.project.scene.groundHeight
  const extent = 9
  ctx.lineWidth = 1
  for (let offset = -extent; offset <= extent; offset += 1) {
    const strong = offset === 0
    ctx.strokeStyle = strong ? 'rgba(156, 200, 255, 0.42)' : 'rgba(142, 180, 226, 0.18)'
    const alongX = projectSegment(
      [-extent, y, offset],
      [extent, y, offset],
      input.basis,
      input.width,
      input.height,
    )
    if (alongX) {
      ctx.beginPath()
      ctx.moveTo(alongX.ax, alongX.ay)
      ctx.lineTo(alongX.bx, alongX.by)
      ctx.stroke()
    }
    const alongZ = projectSegment(
      [offset, y, -extent],
      [offset, y, extent],
      input.basis,
      input.width,
      input.height,
    )
    if (!alongZ) continue
    ctx.beginPath()
    ctx.moveTo(alongZ.ax, alongZ.ay)
    ctx.lineTo(alongZ.bx, alongZ.by)
    ctx.stroke()
  }
}

function drawShadows(ctx: CanvasRenderingContext2D, input: SceneRenderInput): void {
  const ground = input.project.scene.groundHeight + 0.006
  for (const object of input.project.objects) {
    if (!object.visible) continue
    const asset = input.project.assets.find((entry) => entry.id === object.assetId)
    if (!asset || !input.meshes.has(asset.id)) continue
    const radius = 0.42 * Math.max(object.transform.scale[0], object.transform.scale[2])
    const samples: [number, number, number][] = []
    for (let index = 0; index < 16; index += 1) {
      const angle = (index / 16) * Math.PI * 2
      samples.push([
        object.transform.position[0] + Math.cos(angle) * radius,
        ground,
        object.transform.position[2] + Math.sin(angle) * radius * 0.72,
      ])
    }
    const clipped = clipPolygonNear(samples, input.basis)
    if (clipped.length < 3) continue
    ctx.beginPath()
    const first = projectPoint(clipped[0]!, input.basis, input.width, input.height)
    ctx.moveTo(first.x, first.y)
    for (let index = 1; index < clipped.length; index += 1) {
      const projected = projectPoint(clipped[index]!, input.basis, input.width, input.height)
      ctx.lineTo(projected.x, projected.y)
    }
    ctx.closePath()
    ctx.fillStyle = 'rgba(2, 6, 14, 0.34)'
    ctx.fill()
  }
}

function assetColor(object: DirectorProject['objects'][number], asset: DirectorAsset | undefined): string {
  return object.color ?? asset?.color ?? '#7aa2f7'
}

function collectObjectTriangles(
  object: DirectorProject['objects'][number],
  mesh: Mesh,
  color: string,
  input: SceneRenderInput,
  result: DrawTriangle[],
): void {
  const world = mesh.vertices.map((vertex) => objectVertexToWorld(vertex, object))
  for (const [ia, ib, ic] of mesh.triangles) {
    const wa = world[ia]
    const wb = world[ib]
    const wc = world[ic]
    if (!wa || !wb || !wc) continue
    for (const [a, b, c] of clipTriangleNear(wa, wb, wc, input.basis)) {
      const pa = projectPoint(a, input.basis, input.width, input.height)
      const pb = projectPoint(b, input.basis, input.width, input.height)
      const pc = projectPoint(c, input.basis, input.width, input.height)
      const normal = triangleNormal(a, b, c)
      const center: [number, number, number] = [
        (a[0] + b[0] + c[0]) / 3,
        (a[1] + b[1] + c[1]) / 3,
        (a[2] + b[2] + c[2]) / 3,
      ]
      const toCamera = sub3(input.basis.position, center)
      const facing = dot3(normal, toCamera) < 0 ? -1 : 1
      const lit = Math.max(0, dot3(normal, LIGHT_DIRECTION) * facing)
      const intensity = Math.min(1.16, 0.36 + lit * 0.66 + 0.06)
      result.push({
        fill: shadeHex(object.color ?? color, intensity),
        depth: (pa.depth + pb.depth + pc.depth) / 3,
        points: [
          { x: pa.x, y: pa.y },
          { x: pb.x, y: pb.y },
          { x: pc.x, y: pc.y },
        ],
      })
    }
  }
}

function collectTriangles(input: SceneRenderInput): DrawTriangle[] {
  const triangles: DrawTriangle[] = []
  for (const object of input.project.objects) {
    if (!object.visible) continue
    const asset = input.project.assets.find((entry) => entry.id === object.assetId)
    const mesh = asset ? input.meshes.get(asset.id) : undefined
    if (!asset || !mesh || mesh.scene) continue
    collectObjectTriangles(object, mesh, assetColor(object, asset), input, triangles)
  }
  triangles.sort((left, right) => right.depth - left.depth)
  return triangles
}

function drawTriangles(ctx: CanvasRenderingContext2D, triangles: readonly DrawTriangle[]): void {
  ctx.lineJoin = 'round'
  ctx.lineWidth = 0.7
  for (const triangle of triangles) {
    ctx.beginPath()
    ctx.moveTo(triangle.points[0].x, triangle.points[0].y)
    ctx.lineTo(triangle.points[1].x, triangle.points[1].y)
    ctx.lineTo(triangle.points[2].x, triangle.points[2].y)
    ctx.closePath()
    ctx.fillStyle = triangle.fill
    ctx.strokeStyle = triangle.fill
    ctx.fill()
    ctx.stroke()
  }
}

function drawOverviewMarkers(ctx: CanvasRenderingContext2D, input: SceneRenderInput): void {
  for (const camera of input.project.cameras) {
    const active = camera.id === input.project.activeCameraId
    const basis = basisFromTransform(camera.transform.position, camera.transform.rotation, camera.fov)
    const start = cameraMarker(camera, input.basis, input.width, input.height)
    if (!start) continue
    const tip: [number, number, number] = [
      camera.transform.position[0] + basis.forward[0] * 0.55,
      camera.transform.position[1] + basis.forward[1] * 0.55,
      camera.transform.position[2] + basis.forward[2] * 0.55,
    ]
    const end = projectPoint(tip, input.basis, input.width, input.height)
    ctx.strokeStyle = active ? '#7fe0ff' : 'rgba(219, 231, 245, 0.7)'
    ctx.fillStyle = active ? '#7fe0ff' : 'rgba(219, 231, 245, 0.78)'
    ctx.lineWidth = active ? 2.4 : 1.5
    ctx.beginPath()
    ctx.moveTo(start.x, start.y)
    if (!start.outside) ctx.lineTo(end.x, end.y)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(start.x, start.y, active ? 4.5 : 3.5, 0, Math.PI * 2)
    ctx.fill()
    markerLabel(ctx, start, camera.name, active, input.width)
  }
}

function markerLabel(
  ctx: CanvasRenderingContext2D,
  start: { x: number; y: number; outside: boolean },
  name: string,
  active: boolean,
  width: number,
) {
  ctx.font = '600 12px system-ui, sans-serif'
  const right = start.x > width / 2
  ctx.textAlign = right ? 'right' : 'left'
  ctx.fillText(
    [name, start.outside ? '画外' : '', active ? '当前' : ''].filter(Boolean).join(' · '),
    start.x + (right ? -8 : 8),
    start.y - 6,
  )
}

function drawGuides(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.save()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
  ctx.lineWidth = 1
  ctx.setLineDash([5, 5])
  for (const fraction of [1 / 3, 2 / 3]) {
    ctx.beginPath()
    ctx.moveTo(width * fraction, 0)
    ctx.lineTo(width * fraction, height)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, height * fraction)
    ctx.lineTo(width, height * fraction)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
  ctx.lineWidth = 1.6
  const arm = Math.min(width, height) * 0.04
  const margin = Math.min(width, height) * 0.045
  const corners: [number, number, number, number][] = [
    [margin, margin, 1, 1],
    [width - margin, margin, -1, 1],
    [margin, height - margin, 1, -1],
    [width - margin, height - margin, -1, -1],
  ]
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath()
    ctx.moveTo(x + arm * dx, y)
    ctx.lineTo(x, y)
    ctx.lineTo(x, y + arm * dy)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.moveTo(width / 2 - 7, height / 2)
  ctx.lineTo(width / 2 + 7, height / 2)
  ctx.moveTo(width / 2, height / 2 - 7)
  ctx.lineTo(width / 2, height / 2 + 7)
  ctx.stroke()
  ctx.restore()
}

export function renderScene(ctx: CanvasRenderingContext2D, input: SceneRenderInput): void {
  ctx.save()
  const backdrop = input.archive ? drawArchiveBackdrop : drawBackdrop
  const panorama = input.project.scene.panorama
  if (panorama && input.panorama) {
    drawPanorama({
      ctx,
      width: input.width,
      height: input.height,
      source: input.panorama,
      basis: input.basis,
      panorama,
      backgroundColor: input.project.scene.backgroundColor,
    })
  } else {
    backdrop(ctx, input.width, input.height, input.project.scene.backgroundColor)
  }
  if (input.overview || input.guides) drawGrid(ctx, input)
  drawShadows(ctx, input)
  drawTriangles(ctx, collectTriangles(input))
  drawModels(ctx, input)
  if (input.overview) drawOverviewMarkers(ctx, input)
  if (input.guides && input.thirds !== false && !input.overview) drawGuides(ctx, input.width, input.height)
  ctx.restore()
}

export function renderDirectorPreview(
  canvas: HTMLCanvasElement,
  input: {
    width: number
    height: number
    project: DirectorProject
    cameraId: string
    meshes: ReadonlyMap<string, Mesh>
    overview: boolean
    dragging?: boolean
    thirds?: boolean
    panorama?: PanoramaPixels | undefined
  },
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.width = input.width
  canvas.height = input.height
  const camera = input.project.cameras.find((entry) => entry.id === input.cameraId)
  const visible = input.project.objects.filter((object) => object.visible)
  const centerX =
    visible.length > 0
      ? visible.reduce((sum, object) => sum + object.transform.position[0], 0) / visible.length
      : 0
  const basis = input.overview ? overviewBasis([centerX, 0.95, 0]) : camera ? cameraBasis(camera) : null
  if (!basis) {
    ctx.fillStyle = '#0b1220'
    ctx.fillRect(0, 0, input.width, input.height)
    return
  }
  rememberPickingBasis(canvas, basis)
  renderScene(ctx, {
    width: input.width,
    height: input.height,
    project: input.project,
    basis,
    meshes: input.meshes,
    guides: !input.overview,
    thirds: input.thirds ?? true,
    overview: input.overview,
    dragging: input.dragging ?? false,
    ...(input.panorama ? { panorama: input.panorama } : {}),
  })
}

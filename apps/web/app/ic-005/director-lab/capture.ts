import { encodeCanvasPng } from './canvas-png.ts'
import type { Mesh } from './geometry.ts'
import { cameraBasis } from './math.ts'
import type { DirectorAsset, DirectorProject } from './model.ts'
import { renderScene } from './renderer.ts'
import type { PanoramaPixels } from './panorama-source.ts'

type RuntimeStatus = 'loading' | 'ready' | 'error' | 'missing'

export type RuntimeAsset = {
  status: RuntimeStatus
  version: number
  fingerprint: string
  sha256?: string
  mesh?: Mesh
  error?: string
}

export type RuntimeTable = Record<string, RuntimeAsset>
export type RuntimeMap = Readonly<RuntimeTable>

export type RenderedPng = {
  dataUrl: string
  bytes: number
  sha256: string
  width: number
  height: number
}

const PNG_PREFIX = 'data:image/png;base64,'
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const

export function assetFingerprint(asset: DirectorAsset): string {
  return [
    asset.source,
    asset.mimeType ?? '',
    asset.sourceRef ?? '',
    String(asset.version),
    asset.sha256 ?? '',
    String(asset.bytes ?? ''),
  ].join('|')
}

function unavailableReason(state: RuntimeAsset | undefined, label: string): string | null {
  if (!state || state.status === 'loading') return `模型加载中：${label}`
  if (state.status === 'missing') return `模型文件需重新导入：${label}`
  if (state.status === 'error') return `模型加载失败：${label}（${state.error ?? '未知错误'}）`
  return null
}

function assetReason(asset: DirectorAsset, state: RuntimeAsset | undefined): string | null {
  const label = `${asset.name} v${asset.version}`
  const unavailable = unavailableReason(state, label)
  if (unavailable || !state) return unavailable
  const mismatch =
    state.version !== asset.version ||
    state.fingerprint !== assetFingerprint(asset) ||
    (asset.sha256 !== undefined && state.sha256 !== asset.sha256)
  if (mismatch) return `模型版本不一致：${label}`
  return state.mesh ? null : `模型数据缺失：${label}`
}

export function captureBlockReason(
  project: DirectorProject,
  runtime: RuntimeMap,
  loadFailure: string | null,
): string | null {
  if (loadFailure !== null) return `模型加载失败：${loadFailure}；已阻止截图写回`
  if (!project.cameras.some((camera) => camera.id === project.activeCameraId)) return '未选择有效机位'
  for (const object of project.objects) {
    if (!object.visible) continue
    const asset = project.assets.find((entry) => entry.id === object.assetId)
    if (!asset) return `对象素材缺失：${object.name}`
    const reason = assetReason(asset, runtime[asset.id])
    if (reason) return reason
  }
  return null
}

export function runtimeMeshes(project: DirectorProject, runtime: RuntimeMap): Map<string, Mesh> {
  const meshes = new Map<string, Mesh>()
  for (const asset of project.assets) {
    const state = runtime[asset.id]
    if (!state || state.status !== 'ready' || !state.mesh) continue
    if (state.fingerprint !== assetFingerprint(asset)) continue
    meshes.set(asset.id, state.mesh)
  }
  return meshes
}

export function previewCanvasSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, 960 / width, 640 / height)
  return {
    width: Math.max(240, Math.round((width * scale) / 2) * 2),
    height: Math.max(160, Math.round((height * scale) / 2) * 2),
  }
}

async function sha256Hex(data: BufferSource): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('浏览器不支持 SHA-256 摘要')
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
}

function decodeBase64Png(dataUrl: string): Uint8Array<ArrayBuffer> {
  let binary: string
  try {
    binary = atob(dataUrl.slice(PNG_PREFIX.length))
  } catch {
    throw new Error('截图生成失败：PNG base64 编码无效')
  }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  if (bytes.length <= PNG_SIGNATURE.length) throw new Error('截图生成失败：PNG 数据为空')
  for (const [index, expected] of PNG_SIGNATURE.entries()) {
    if (bytes[index] !== expected) throw new Error('截图生成失败：PNG 签名无效')
  }
  return bytes
}

function verifyImageDecode(dataUrl: string, width: number, height: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      if (image.naturalWidth === width && image.naturalHeight === height) resolve()
      else reject(new Error(`截图解码尺寸不一致：${image.naturalWidth}×${image.naturalHeight}`))
    }
    image.onerror = () => reject(new Error('截图解码失败：PNG 无法读取'))
    image.src = dataUrl
  })
}

async function validatePngDataUrl(dataUrl: string, width: number, height: number): Promise<RenderedPng> {
  if (!dataUrl.startsWith(PNG_PREFIX)) throw new Error('截图生成失败：不是 PNG 图像')
  const bytes = decodeBase64Png(dataUrl)
  await verifyImageDecode(dataUrl, width, height)
  const sha256 = await sha256Hex(bytes)
  return { dataUrl, bytes: bytes.length, sha256, width, height }
}

export async function renderDirectorPng(input: {
  project: DirectorProject
  cameraId: string
  archive?: boolean
  width: number
  height: number
  meshes: ReadonlyMap<string, Mesh>
  panorama?: PanoramaPixels | undefined
}): Promise<RenderedPng> {
  const camera = input.project.cameras.find((entry) => entry.id === input.cameraId)
  if (!camera) throw new Error(`截图机位不存在：${input.cameraId}`)
  const canvas = document.createElement('canvas')
  canvas.width = input.width
  canvas.height = input.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('截图渲染失败：无法创建 2D 画布')
  renderScene(ctx, {
    width: input.width,
    height: input.height,
    project: input.project,
    basis: cameraBasis(camera),
    meshes: input.meshes,
    archive: input.archive === true,
    guides: false,
    overview: false,
    ...(input.panorama ? { panorama: input.panorama } : {}),
  })
  const dataUrl = await encodeCanvasPng(ctx)
  return validatePngDataUrl(dataUrl, input.width, input.height)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

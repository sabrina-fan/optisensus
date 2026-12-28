import type { DirectorPanorama, LabDocument, LabNode } from './model.ts'

export type PanoramaSourceContext = { workspaceId: string; canvasId: string; canvasVersion: number }
export type PanoramaPixels = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }

const MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
const MAX_BYTES = 512 * 1024
const MAX_PIXELS = 16_777_216

export type PanoramaCandidate = { id: string; name: string; mimeType: string }

function archivedMedia(document: LabDocument, node: LabNode) {
  const key = node.metadata.storageKey
  return typeof key === 'string' ? document.media.find((m) => m.storageKey === key) : undefined
}

export function panoramaCandidates(document: LabDocument): PanoramaCandidate[] {
  const directorId = document.directorId ?? 'director-1'
  const connected = new Set(document.edges.filter((e) => e.toNodeId === directorId).map((e) => e.fromNodeId))
  return document.nodes
    .filter((node) => connected.has(node.id) && ['panorama', 'image'].includes(node.type))
    .flatMap((node) => {
      const mimeType = archivedMedia(document, node)?.mimeType ?? node.metadata.mimeType
      if (typeof mimeType !== 'string' || !(MIME_TYPES as readonly string[]).includes(mimeType)) return []
      return [{ id: node.id, name: node.title, mimeType }]
    })
}

function previewUrl(context: PanoramaSourceContext, nodeId: string): string {
  return (
    '/api/ic/canvas/' +
    encodeURIComponent(context.workspaceId) +
    '/canvases/' +
    encodeURIComponent(context.canvasId) +
    '/media/preview?' +
    new URLSearchParams({ version: String(context.canvasVersion), nodeId }).toString()
  )
}

function embeddedBytes(url: unknown, mime: string) {
  const prefix = 'data:' + mime + ';base64,'
  if (typeof url !== 'string' || !url.startsWith(prefix)) throw new Error('全景图缺少可读取的来源')
  if (url.length - prefix.length > Math.ceil(MAX_BYTES / 3) * 4) throw new Error('全景背景须在 512 KB 内')
  const bytes = Uint8Array.from(atob(url.slice(prefix.length)), (char) => char.charCodeAt(0))
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('全景图大小无效')
  return bytes
}

async function readExact(body: ReadableStream<Uint8Array>, length: number) {
  const reader = body.getReader()
  const bytes = new Uint8Array(length)
  let offset = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      if (offset + chunk.value.length > bytes.length) throw new Error('归档全景图大小已变化')
      bytes.set(chunk.value, offset)
      offset += chunk.value.length
    }
  } finally {
    await reader.cancel()
  }
  if (offset !== bytes.length) throw new Error('归档全景图不完整')
  return bytes
}
function checkArchiveSize(size: number) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 32 * 1024 * 1024)
    throw new Error('归档全景图大小须在 32 MB 内')
}
async function readArchive(context: PanoramaSourceContext | undefined, node: LabNode, document: LabDocument) {
  const file = archivedMedia(document, node)
  if (!context || !file) throw new Error('归档全景图已失效，请从项目画布重新选择')
  checkArchiveSize(file.bytes)
  const response = await fetch(previewUrl(context, node.id), {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (response.status !== 200 || !response.body) throw new Error('全景图无权读取或来源已失效，请重新选择')
  if (response.headers.get('content-type')?.split(';')[0] !== file.mimeType)
    throw new Error('归档全景图格式已变化')
  const bytes = await readExact(response.body, file.bytes)
  if (file.sha256 && file.sha256 !== (await panoramaDigest(bytes))) throw new Error('归档全景图摘要不匹配')
  return bytes
}

export async function panoramaBytes(
  document: LabDocument,
  sourceNodeId: string,
  context?: PanoramaSourceContext,
) {
  const node = document.nodes.find((n) => n.id === sourceNodeId)
  if (!node) throw new Error('全景图已不存在，请重新选择')
  const candidate = panoramaCandidates(document).find((n) => n.id === sourceNodeId)
  if (!candidate) throw new Error('全景图连接已移除或格式不支持，请重新选择')
  const mimeType = candidate.mimeType as DirectorPanorama['mimeType']
  const archived = typeof node.metadata.storageKey === 'string'
  const bytes = archived
    ? await readArchive(context, node, document)
    : embeddedBytes(node.metadata.dataUrl, mimeType)
  if (node.metadata.bytes !== undefined && node.metadata.bytes !== bytes.length)
    throw new Error('全景图大小已变化')
  if (node.metadata.sha256 !== undefined && node.metadata.sha256 !== (await panoramaDigest(bytes)))
    throw new Error('全景图摘要不匹配')
  return { bytes, mimeType, name: node.title, archived }
}

export async function panoramaDigest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function checkImageFormat(bytes: Uint8Array, mimeType: string) {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))
  const match =
    mimeType === 'image/png'
      ? ascii(0, 8) === '\x89PNG\r\n\x1a\n'
      : mimeType === 'image/jpeg'
        ? ascii(0, 3) === '\xff\xd8\xff'
        : ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
  if (!match) throw new Error('全景图无法解码，请核对文件格式')
}
export async function decodePanorama(
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
): Promise<PanoramaPixels> {
  checkImageFormat(bytes, mimeType)
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }))
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('全景图无法解码，文件可能已损坏'))
      element.src = url
    })
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth > 8192 ||
      image.naturalHeight > 8192
    )
      throw new Error('全景背景单边不超过 8192 像素')
    if (image.naturalWidth * image.naturalHeight > MAX_PIXELS)
      throw new Error('全景背景像素数超出本机预览限制')
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('无法创建全景背景预览')
    ctx.drawImage(image, 0, 0)
    const result = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return { width: result.width, height: result.height, data: result.data }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function loadPanoramaPixels(
  document: LabDocument,
  panorama: DirectorPanorama,
  context?: PanoramaSourceContext,
): Promise<PanoramaPixels> {
  const source = await panoramaBytes(document, panorama.sourceNodeId, context)
  if (source.bytes.length !== panorama.bytes || source.archived !== Boolean(panorama.archived))
    throw new Error('全景图来源已变化，请重新选择')
  if (source.mimeType !== panorama.mimeType) throw new Error('全景图格式已变化，请重新选择')
  const digest = await panoramaDigest(source.bytes)
  if (digest !== panorama.sourceSha256) throw new Error('全景图内容已变化，请重新选择')
  return decodePanorama(source.bytes, source.mimeType)
}

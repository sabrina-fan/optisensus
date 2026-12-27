import { randomUUID } from 'node:crypto'
import { accessFail } from '../access-policy.js'
import type { CanvasService, CanvasRoute } from '../canvas-http.service.js'
import { createEmptyCanvasDocument, parseCanvasDocument } from '../canvas/document.ts'
import type { CanvasDocument, CanvasProject } from '../canvas/types.ts'
import { identifier, invalid, type Video } from './assets.ts'

type CanvasMedia = Video & { width: number; height: number; durationMs: number }
type VideoNode = {
  type: 'video'
  title: string
  metadata: Record<string, unknown>
  width: number
  height: number
  position: { x: number; y: number }
}

function fitted(media: CanvasMedia) {
  const scale = Math.min(350 / media.width, 470 / media.height)
  return {
    width: media.width * scale,
    height: media.height * scale,
    x: (350 - media.width * scale) / 2,
    y: (540 - media.height * scale) / 2,
  }
}

function videoNode(
  document: CanvasDocument,
  title: string,
  media: CanvasMedia,
  x: number,
  baseY: number,
): VideoNode {
  const storageKey = 'video:' + randomUUID()
  const { mimeType, byteSize: bytes, sha256, assetId, versionId, width, height, durationMs } = media
  document.media.push({ storageKey, path: 'media/' + sha256 + '.mp4', mimeType, bytes, sha256 })
  const size = fitted(media)
  return {
    type: 'video',
    title,
    width: size.width,
    height: size.height,
    position: { x: x + size.x, y: baseY + size.y },
    metadata: {
      status: 'success',
      storageKey,
      mimeType,
      bytes,
      naturalWidth: width,
      naturalHeight: height,
      durationMs,
      assetReference: { assetId, versionId },
    },
  }
}

function textNode(title: string, content: string, x: number, baseY: number) {
  return {
    title,
    type: 'text',
    metadata: { content, fontSize: 15, status: 'success' },
    width: 390,
    height: 444,
    position: { x, y: baseY + 48 },
  }
}

function append(
  document: CanvasDocument,
  body: Record<string, unknown>,
  source: CanvasMedia,
  result?: CanvasMedia,
) {
  const { timeline, transcript, prompt } = body
  if (
    typeof timeline !== 'string' ||
    typeof transcript !== 'string' ||
    typeof prompt !== 'string' ||
    !prompt.trim()
  )
    invalid()
  const baseY = document.nodes.length
    ? document.nodes.reduce((bottom, node) => Math.max(bottom, node.position.y + node.height + 48), 0)
    : 0
  const blocks: Array<Omit<VideoNode, 'metadata'> | ReturnType<typeof textNode>> = [
    videoNode(document, source.name, source, 0, baseY),
    textNode('原片拆解', [timeline, transcript].filter(Boolean).join('\n\n'), 406, baseY),
    textNode('复刻提示词', prompt, 858, baseY),
  ]
  if (result) blocks.push(videoNode(document, '复刻成片', result, 1310, baseY))
  const nodes = blocks.map((block) => ({
    ...block,
    id: randomUUID(),
    position: 'position' in block ? block.position : { x: 0, y: 0 },
  }))
  const edges = nodes
    .slice(1)
    .map((node, index) => ({ id: randomUUID(), fromNodeId: nodes[index]!.id, toNodeId: node.id }))
  return parseCanvasDocument({
    ...document,
    nodes: [...document.nodes, ...nodes],
    edges: [...document.edges, ...edges],
  })
}

export async function writeCanvas(
  service: CanvasService,
  route: CanvasRoute,
  body: Record<string, unknown>,
  source: CanvasMedia,
  result?: CanvasMedia,
) {
  if (!body.canvasId) {
    const document = append(createEmptyCanvasDocument(), body, source, result)
    return service.createCanvas(route, { name: '视频复刻 · ' + source.name, document })
  }
  const id = identifier(body.canvasId)
  const opened = await service.openCanvas(route, id)
  const { canvas } = opened.body as { canvas: CanvasProject }
  if (canvas.version !== body.expectedVersion)
    accessFail('CANVAS_VERSION_CONFLICT', '画布已更新，请重新选择画布', 409, 'canvas_version_conflict')
  const document = append(parseCanvasDocument(canvas.document), body, source, result)
  return service.saveCanvasDocument(route, id, { expectedVersion: canvas.version, document })
}

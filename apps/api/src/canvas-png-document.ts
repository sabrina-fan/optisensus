import { randomUUID } from 'node:crypto'
import { accessFail } from './access-policy.ts'
import type { ImportNewAssetInput } from './asset-store-import.ts'
import { parseCanvasDocument, type CanvasProject } from './canvas/index.ts'
import { previewCanvasMedia } from './canvas-archive-preview.ts'
import type { parseCanvasPng, PngItem } from './canvas-png-input.ts'
import { conflict, type PngContext } from './canvas-png-storage.ts'
import { resolveApiUploadLimits } from './upload-limits.ts'

export type PngRequest = Awaited<ReturnType<typeof parseCanvasPng>>

export async function authorizeSource(input: PngContext, current: CanvasProject, source: string | undefined) {
  if (!source) return
  const node = current.document.nodes.find((n) => n.id === source)
  if (!node || node.type !== 'image') return conflict()
  const { storageKey, dataUrl, assetReference } = node.metadata
  if (
    storageKey === undefined &&
    assetReference === undefined &&
    typeof dataUrl === 'string' &&
    /^data:image\/(png|jpeg|webp);base64,/u.test(dataUrl)
  )
    return
  const result = await previewCanvasMedia({
    ...input,
    assets: input.assetStore,
    open: async () => current,
    nodeId: source,
    version: current.version,
    range: 'bytes=0-11',
  })
  if (result.status !== 206) return conflict()
}

function addition(asset: ImportNewAssetInput, item: PngItem) {
  const { assetId, linkId, platformVersionId } = asset
  const storageKey = 'image:' + assetId
  const media = { storageKey, bytes: item.bytes.length, mimeType: 'image/png', sha256: item.sha256 }
  const assetReference = {
    assetId,
    versionLinkId: linkId,
    versionId: platformVersionId,
    referenceId: asset.references[0]!.referenceId,
  }
  const node = {
    id: item.nodeId,
    type: 'image',
    title: '画布图片',
    position: { x: item.x, y: item.y },
    width: 240,
    height: 160,
    metadata: { ...media, assetReference },
  }
  return { node, media: { ...media, path: 'images/' + assetId + '.png' } }
}

export function appendImages(current: CanvasProject, request: PngRequest, assets: ImportNewAssetInput[]) {
  const previous = current.document
  const added = assets.map((asset, i) => addition(asset, request.items[i]!))
  const edges = request.source
    ? added.map(({ node }) => ({ id: 'edge-' + randomUUID(), fromNodeId: request.source, toNodeId: node.id }))
    : []
  const document = parseCanvasDocument({
    ...previous,
    nodes: [...previous.nodes, ...added.map((a) => a.node)],
    media: [...previous.media, ...added.map((a) => a.media)],
    edges: [...previous.edges, ...edges],
  })
  if (
    Buffer.byteLength(JSON.stringify({ document, expectedVersion: current.version + 1 })) >
    resolveApiUploadLimits().canvasDocumentJson
  )
    accessFail('PAYLOAD_TOO_LARGE', '画布文档超过上限', 413, 'canvas_png_document')
  return document
}

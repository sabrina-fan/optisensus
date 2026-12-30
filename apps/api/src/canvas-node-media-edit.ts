import { CanvasError } from './canvas/errors.ts'
import type { CanvasDocument, CanvasMediaSummary, CanvasNode } from './canvas/types.ts'

export type BoundMedia = {
  ref: { assetId: string; versionId: string; versionLinkId: string; referenceId: string }
  media: CanvasMediaSummary
}

export function mediaFields({ ref, media }: BoundMedia) {
  const { storageKey, mimeType, bytes, sha256 } = media
  if (!sha256) throw new CanvasError('INVALID_CANVAS_INPUT', '缺少素材摘要')
  return { storageKey, mimeType, bytes, sha256, assetReference: ref }
}
const obsolete = [
  'content',
  'dataUrl',
  'storageKey',
  'assetReference',
  'sourceAssetReference',
  'sourceStorageKey',
  'naturalWidth',
  'naturalHeight',
  'durationMs',
  'videoEdit',
  'audioEdit',
  'mask',
  'maskDataUrl',
  'trimStart',
  'trimEnd',
  'waveform',
  'frameIndex',
  'timeSeconds',
  'derivedKind',
  'imageEdit',
  'generationInvocationId',
  'generationSnapshot',
  'generationOutputIndex',
  'generationUsageId',
  'generationTool',
  'mediaTurnKey',
  'taskId',
  'status',
  'sourceNodeIds',
  'importRequestId',
]

export function replaceable(doc: CanvasDocument, id: string, mime: string): CanvasNode {
  const node = doc.nodes.find((n) => n.id === id)
  if (!node || !['image', 'video', 'audio'].includes(node.type) || !mime.startsWith(node.type + '/'))
    throw new CanvasError('INVALID_CANVAS_INPUT', '请选择相同类型的素材，避免破坏已有连线')
  checkEdges(doc, node)
  return node
}
function checkEdges(doc: CanvasDocument, node: CanvasNode) {
  for (const edge of doc.edges) {
    if (edge.fromNodeId !== node.id) continue
    const target = doc.nodes.find((n) => n.id === edge.toNodeId)
    const port = target?.ports.find((p) => p.id === edge.toPortId && p.direction === 'input')
    if (!port || !['any', node.type].includes(port.mediaType))
      throw new CanvasError(
        'INVALID_CANVAS_INPUT',
        '与下游节点「' + (target?.title ?? edge.toNodeId) + '」不兼容，未替换',
      )
  }
}

export function replaceMedia(doc: CanvasDocument, id: string, bound: BoundMedia): CanvasDocument {
  const node = replaceable(doc, id, bound.media.mimeType)
  const metadata = { ...node.metadata }
  for (const field of obsolete) delete metadata[field]
  const next = { ...node, metadata: { ...metadata, ...mediaFields(bound) } }
  return { ...doc, nodes: doc.nodes.map((n) => (n === node ? next : n)), media: [...doc.media, bound.media] }
}

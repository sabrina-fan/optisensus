import { createHash, randomUUID } from 'node:crypto'
import { CanvasError } from './canvas/errors.ts'
import type { CanvasNode, CanvasDocument, CanvasJsonObject } from './canvas/types.ts'
import { mediaFields, type BoundMedia } from './canvas-node-media-edit.ts'

export type OutputOrder = {
  nodeId: string
  kind: 'image' | 'audio' | 'video'
  taskId: string
  sourceDigest: string
  snapshot: CanvasJsonObject
}

function conflict(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '来源节点冲突，任务产物已保留，请核对画布和原单')
}

export function sourceDigest(doc: CanvasDocument, id: string) {
  const source = doc.nodes.find((n) => n.id === id)
  if (!source) conflict()
  const configs = new Set(doc.nodes.filter((n) => n.type === 'config').map((n) => n.id))
  const targets = new Set([
    id,
    ...doc.edges.filter((e) => e.fromNodeId === id && configs.has(e.toNodeId)).map((e) => e.toNodeId),
  ])
  const edges = doc.edges.filter((e) => targets.has(e.toNodeId))
  const ids = new Set([...targets, ...edges.map((e) => e.fromNodeId)])
  const nodes = doc.nodes.filter((n) => ids.has(n.id))
  return createHash('sha256')
    .update(
      JSON.stringify([nodes, edges], (_key, value: unknown) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return value
        return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      }),
    )
    .digest('hex')
}

function spot(nodes: CanvasNode[], source: CanvasNode, width: number, height: number) {
  const x = source.position.x + source.width + 96
  let y = source.position.y
  for (const n of [...nodes].sort((a, b) => a.position.y - b.position.y)) {
    if (x + width <= n.position.x || x >= n.position.x + n.width || y + height <= n.position.y) continue
    y = Math.max(y, n.position.y + n.height + 36)
  }
  return { x, y }
}

export function appendOutputs(
  doc: CanvasDocument,
  order: OutputOrder,
  outputs: BoundMedia[],
): CanvasDocument {
  const { nodeId, kind, taskId, snapshot } = order
  const source = doc.nodes.find((n) => n.id === nodeId)
  if (!source || sourceDigest(doc, nodeId) !== order.sourceDigest) conflict()
  const port = outputPort(source, kind)
  const nodes = [...doc.nodes],
    edges = [...doc.edges],
    media = [...doc.media]
  const width = kind === 'image' ? 288 : 416
  const height = kind === 'image' ? 232 : kind === 'video' ? 300 : 144
  for (const [index, item] of outputs.entries()) {
    if (!item.media.mimeType.startsWith(kind + '/')) conflict()
    if (alreadyWritten(nodes, taskId, index, item)) continue
    const id = randomUUID()
    const name = { image: '图片', video: '视频', audio: '音频' }[kind]
    nodes.push({
      id,
      type: kind,
      title: name + '结果 ' + (index + 1),
      width,
      height,
      position: spot(nodes, source, width, height),
      ports: [
        { id: 'in', direction: 'input', mediaType: 'any' },
        { id: 'out', direction: 'output', mediaType: kind },
      ],
      metadata: {
        ...mediaFields(item),
        generationInvocationId: taskId,
        generationOutputIndex: index,
        generationSnapshot: snapshot,
        prompt: snapshot.prompt ?? '',
        sourceNodeIds: [nodeId],
        status: 'success',
      },
    })
    edges.push({ id: randomUUID(), fromNodeId: nodeId, fromPortId: port.id, toNodeId: id, toPortId: 'in' })
    media.push(item.media)
  }
  return { ...doc, nodes, edges, media }
}

function alreadyWritten(nodes: CanvasNode[], taskId: string, index: number, item: BoundMedia) {
  const prior = nodes.find(
    (n) => n.metadata.generationInvocationId === taskId && n.metadata.generationOutputIndex === index,
  )
  if (prior) {
    const ref = prior.metadata.assetReference
    if (
      !ref ||
      typeof ref !== 'object' ||
      Array.isArray(ref) ||
      ref.assetId !== item.ref.assetId ||
      ref.versionId !== item.ref.versionId
    )
      conflict()
    return true
  }
  return false
}

function outputPort(source: CanvasNode, kind: OutputOrder['kind']) {
  const port = source.ports.find(
    (p) => p.direction === 'output' && (p.mediaType === 'any' || p.mediaType === kind),
  )
  if (!port) conflict()
  return port
}

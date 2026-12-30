import { asRecord } from '../../../lib/identity-client.ts'
import type { CanvasNode } from '../../../lib/canvas-archive-types.ts'
import { settingsCopy } from './board-copy.ts'
import { connect, createNode, type Graph, type Snapshot } from './board-model.ts'

export function sourceAsset(source: CanvasNode) {
  const asset = asRecord(source.metadata.assetReference)
  return source.type === 'video' &&
    typeof asset?.assetId === 'string' &&
    asset.assetId &&
    typeof asset.versionId === 'string' &&
    asset.versionId
    ? asset
    : undefined
}

function position(nodes: CanvasNode[], node: CanvasNode) {
  const { y } = node.position
  let { x } = node.position
  for (const other of nodes.toSorted((a, b) => a.position.x - b.position.x)) {
    if (other.position.y >= y + node.height || other.position.y + other.height <= y) continue
    const right = other.position.x + other.width + 36
    if (other.position.x < x + node.width + 36 && right > x) x = right
  }
  return { x, y }
}

export function videoEdit(graph: Graph, source: CanvasNode): Snapshot {
  const asset = sourceAsset(source)
  const output = source.ports.find((p) => p.direction === 'output' && ['any', 'video'].includes(p.mediaType))
  if (!asset || !output) throw new Error('源视频缺少素材版本或输出端口')
  const child = settingsCopy(source)
  child.title = source.title.slice(0, 1980) + ' 编辑'
  child.position = position(graph.nodes, child)
  child.ports = createNode('video', child.position).ports
  const { storageKey } = source.metadata
  const videoEdit = { sourceNodeId: source.id, ...(storageKey ? { storageKey } : {}) }
  for (const key of ['storageKey', 'naturalWidth', 'naturalHeight', 'durationMs', 'mimeType', 'bytes']) {
    if (Object.hasOwn(source.metadata, key)) child.metadata[key] = source.metadata[key]
  }
  Object.assign(child.metadata, {
    assetReference: structuredClone(asset),
    videoEdit,
    prompt: '编辑视频 1 中的内容',
    status: 'success',
  })
  const nodes = [...graph.nodes, child]
  const link = connect({ nodes, edges: graph.edges }, source.id, child.id, output.id)
  return { nodes, edges: [...graph.edges, link], selection: [child.id] }
}

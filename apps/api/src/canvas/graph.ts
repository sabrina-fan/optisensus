import { validateDirectorNode } from './director-project.ts'
import { cloneJsonObject } from './json.ts'
import { validateNodePresentation } from './views.ts'
import { connectionViolation, validateNodeMedia, validateNodePorts } from './media.ts'
import type {
  CanvasEdge,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
  CanvasNodeType,
  CanvasPortDirection,
  CanvasPortMediaType,
} from './types.ts'
import {
  assertKeys,
  failDocument,
  finiteNumber,
  identifierValue,
  integerAtLeast,
  plainRecord,
  positiveFiniteNumber,
  stringValue,
} from './validate.ts'

const nodeTypes: readonly CanvasNodeType[] = [
  'text',
  'image',
  'audio',
  'video',
  'config',
  'group',
  'panorama',
  'director',
  'model',
]
const portDirections: readonly CanvasPortDirection[] = ['input', 'output']
const portMediaTypes: readonly CanvasPortMediaType[] = ['any', 'text', 'image', 'audio', 'video']

function nodeTypeValue(value: unknown): CanvasNodeType {
  if (typeof value === 'string' && (nodeTypes as readonly string[]).includes(value)) {
    return value as CanvasNodeType
  }
  return failDocument('画布节点类型不受支持')
}

function portDirectionValue(value: unknown): CanvasPortDirection {
  if (typeof value === 'string' && (portDirections as readonly string[]).includes(value)) {
    return value as CanvasPortDirection
  }
  return failDocument('节点端口方向无效')
}

function portMediaTypeValue(value: unknown): CanvasPortMediaType {
  if (typeof value === 'string' && (portMediaTypes as readonly string[]).includes(value)) {
    return value as CanvasPortMediaType
  }
  return failDocument('节点端口媒体类型无效')
}

function defaultPorts(): CanvasNodePort[] {
  return [
    { id: 'in', direction: 'input', mediaType: 'any' },
    { id: 'out', direction: 'output', mediaType: 'any' },
  ]
}

function parsePort(value: unknown): CanvasNodePort {
  const record = plainRecord(value, '节点端口', failDocument)
  assertKeys(record, ['id', 'direction', 'mediaType'], [], '节点端口', failDocument)
  return {
    id: identifierValue(record.id, '端口 ID', failDocument),
    direction: portDirectionValue(record.direction),
    mediaType: portMediaTypeValue(record.mediaType),
  }
}

function parsePorts(value: unknown): CanvasNodePort[] {
  if (!Array.isArray(value)) return failDocument('节点端口必须是数组')
  const ports: CanvasNodePort[] = []
  const ids = new Set<string>()
  for (const item of value) {
    const port = parsePort(item)
    if (ids.has(port.id)) failDocument(`节点端口 ID 重复：${port.id}`)
    ids.add(port.id)
    ports.push(port)
  }
  return ports
}

function parsePosition(value: unknown): { x: number; y: number } {
  const record = plainRecord(value, '节点位置', failDocument)
  assertKeys(record, ['x', 'y'], [], '节点位置', failDocument)
  return {
    x: finiteNumber(record.x, '节点横坐标', failDocument),
    y: finiteNumber(record.y, '节点纵坐标', failDocument),
  }
}

function parseNode(value: unknown): CanvasNode {
  const record = plainRecord(value, '画布节点', failDocument)
  assertKeys(
    record,
    ['id', 'type', 'title', 'position', 'width', 'height'],
    ['ports', 'metadata'],
    '画布节点',
    failDocument,
  )
  const ports = record.ports === undefined ? defaultPorts() : parsePorts(record.ports)
  const metadata: CanvasJsonObject =
    record.metadata === undefined ? {} : cloneJsonObject(record.metadata, failDocument)
  const node: CanvasNode = {
    id: identifierValue(record.id, '节点 ID', failDocument),
    type: nodeTypeValue(record.type),
    title: stringValue(record.title, '节点标题', failDocument, 2000),
    position: parsePosition(record.position),
    width: positiveFiniteNumber(record.width, '节点宽度', failDocument),
    height: positiveFiniteNumber(record.height, '节点高度', failDocument),
    ports,
    metadata,
  }
  validateNodePresentation(node)
  validateNodePorts(node)
  return node
}

function validateGroupReference(node: CanvasNode, byId: ReadonlyMap<string, CanvasNode>): void {
  const groupId = node.metadata.groupId
  if (groupId === undefined) return
  if (node.type === 'group') failDocument(`分组节点不能属于其他分组：${node.id}`)
  if (typeof groupId !== 'string' || byId.get(groupId)?.type !== 'group') {
    failDocument(`节点引用了不存在的分组：${node.id}`)
  }
}

function validateNodeReferences(
  nodes: CanvasNode[],
  mediaByKey: ReadonlyMap<string, CanvasMediaSummary>,
): void {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  for (const node of nodes) {
    validateNodeMedia(node, mediaByKey)
    validateGroupReference(node, byId)
    validateDirectorNode(node, mediaByKey)
  }
}

export function parseNodes(value: unknown, media: readonly CanvasMediaSummary[]): CanvasNode[] {
  if (!Array.isArray(value)) return failDocument('节点列表必须是数组')
  const nodes: CanvasNode[] = []
  const ids = new Set<string>()
  for (const item of value) {
    const node = parseNode(item)
    if (ids.has(node.id)) failDocument(`节点 ID 重复：${node.id}`)
    ids.add(node.id)
    nodes.push(node)
  }
  validateNodeReferences(nodes, new Map(media.map((entry) => [entry.storageKey, entry])))
  return nodes
}

function defaultPort(
  node: CanvasNode,
  direction: CanvasPortDirection,
  fallbackId: string,
): CanvasNodePort | null {
  const candidates = node.ports.filter((port) => port.direction === direction)
  const named = candidates.find((port) => port.id === fallbackId)
  if (named) return named
  return candidates.length === 1 ? (candidates[0] ?? null) : null
}

function resolvePortId(
  value: unknown,
  node: CanvasNode,
  direction: CanvasPortDirection,
  fallbackId: string,
): string {
  let portId: string
  if (value === undefined) {
    const port = defaultPort(node, direction, fallbackId)
    if (!port) return failDocument(`节点缺少可用端口：${node.id}`)
    portId = port.id
  } else {
    portId = identifierValue(value, '连线端口 ID', failDocument)
  }
  const port = node.ports.find((item) => item.id === portId)
  if (!port || port.direction !== direction) {
    failDocument(`连线端口不匹配：${node.id}/${portId}`)
  }
  return portId
}

function parseEdge(value: unknown, byId: ReadonlyMap<string, CanvasNode>): CanvasEdge {
  const record = plainRecord(value, '画布连线', failDocument)
  assertKeys(
    record,
    ['id', 'fromNodeId', 'toNodeId'],
    ['fromPortId', 'toPortId', 'referenceOrder'],
    '画布连线',
    failDocument,
  )
  const fromNodeId = identifierValue(record.fromNodeId, '连线起点', failDocument)
  const toNodeId = identifierValue(record.toNodeId, '连线终点', failDocument)
  const fromNode = byId.get(fromNodeId)
  if (!fromNode) failDocument(`连线起点不存在：${fromNodeId}`)
  const toNode = byId.get(toNodeId)
  if (!toNode) failDocument(`连线终点不存在：${toNodeId}`)
  const fromPortId = resolvePortId(record.fromPortId, fromNode, 'output', 'out')
  const toPortId = resolvePortId(record.toPortId, toNode, 'input', 'in')
  const fromPort = fromNode.ports.find((port) => port.id === fromPortId)
  const toPort = toNode.ports.find((port) => port.id === toPortId)
  if (!fromPort || !toPort) failDocument('连线端口不匹配')
  const violation = connectionViolation(fromNode, fromPort, toNode, toPort)
  if (violation) failDocument(`非法连线：${violation}`)
  const edge: CanvasEdge = {
    id: identifierValue(record.id, '连线 ID', failDocument),
    fromNodeId,
    fromPortId,
    toNodeId,
    toPortId,
  }
  if (record.referenceOrder !== undefined) {
    edge.referenceOrder = integerAtLeast(record.referenceOrder, '连线参考顺序', failDocument, 0)
  }
  return edge
}

export function parseEdges(value: unknown, nodes: readonly CanvasNode[]): CanvasEdge[] {
  if (!Array.isArray(value)) return failDocument('连线列表必须是数组')
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const edges: CanvasEdge[] = []
  const ids = new Set<string>()
  const pairs = new Set<string>()
  for (const item of value) {
    const edge = parseEdge(item, byId)
    if (ids.has(edge.id)) failDocument(`连线 ID 重复：${edge.id}`)
    const pairKey = `${edge.fromNodeId}\u0000${edge.toNodeId}`
    if (pairs.has(pairKey)) failDocument(`连线重复：${edge.fromNodeId} → ${edge.toNodeId}`)
    ids.add(edge.id)
    pairs.add(pairKey)
    edges.push(edge)
  }
  return edges
}

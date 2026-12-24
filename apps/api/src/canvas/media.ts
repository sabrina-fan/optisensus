import type {
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
  CanvasNodeType,
  CanvasPortMediaType,
} from './types.ts'
import { failDocument, mimeTypeValue } from './validate.ts'

export type CanvasMediaKind = 'text' | 'image' | 'audio' | 'video'

const mediaNodeTypes: Partial<Record<CanvasNodeType, CanvasMediaKind>> = {
  text: 'text',
  image: 'image',
  audio: 'audio',
  video: 'video',
}

const allowedPortTargets: Record<CanvasPortMediaType, readonly CanvasPortMediaType[]> = {
  any: ['text', 'image', 'audio', 'video'],
  text: ['text', 'image', 'audio', 'video'],
  image: ['image', 'video'],
  audio: ['audio'],
  video: ['video', 'audio', 'image'],
}

export function nodeMediaKind(type: CanvasNodeType): CanvasMediaKind | null {
  return mediaNodeTypes[type] ?? null
}

export function mimeMediaKind(mimeType: string): CanvasMediaKind | null {
  const major = mimeType.split('/')[0]?.toLowerCase()
  if (major === 'text' || major === 'image' || major === 'audio' || major === 'video') {
    return major
  }
  return null
}

export function validateNodePorts(node: CanvasNode): void {
  const kind = nodeMediaKind(node.type)
  if (kind === null) return
  for (const port of node.ports) {
    if (port.mediaType !== 'any' && port.mediaType !== kind) {
      failDocument(`节点端口媒体类型与节点不匹配：${node.id}/${port.id}`)
    }
  }
}

function validateMetadataMime(node: CanvasNode, kind: CanvasMediaKind | null): void {
  const metadataMime = node.metadata.mimeType
  if (metadataMime === undefined) return
  mimeTypeValue(metadataMime, '节点媒体类型', failDocument)
  if (kind !== null && mimeMediaKind(metadataMime as string) !== kind) {
    failDocument(`节点媒体类型与节点不匹配：${node.id}`)
  }
}

function validateDeclaredMimeConsistency(
  node: CanvasNode,
  entry: CanvasMediaSummary,
  mediaKind: CanvasMediaKind | null,
): void {
  const metadataMime = node.metadata.mimeType
  if (metadataMime === undefined || metadataMime === entry.mimeType) return
  if (mimeMediaKind(metadataMime as string) !== mediaKind) {
    failDocument(`节点媒体类型与媒体摘要不一致：${node.id}`)
  }
}

function validateMediaSummary(
  node: CanvasNode,
  kind: CanvasMediaKind | null,
  mediaByKey: ReadonlyMap<string, CanvasMediaSummary>,
): void {
  const storageKey = node.metadata.storageKey
  if (storageKey === undefined || storageKey === '') return
  if (typeof storageKey !== 'string' || !mediaByKey.has(storageKey)) {
    failDocument(`节点引用了不存在的媒体：${node.id}`)
  }
  const entry = mediaByKey.get(storageKey)!
  const mediaKind = mimeMediaKind(entry.mimeType)
  if (kind !== null && mediaKind !== kind) {
    failDocument(`节点媒体类型与媒体摘要不匹配：${node.id}`)
  }
  validateDeclaredMimeConsistency(node, entry, mediaKind)
}

export function validateNodeMedia(
  node: CanvasNode,
  mediaByKey: ReadonlyMap<string, CanvasMediaSummary>,
): void {
  const kind = nodeMediaKind(node.type)
  validateMetadataMime(node, kind)
  validateMediaSummary(node, kind, mediaByKey)
}

function portTypesCompatible(
  fromMediaType: CanvasPortMediaType,
  toMediaType: CanvasPortMediaType,
  fromNode: CanvasNode,
  toNode: CanvasNode,
): boolean {
  if (fromMediaType === 'any' || toMediaType === 'any') return true
  if (fromNode.type === 'config' || toNode.type === 'config') return true
  return allowedPortTargets[fromMediaType].includes(toMediaType)
}

export function connectionViolation(
  fromNode: CanvasNode,
  fromPort: CanvasNodePort,
  toNode: CanvasNode,
  toPort: CanvasNodePort,
): string | null {
  if (fromNode.id === toNode.id) return '节点不能连接到自身'
  if (fromNode.type === 'group' || toNode.type === 'group') return '分组节点不能连接'
  if (fromNode.type === 'config' && toNode.type === 'config') return '配置节点之间不能连接'
  if (!portTypesCompatible(fromPort.mediaType, toPort.mediaType, fromNode, toNode)) {
    return `端口媒体类型不兼容：${fromPort.mediaType} → ${toPort.mediaType}`
  }
  return null
}

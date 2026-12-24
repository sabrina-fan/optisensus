import type { LabDocument, LabNode, LabPort, LabPortMediaType } from './model.ts'

export type LabConnectionInput = {
  fromNodeId: string
  fromPortId?: string
  toNodeId: string
  toPortId?: string
}

export type ResolvedConnection =
  | { ok: true; fromNode: LabNode; fromPort: LabPort; toNode: LabNode; toPort: LabPort }
  | { ok: false; reason: string }

const ALLOWED_TARGETS: Record<LabPortMediaType, readonly LabPortMediaType[]> = {
  any: ['text', 'image', 'audio', 'video'],
  text: ['text', 'image', 'audio', 'video'],
  image: ['image', 'video'],
  audio: ['audio'],
  video: ['video', 'audio', 'image'],
}

function portTypesCompatible(
  fromMediaType: LabPortMediaType,
  toMediaType: LabPortMediaType,
  fromNode: LabNode,
  toNode: LabNode,
): boolean {
  if (fromMediaType === 'any' || toMediaType === 'any') return true
  if (fromNode.type === 'config' || toNode.type === 'config') return true
  return ALLOWED_TARGETS[fromMediaType].includes(toMediaType)
}

export function connectionViolation(
  fromNode: LabNode,
  fromPort: LabPort,
  toNode: LabNode,
  toPort: LabPort,
): string | null {
  if (fromNode.id === toNode.id) return '节点不能连接到自身'
  if (fromNode.type === 'group' || toNode.type === 'group') return '分组节点不能连接'
  if (fromNode.type === 'config' && toNode.type === 'config') return '配置节点之间不能连接'
  if (fromPort.direction !== 'output' || toPort.direction !== 'input') return '连线方向无效'
  if (!portTypesCompatible(fromPort.mediaType, toPort.mediaType, fromNode, toNode)) {
    return `端口媒体类型不兼容：${fromPort.mediaType} → ${toPort.mediaType}`
  }
  return null
}

function pickPort(node: LabNode, direction: 'input' | 'output', portId: string | undefined): LabPort | null {
  const candidates = node.ports.filter((port) => port.direction === direction)
  if (portId !== undefined) {
    return candidates.find((port) => port.id === portId) ?? null
  }
  const preferred = direction === 'output' ? 'out' : 'in'
  return candidates.find((port) => port.id === preferred) ?? (candidates.length === 1 ? candidates[0]! : null)
}

export function resolveConnection(doc: LabDocument, input: LabConnectionInput): ResolvedConnection {
  const fromNode = doc.nodes.find((node) => node.id === input.fromNodeId)
  if (!fromNode) return { ok: false, reason: `连线起点不存在：${input.fromNodeId}` }
  const toNode = doc.nodes.find((node) => node.id === input.toNodeId)
  if (!toNode) return { ok: false, reason: `连线终点不存在：${input.toNodeId}` }
  const fromPort = pickPort(fromNode, 'output', input.fromPortId)
  if (!fromPort) return { ok: false, reason: `节点缺少可用输出端口：${fromNode.id}` }
  const toPort = pickPort(toNode, 'input', input.toPortId)
  if (!toPort) return { ok: false, reason: `节点缺少可用输入端口：${toNode.id}` }
  const violation = connectionViolation(fromNode, fromPort, toNode, toPort)
  if (violation) return { ok: false, reason: violation }
  return { ok: true, fromNode, fromPort, toNode, toPort }
}

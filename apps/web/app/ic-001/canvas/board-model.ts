import type { CanvasDocument, CanvasNode, CanvasEdge } from '../../../lib/canvas-archive-types.ts'
import { calculateAlignment, type AlignmentContext } from '../../ic-002/canvas-lab/alignment.ts'
import { screenToWorld } from '../../ic-002/canvas-lab/viewport.ts'

export const kinds = {
  text: '文本',
  image: '图片',
  video: '视频',
  audio: '音频',
  panorama: '全景图',
  director: '导演台',
  config: '生成配置',
  group: '分组',
}
export type Kind = keyof typeof kinds
export type Point = CanvasNode['position']
export type View = CanvasDocument['viewport']
export type Graph = Pick<CanvasDocument, 'nodes' | 'edges'>
export type Snapshot = Graph & { selection: string[] }
const id = () => crypto.randomUUID()
function dimensions(type: Kind) {
  if (type === 'video') return { width: 416, height: 300 }
  if (type === 'audio') return { width: 416, height: 144 }
  if (type === 'image' || type === 'panorama') return { width: 288, height: 232 }
  return { width: 288, height: 168 }
}
export function createNode(type: Kind, position: Point): CanvasNode {
  return {
    id: id(),
    type,
    position,
    ...dimensions(type),
    title: kinds[type],
    metadata: {},
    ports:
      type === 'group'
        ? []
        : [
            { id: 'in', direction: 'input', mediaType: 'any' },
            { id: 'out', direction: 'output', mediaType: 'any' },
          ],
  }
}

export function bounds(nodes: CanvasNode[]) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const {
    position: { x, y },
    width,
    height,
  } of nodes) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + width)
    bottom = Math.max(bottom, y + height)
  }
  return { left, top, right, bottom }
}

function axes(nodes: CanvasNode[]) {
  const { left, top, right, bottom } = bounds(nodes)
  return { x: [left, (left + right) / 2, right], y: [top, (top + bottom) / 2, bottom] } as const
}

export function movement(nodes: CanvasNode[], selected: string[]) {
  const ids = new Set(selected)
  for (const node of nodes) if (ids.has(String(node.metadata.groupId))) ids.add(node.id)
  const context: AlignmentContext = {
    movingBounds: bounds(nodes.filter((n) => ids.has(n.id))),
    targets: nodes.filter((n) => !ids.has(n.id)).map((n) => axes([n])),
  }
  return (delta: Point, k: number) => {
    const { offset, guides } = calculateAlignment(context, { x: delta.x / k, y: delta.y / k }, 7 / k)
    return {
      guides,
      nodes: nodes.map((n) =>
        ids.has(n.id) ? { ...n, position: { x: n.position.x + offset.x, y: n.position.y + offset.y } } : n,
      ),
    }
  }
}

export function frame(nodes: CanvasNode[], size: Point): View {
  if (!nodes.length) return { x: 0, y: 0, k: 1 }
  const b = bounds(nodes)
  // Keep the leftmost input outside the controls, including its pointer target at 150%.
  const left = size.x <= 800 ? 82 : 100
  const right = 36
  const k = Math.max(
    0.05,
    Math.min(1.5, (size.x - left - right) / (b.right - b.left), (size.y - 152) / (b.bottom - b.top)),
  )
  return {
    x: (size.x + left - right - k * (b.left + b.right)) / 2,
    y: (size.y - k * (b.top + b.bottom)) / 2,
    k,
  }
}
export function freePoint(nodes: CanvasNode[], view: View, size: Point, type: Kind) {
  const { width, height } = dimensions(type)
  const start = screenToWorld(view, { x: Math.min(100, size.x * 0.22), y: 96 })
  const cols = Math.max(
    1,
    Math.floor(((size.x - Math.min(100, size.x * 0.22) - 24) / view.k + 54) / (width + 54)),
  )
  for (let i = 0; ; i++) {
    const x = start.x + (i % cols) * (width + 54),
      y = start.y + Math.floor(i / cols) * (height + 48)
    if (
      nodes.every(
        (n) =>
          x + width <= n.position.x ||
          x >= n.position.x + n.width ||
          y + height <= n.position.y ||
          y >= n.position.y + n.height,
      )
    )
      return { x, y }
  }
}

function ungroup(n: CanvasNode) {
  const metadata = { ...n.metadata }
  delete metadata.groupId
  return { ...n, metadata }
}
export function removeNodes(s: Snapshot): Snapshot {
  const ids = new Set(s.selection)
  return {
    nodes: s.nodes
      .filter((n) => !ids.has(n.id))
      .map((n) => (ids.has(String(n.metadata.groupId)) ? ungroup(n) : n)),
    edges: s.edges.filter((e) => !ids.has(e.fromNodeId) && !ids.has(e.toNodeId)),
    selection: [],
  }
}
export function groupNodes(s: Snapshot): Snapshot {
  const selected = s.nodes.filter((n) => s.selection.includes(n.id) && n.type !== 'group')
  if (!selected.length) return s
  const b = bounds(selected)
  const group = createNode('group', { x: b.left - 24, y: b.top - 44 })
  group.width = b.right - b.left + 48
  group.height = b.bottom - b.top + 68
  const nodes = s.nodes.map((n) =>
    selected.includes(n) ? { ...n, metadata: { ...n.metadata, groupId: group.id } } : n,
  )
  return { ...s, nodes: [group, ...nodes], selection: [group.id] }
}

function reaches(edges: CanvasEdge[], start: string, end: string) {
  const seen = new Set([start])
  for (const current of seen) {
    if (current === end) return true
    for (const edge of edges) if (edge.fromNodeId === current) seen.add(edge.toNodeId)
  }
  return false
}
const targets: Record<string, string[]> = {
  text: ['text', 'image', 'audio', 'video'],
  image: ['image', 'video'],
  video: ['video', 'image', 'audio'],
  audio: ['audio'],
}
function validPorts(a: CanvasNode, b: CanvasNode, from: string, to: string) {
  if ([a.type, b.type].includes('config') || [from, to].includes('any')) return true
  return targets[from]?.includes(to)
}
function connectionInput(source: CanvasNode, target: CanvasNode, fromPortId: string, toPortId?: string) {
  const output = source.ports.find((p) => p.id === fromPortId && p.direction === 'output')
  if (!output) throw new Error('请选择有效的输入和输出端口')
  const inputs = target.ports.filter((p) => p.direction === 'input')
  const compatible = (p: CanvasNode['ports'][number]) =>
    validPorts(source, target, output.mediaType, p.mediaType)
  const input =
    toPortId === undefined ? (inputs.find(compatible) ?? inputs[0]) : inputs.find((p) => p.id === toPortId)
  if (!input) throw new Error('请选择有效的输入和输出端口')
  if (!compatible(input)) throw new Error('节点媒体类型不兼容')
  return input
}
export function connect(
  graph: Graph,
  fromNodeId: string,
  toNodeId: string,
  fromPortId: string,
  toPortId?: string,
): CanvasEdge {
  const source = graph.nodes.find((n) => n.id === fromNodeId)
  const target = graph.nodes.find((n) => n.id === toNodeId)
  if (!source || !target) throw new Error('请选择有效的输入和输出端口')
  if (source.type === 'config' && target.type === 'config') throw new Error('配置节点之间不能连接')
  const input = connectionInput(source, target, fromPortId, toPortId)
  if (graph.edges.some((e) => e.fromNodeId === fromNodeId && e.toNodeId === toNodeId))
    throw new Error('节点已连接')
  if (reaches(graph.edges, toNodeId, fromNodeId)) throw new Error('不能连接自身或产生循环')
  return { id: id(), fromNodeId, toNodeId, fromPortId, toPortId: input.id }
}

export function portPoint(n: CanvasNode, portId: string) {
  const port = n.ports.find((p) => p.id === portId)
  const ports = n.ports.filter((p) => p.direction === port?.direction)
  const index = ports.findIndex((p) => p.id === portId)
  return {
    x: n.position.x + (port?.direction === 'output' ? n.width : 0),
    y: n.position.y + (n.height * (index + 1)) / (ports.length + 1),
  }
}

export function curve(a: Point, b: Point) {
  const bend = Math.max(45, Math.abs(b.x - a.x) * 0.45)
  return (
    'M' +
    a.x +
    ' ' +
    a.y +
    ' C' +
    (a.x + bend) +
    ' ' +
    a.y +
    ' ' +
    (b.x - bend) +
    ' ' +
    b.y +
    ' ' +
    b.x +
    ' ' +
    b.y
  )
}

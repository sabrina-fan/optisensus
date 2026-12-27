import { randomUUID } from 'node:crypto'
import type { CanvasNode } from '../canvas/index.js'
import { assistantFail } from './errors.js'
import { parseDeleteNodeArgs, parseGroupArgs, parsePrimaryScriptArgs } from './args.js'
import type { AssistantToolCall } from './types.js'
import {
  type Batch,
  allowedNodes,
  allowedEdges,
  requireNode,
  nodeSummary,
  parseGuard,
  pushOperation,
} from './graph-context.js'

function selectedNodes(context: Batch, call: AssistantToolCall) {
  if (!context.turn) return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '当前调用没有本轮选区')
  if (Object.keys(call.arguments).length)
    assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '选区不可由工具指定')
  const ids = new Set(context.turn.selectedNodeIds)
  return {
    nodes: allowedNodes(context)
      .filter((node) => ids.has(node.id))
      .map(nodeSummary),
  }
}

export function readGraphNodes(context: Batch, call: AssistantToolCall) {
  if (call.name === 'get_selected_nodes') return selectedNodes(context, call)
  const { id } = requireNode(context, parseDeleteNodeArgs(call.arguments).nodeId)
  const incoming = new Set<string>()
  const outgoing = new Set<string>()
  for (const edge of allowedEdges(context)) {
    if (edge.toNodeId === id) incoming.add(edge.fromNodeId)
    if (edge.fromNodeId === id) outgoing.add(edge.toNodeId)
  }
  const nodes = allowedNodes(context)
  const summaries = (ids: Set<string>) => nodes.filter((node) => ids.has(node.id)).map(nodeSummary)
  switch (call.name) {
    case 'get_upstream_nodes':
      return { nodes: summaries(incoming) }
    case 'get_downstream_nodes':
      return { nodes: summaries(outgoing) }
    case 'get_connected_nodes':
      return { upstream: summaries(incoming), downstream: summaries(outgoing) }
    default:
      return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '未支持的节点读取')
  }
}

function groupNode(members: CanvasNode[], title: string): CanvasNode {
  const pad = 24
  const x = Math.min(...members.map((node) => node.position.x)) - pad
  const y = Math.min(...members.map((node) => node.position.y)) - pad
  const width = Math.max(...members.map((node) => node.position.x + node.width)) + pad - x
  const height = Math.max(...members.map((node) => node.position.y + node.height)) + pad - y
  return {
    type: 'group',
    id: 'group-' + randomUUID(),
    position: { x, y },
    width,
    height,
    title,
    metadata: { status: 'idle' },
    ports: [],
  }
}

function createGroup(context: Batch, call: AssistantToolCall) {
  const args = parseGroupArgs(call.arguments)
  const members = args.nodeIds.map((id) => requireNode(context, id))
  if (members.some((node) => node.type === 'group' || node.metadata.groupId))
    assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', '不能嵌套分组或重复入组')
  const nodeIds = members.map((node) => node.id)
  const memberIds = new Set(nodeIds)
  const group = groupNode(members, args.title)
  const groupId = group.id
  const nodes = context.document.nodes.map((node) =>
    memberIds.has(node.id) ? { ...node, metadata: { ...node.metadata, groupId } } : node,
  )
  context.document = parseGuard({ ...context.document, nodes: [...nodes, group] })
  context.allowedNodeIds.add(groupId)
  pushOperation(
    context,
    call,
    {
      targetIds: [groupId, ...nodeIds],
      summary: '创建分组「' + args.title + '」，包含 ' + nodeIds.length + ' 个节点',
    },
    { proposed: true, groupId, nodeIds },
  )
}

export function textPlacement(nodes: CanvasNode[], sources: CanvasNode[], width: number, height: number) {
  const candidates = sources.length
    ? sources
    : nodes.filter(
        (n) =>
          !n.metadata.groupId &&
          !n.metadata.excludeUpstreamText &&
          !['group', 'config', 'director'].includes(n.type),
      )
  const right = [...candidates].sort((a, b) => b.position.x + b.width - a.position.x - a.width)[0]
  const start = right ? right.position.x + right.width + 96 : 0
  const top = right?.position.y ?? 0
  const gap = 72
  for (let slot = 0; slot < Math.max(30, (nodes.length + 1) * 6); slot++) {
    const x = start + (slot % 3) * (width + gap)
    const y = top + Math.floor(slot / 3) * (height + gap)
    const candidate = { x, y, width, height }
    if (!nodes.some((n) => overlaps(n, candidate, gap))) return { x, y }
  }
  return { x: start, y: Math.max(0, ...nodes.map((n) => n.position.y + n.height + gap)) }
}

function overlaps(
  node: CanvasNode,
  box: { x: number; y: number; width: number; height: number },
  gap: number,
) {
  const { x, y, width, height } = box
  const p = node.position
  return (
    x < p.x + node.width + gap &&
    p.x < x + width + gap &&
    y < p.y + node.height + gap &&
    p.y < y + height + gap
  )
}

export function textConnections(context: Batch, sourceNodeIds: string[], nodeId: string) {
  if (sourceNodeIds.length && !context.allowedTools.has('create_connection'))
    assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '来源连线需要创建连线授权')
  const sources = sourceNodeIds.map((id) => requireNode(context, id))
  const edges = sources.map((source) => ({
    id: 'edge-' + randomUUID(),
    fromNodeId: source.id,
    toNodeId: nodeId,
  }))
  return { sources, edges }
}

function createScript(context: Batch, call: AssistantToolCall) {
  const { content, title, projectTitle, sourceNodeIds } = parsePrimaryScriptArgs(call.arguments)
  const nodeId = 'text-' + randomUUID()
  const { sources, edges } = textConnections(context, sourceNodeIds, nodeId)
  const width = 550,
    height = 600
  const node: CanvasNode = {
    id: nodeId,
    title,
    type: 'text',
    width,
    height,
    position: textPlacement(allowedNodes(context), sources, width, height),
    ports: [
      { id: 'in', direction: 'input', mediaType: 'text' },
      { id: 'out', direction: 'output', mediaType: 'text' },
    ],
    metadata: { content, prompt: content, status: 'success', fontSize: 14 },
  }
  const current = context.document
  const suggest = context.turn?.canSuggestTitle && current.autoTitlePending && context.operations.length === 0
  context.document = parseGuard({
    ...current,
    nodes: [...current.nodes, node],
    edges: [...current.edges, ...edges],
  })
  context.allowedNodeIds.add(nodeId)
  pushOperation(
    context,
    call,
    {
      targetIds: [nodeId, ...sources.map((n) => n.id)],
      ...(suggest ? { suggestedProjectTitle: projectTitle } : {}),
      summary:
        '创建主剧本「' +
        title +
        '」，来源连线 ' +
        edges.length +
        ' 条' +
        (suggest ? '，建议项目名「' + projectTitle + '」' : ''),
    },
    {
      proposed: true,
      nodeId,
      node: nodeSummary(node),
      connectionIds: edges.map((edge) => edge.id),
      ...(suggest ? { suggestedProjectTitle: projectTitle } : {}),
    },
  )
}
export function writeGraphNode(context: Batch, call: AssistantToolCall) {
  if (call.name === 'create_group') return createGroup(context, call)
  if (call.name === 'create_primary_script_node') return createScript(context, call)
  return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '未支持的节点操作')
}

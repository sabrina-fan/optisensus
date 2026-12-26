import { randomUUID } from 'node:crypto'
import {
  CanvasError,
  deleteCanvasNodes,
  parseCanvasDocument,
  type CanvasDocument,
  type CanvasEdge,
  type CanvasNode,
} from '../canvas/index.ts'
import {
  parseArrangeNodesArgs,
  parseCreateConnectionArgs,
  parseCreateTextArgs,
  parseDeleteConnectionArgs,
  parseDeleteNodeArgs,
  parseQueryNodesArgs,
  parseUpdateNodeArgs,
  parseUpdateTextArgs,
  type ArrangeNodesArgs,
  type CreateConnectionArgs,
  type CreateTextArgs,
  type UpdateNodeArgs,
  type UpdateTextArgs,
} from './args.js'
import { assistantToolNamed, isAssistantToolName } from './catalog.js'
import { assertChangeWithinAllowedNodes } from './diff.js'
import { AssistantError, assistantFail } from './errors.js'
import { arrangePositions } from './layout.js'
import type { AssistantOperation, AssistantToolCall, AssistantToolContext } from './types.js'

type ArgsRecord = Record<string, unknown>

const MAX_CALLS = 16

function contextError(error: unknown): never {
  if (error instanceof CanvasError) {
    return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', `操作会生成非法画布结构：${error.message}`)
  }
  throw error
}

function parseGuard(document: unknown): CanvasDocument {
  try {
    return parseCanvasDocument(document)
  } catch (error) {
    contextError(error)
  }
}

function requireNode(context: AssistantToolContext, nodeId: string): CanvasNode {
  if (!context.allowedNodeIds.has(nodeId)) {
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', `节点不在授权范围：${nodeId}`)
  }
  const node = context.document.nodes.find((item) => item.id === nodeId)
  if (!node) return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', `节点不存在：${nodeId}`)
  return node
}

function requireAllowed(context: AssistantToolContext, nodeId: string): void {
  if (!context.allowedNodeIds.has(nodeId)) {
    assistantFail('ASSISTANT_TARGET_FORBIDDEN', `节点不在授权范围：${nodeId}`)
  }
}

function nodeSummary(node: CanvasNode) {
  return { id: node.id, type: node.type, title: node.title, position: node.position }
}

function allowedNodes(context: AssistantToolContext): CanvasNode[] {
  return context.document.nodes.filter((node) => context.allowedNodeIds.has(node.id))
}

function allowedEdges(context: AssistantToolContext): CanvasEdge[] {
  return context.document.edges.filter(
    (edge) => context.allowedNodeIds.has(edge.fromNodeId) && context.allowedNodeIds.has(edge.toNodeId),
  )
}

function summaryOf(context: AssistantToolContext): ArgsRecord {
  const nodes = allowedNodes(context)
  const edges = allowedEdges(context)
  return {
    canvasId: context.canvasId,
    version: context.version,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    mediaCount: context.document.media.length,
    nodes: nodes.map(nodeSummary),
    edges: edges.map((edge) => ({ id: edge.id, fromNodeId: edge.fromNodeId, toNodeId: edge.toNodeId })),
  }
}

function queryNodes(context: AssistantToolContext, args: { type?: string; keyword?: string }): ArgsRecord {
  const keyword = args.keyword?.toLowerCase()
  const nodes = allowedNodes(context).filter((node) => {
    if (args.type !== undefined && node.type !== args.type) return false
    if (keyword === undefined) return true
    const content = typeof node.metadata.content === 'string' ? node.metadata.content : ''
    return node.title.toLowerCase().includes(keyword) || content.toLowerCase().includes(keyword)
  })
  return { total: nodes.length, nodes: nodes.map(nodeSummary) }
}

function getNode(context: AssistantToolContext, raw: unknown): ArgsRecord {
  const { nodeId } = parseDeleteNodeArgs(raw)
  const node = requireNode(context, nodeId)
  return { node }
}

function pushOperation(
  context: AssistantToolContext,
  call: AssistantToolCall,
  operation: Omit<AssistantOperation, 'tool' | 'kind'>,
  result: ArgsRecord,
): void {
  context.operations.push({ tool: call.name, kind: 'write', ...operation })
  context.toolResults.push({ callId: call.id, name: call.name, kind: 'write', result })
}

function writeTextNode(context: AssistantToolContext, call: AssistantToolCall, args: CreateTextArgs): void {
  const id = `text-${randomUUID()}`
  const node: CanvasNode = {
    id,
    type: 'text',
    title: args.title,
    position: args.position,
    width: args.width ?? 340,
    height: args.height ?? 240,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'text' },
      { id: 'out', direction: 'output', mediaType: 'text' },
    ],
    metadata: { content: args.content, status: 'success', fontSize: 14 },
  }
  context.document = parseGuard({ ...context.document, nodes: [...context.document.nodes, node] })
  context.allowedNodeIds.add(id)
  pushOperation(
    context,
    call,
    { targetIds: [id], summary: `创建文本节点「${args.title.slice(0, 40)}」` },
    { proposed: true, nodeId: id, title: args.title },
  )
}

function updateTextNode(context: AssistantToolContext, call: AssistantToolCall, args: UpdateTextArgs): void {
  const node = requireNode(context, args.nodeId)
  if (node.type !== 'text') return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', '目标不是文本节点')
  const next: CanvasNode = {
    ...node,
    ...(args.title === undefined ? {} : { title: args.title }),
    metadata: {
      ...node.metadata,
      ...(args.content === undefined ? {} : { content: args.content }),
    },
  }
  const nodes = context.document.nodes.map((item) => (item.id === node.id ? next : item))
  context.document = parseGuard({ ...context.document, nodes })
  pushOperation(
    context,
    call,
    { targetIds: [node.id], summary: `更新文本节点「${next.title.slice(0, 40)}」` },
    { proposed: true, nodeId: node.id, title: next.title },
  )
}

function updateNode(context: AssistantToolContext, call: AssistantToolCall, args: UpdateNodeArgs): void {
  const node = requireNode(context, args.nodeId)
  const next: CanvasNode = {
    ...node,
    ...(args.title === undefined ? {} : { title: args.title }),
    ...(args.position === undefined ? {} : { position: args.position }),
    ...(args.width === undefined ? {} : { width: args.width }),
    ...(args.height === undefined ? {} : { height: args.height }),
  }
  const nodes = context.document.nodes.map((item) => (item.id === node.id ? next : item))
  context.document = parseGuard({ ...context.document, nodes })
  pushOperation(
    context,
    call,
    { targetIds: [node.id], summary: `更新节点「${next.title.slice(0, 40)}」` },
    { proposed: true, nodeId: node.id },
  )
}

function deleteNode(context: AssistantToolContext, call: AssistantToolCall, raw: unknown): void {
  const { nodeId } = parseDeleteNodeArgs(raw)
  const node = requireNode(context, nodeId)
  try {
    const result = deleteCanvasNodes(context.document, [nodeId])
    context.document = result.document
    pushOperation(
      context,
      call,
      { targetIds: [nodeId], summary: `删除节点「${node.title.slice(0, 40)}」` },
      { proposed: true, nodeId, deletedEdgeIds: result.deletedEdgeIds },
    )
  } catch (error) {
    contextError(error)
  }
}

function createConnection(
  context: AssistantToolContext,
  call: AssistantToolCall,
  args: CreateConnectionArgs,
): void {
  requireAllowed(context, args.fromNodeId)
  requireAllowed(context, args.toNodeId)
  const id = `edge-${randomUUID()}`
  const edge: Record<string, unknown> = {
    id,
    fromNodeId: args.fromNodeId,
    toNodeId: args.toNodeId,
    ...(args.fromPortId === undefined ? {} : { fromPortId: args.fromPortId }),
    ...(args.toPortId === undefined ? {} : { toPortId: args.toPortId }),
  }
  const document = parseGuard({ ...context.document, edges: [...context.document.edges, edge] })
  context.document = document
  const from = document.nodes.find((node) => node.id === args.fromNodeId)
  const to = document.nodes.find((node) => node.id === args.toNodeId)
  pushOperation(
    context,
    call,
    {
      targetIds: [args.fromNodeId, args.toNodeId],
      summary: `连接「${from?.title.slice(0, 24) ?? args.fromNodeId}」→「${to?.title.slice(0, 24) ?? args.toNodeId}」`,
    },
    { proposed: true, connectionId: id },
  )
}

function deleteConnection(context: AssistantToolContext, call: AssistantToolCall, raw: unknown): void {
  const { connectionId } = parseDeleteConnectionArgs(raw)
  const edge = context.document.edges.find((item) => item.id === connectionId)
  if (!edge) return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', `连线不存在：${connectionId}`)
  requireAllowed(context, edge.fromNodeId)
  requireAllowed(context, edge.toNodeId)
  const edges = context.document.edges.filter((item) => item.id !== connectionId)
  context.document = parseGuard({ ...context.document, edges })
  pushOperation(
    context,
    call,
    { targetIds: [connectionId], summary: `删除连线 ${connectionId.slice(0, 40)}` },
    { proposed: true, connectionId },
  )
}

function arrangeNodes(context: AssistantToolContext, call: AssistantToolCall, args: ArrangeNodesArgs): void {
  const explicit = args.nodeIds === undefined ? undefined : args.nodeIds
  if (explicit === undefined) {
    const targets = allowedNodes(context)
    const positions = arrangePositions(targets, args.columns)
    const nodes = context.document.nodes.map((node) => {
      const position = positions.get(node.id)
      return position === undefined ? node : { ...node, position }
    })
    context.document = parseGuard({ ...context.document, nodes })
    pushOperation(
      context,
      call,
      { targetIds: targets.map((node) => node.id), summary: `整理 ${targets.length} 个节点` },
      { proposed: true, nodeIds: targets.map((node) => node.id) },
    )
    return
  }
  const targets = explicit.map((nodeId) => requireNode(context, nodeId))
  const positions = arrangePositions(targets, args.columns)
  const nodes = context.document.nodes.map((node) => {
    const position = positions.get(node.id)
    return position === undefined ? node : { ...node, position }
  })
  context.document = parseGuard({ ...context.document, nodes })
  pushOperation(
    context,
    call,
    { targetIds: explicit, summary: `整理 ${targets.length} 个节点` },
    { proposed: true, nodeIds: explicit },
  )
}

function executeWrite(context: AssistantToolContext, call: AssistantToolCall, raw: unknown): void {
  if (call.name === 'create_text_node') writeTextNode(context, call, parseCreateTextArgs(raw))
  else if (call.name === 'update_text_node') updateTextNode(context, call, parseUpdateTextArgs(raw))
  else if (call.name === 'update_node') updateNode(context, call, parseUpdateNodeArgs(raw))
  else if (call.name === 'delete_node') deleteNode(context, call, raw)
  else if (call.name === 'create_connection') createConnection(context, call, parseCreateConnectionArgs(raw))
  else if (call.name === 'delete_connection') deleteConnection(context, call, raw)
  else if (call.name === 'arrange_nodes') arrangeNodes(context, call, parseArrangeNodesArgs(raw))
}

function executeCall(context: AssistantToolContext, call: AssistantToolCall): void {
  const definition = assistantToolNamed(call.name)
  if (!definition || !context.allowedTools.has(call.name)) {
    return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', `工具未授权：${call.name}`)
  }
  if (definition.kind === 'write') {
    executeWrite(context, call, call.arguments)
    return
  }
  let result: ArgsRecord
  if (call.name === 'get_canvas_summary') result = summaryOf(context)
  else if (call.name === 'query_canvas_nodes')
    result = queryNodes(context, parseQueryNodesArgs(call.arguments))
  else result = getNode(context, call.arguments)
  context.toolResults.push({ callId: call.id, name: call.name, kind: 'read', result })
}

function assertCallId(call: AssistantToolCall): void {
  if (typeof call.id !== 'string' || call.id.length === 0 || call.id.length > 128) {
    assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '工具调用 ID 不合法')
  }
}

function assertCallTool(call: AssistantToolCall, allowedTools: ReadonlySet<string>): void {
  const allowed = isAssistantToolName(call.name) && allowedTools.has(call.name)
  if (!allowed) assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', `工具未授权：${call.name}`)
}

function assertCallArguments(call: AssistantToolCall): void {
  const args = call.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '工具参数必须是对象')
  }
}

function assertCallsValid(calls: readonly AssistantToolCall[], allowedTools: ReadonlySet<string>): void {
  if (calls.length > MAX_CALLS) {
    assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '单次工具调用数量超过上限')
  }
  for (const call of calls) {
    assertCallId(call)
    assertCallTool(call, allowedTools)
    assertCallArguments(call)
  }
}

export function createToolContext(input: {
  document: CanvasDocument
  canvasId: string
  version: number
  allowedTools: readonly string[]
  allowedNodeIds: readonly string[]
}): AssistantToolContext {
  return {
    document: input.document,
    canvasId: input.canvasId,
    version: input.version,
    allowedTools: new Set(input.allowedTools),
    allowedNodeIds: new Set(input.allowedNodeIds),
    operations: [],
    toolResults: [],
  }
}

export function planToolCalls(
  context: AssistantToolContext,
  calls: readonly AssistantToolCall[],
): AssistantToolContext {
  assertCallsValid(calls, context.allowedTools)
  const beforeDocument = structuredClone(context.document)
  for (const call of calls) {
    try {
      executeCall(context, call)
      assertChangeWithinAllowedNodes(beforeDocument, context.document, context.allowedNodeIds)
    } catch (error) {
      if (error instanceof AssistantError) error.toolName = call.name
      throw error
    }
  }
  return context
}

export { AssistantError }

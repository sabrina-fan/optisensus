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

type Batch = AssistantToolContext & {
  aliases: Map<string, string>
  arrangeSelection?: readonly string[] | undefined
}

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

function requireNode(context: Batch, reference: string): CanvasNode {
  const nodeId = context.aliases.get(reference) ?? reference
  requireAllowed(context, nodeId)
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
    mediaCount: new Set(nodes.map((node) => node.metadata.storageKey).filter(Boolean)).size,
    nodes: nodes.map(nodeSummary),
    edges: edges.map((edge) => ({ id: edge.id, fromNodeId: edge.fromNodeId, toNodeId: edge.toNodeId })),
  }
}

function readablePrompt(prompt: unknown) {
  return typeof prompt === 'string' ? prompt.slice(0, 4000) : undefined
}

function queryNodes(context: AssistantToolContext, args: ReturnType<typeof parseQueryNodesArgs>): ArgsRecord {
  const keyword = args.keyword?.toLowerCase()
  const canReadPrompt = context.allowedTools.has('get_node')
  const nodes = allowedNodes(context).filter((node) => {
    if (args.nodeId !== undefined && node.id !== args.nodeId) return false
    if (args.type !== undefined && node.type !== args.type) return false
    if (keyword === undefined) return true
    const fields = [node.title, node.metadata.content]
    if (canReadPrompt) fields.push(readablePrompt(node.metadata.prompt) ?? '')
    return fields.some((field) => typeof field === 'string' && field.toLowerCase().includes(keyword))
  })
  if (!args.pagination) return { total: nodes.length, nodes: nodes.map(nodeSummary) }
  const { page, pageSize } = args.pagination
  const start = (page - 1) * pageSize
  return { total: nodes.length, page, pageSize, nodes: nodes.slice(start, start + pageSize).map(nodeSummary) }
}

function getNode(context: Batch, raw: unknown): ArgsRecord {
  const { nodeId } = parseDeleteNodeArgs(raw)
  const node = requireNode(context, nodeId)
  const { status, content, prompt, groupId } = node.metadata
  const metadata = {
    status: typeof status === 'string' ? status : undefined,
    content: node.type === 'text' && typeof content === 'string' ? content.slice(0, 4000) : undefined,
    prompt: readablePrompt(prompt),
    groupId: typeof groupId === 'string' && context.allowedNodeIds.has(groupId) ? groupId : undefined,
  }
  return { node: { ...node, metadata } }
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

function writeTextNode(context: Batch, call: AssistantToolCall, args: CreateTextArgs): void {
  const id = `text-${randomUUID()}`
  if (args.nodeId !== undefined) {
    const alias = args.nodeId
    if (context.document.nodes.some((node) => node.id === alias)) requireAllowed(context, alias)
    if (context.allowedNodeIds.has(alias) || context.aliases.has(alias)) {
      assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', '临时节点 ID 已被占用')
    }
    context.aliases.set(alias, id)
  }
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

function updateTextNode(context: Batch, call: AssistantToolCall, args: UpdateTextArgs): void {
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

function moveNodes(
  context: AssistantToolContext,
  positions: Map<string, CanvasNode['position']>,
): CanvasNode[] {
  const deltas = new Map<string, CanvasNode['position']>()
  for (const node of context.document.nodes) {
    const target = positions.get(node.id)
    if (node.type !== 'group' || !target) continue
    const x = target.x - node.position.x
    const y = target.y - node.position.y
    if (x !== 0 || y !== 0) deltas.set(node.id, { x, y })
  }
  return context.document.nodes.map((node) => {
    const position = positions.get(node.id)
    if (position) return { ...node, position }
    const groupId = node.metadata.groupId
    const delta = typeof groupId === 'string' ? deltas.get(groupId) : undefined
    if (!delta) return node
    requireAllowed(context, node.id)
    const moved = { x: node.position.x + delta.x, y: node.position.y + delta.y }
    positions.set(node.id, moved)
    return { ...node, position: moved }
  })
}

function updateNode(context: Batch, call: AssistantToolCall, args: UpdateNodeArgs): void {
  const node = requireNode(context, args.nodeId)
  const next: CanvasNode = {
    ...node,
    ...(args.title === undefined ? {} : { title: args.title }),
    ...(args.position === undefined ? {} : { position: args.position }),
    ...(args.width === undefined ? {} : { width: args.width }),
    ...(args.height === undefined ? {} : { height: args.height }),
  }
  const positions = new Map([[node.id, next.position]])
  const nodes = moveNodes(context, positions).map((item) => (item.id === node.id ? next : item))
  context.document = parseGuard({ ...context.document, nodes })
  pushOperation(
    context,
    call,
    { targetIds: [...positions.keys()], summary: `更新节点「${next.title.slice(0, 40)}」` },
    { proposed: true, nodeId: node.id },
  )
}

function deleteNode(context: Batch, call: AssistantToolCall, raw: unknown): void {
  const node = requireNode(context, parseDeleteNodeArgs(raw).nodeId)
  const nodeId = node.id
  try {
    const visibleEdges = new Set(allowedEdges(context).map((edge) => edge.id))
    const result = deleteCanvasNodes(context.document, [nodeId])
    context.document = result.document
    pushOperation(
      context,
      call,
      { targetIds: [nodeId], summary: `删除节点「${node.title.slice(0, 40)}」` },
      { proposed: true, nodeId, deletedEdgeIds: result.deletedEdgeIds.filter((id) => visibleEdges.has(id)) },
    )
  } catch (error) {
    contextError(error)
  }
}

function createConnection(context: Batch, call: AssistantToolCall, args: CreateConnectionArgs): void {
  const from = requireNode(context, args.fromNodeId)
  const to = requireNode(context, args.toNodeId)
  const id = `edge-${randomUUID()}`
  const edge: Record<string, unknown> = {
    id,
    fromNodeId: from.id,
    toNodeId: to.id,
    ...(args.fromPortId === undefined ? {} : { fromPortId: args.fromPortId }),
    ...(args.toPortId === undefined ? {} : { toPortId: args.toPortId }),
  }
  const document = parseGuard({ ...context.document, edges: [...context.document.edges, edge] })
  context.document = document
  pushOperation(
    context,
    call,
    {
      targetIds: [from.id, to.id],
      summary: `连接「${from.title.slice(0, 24)}」→「${to.title.slice(0, 24)}」`,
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

function arrangeNodes(context: Batch, call: AssistantToolCall, args: ArrangeNodesArgs): void {
  const ids = args.nodeIds ?? context.arrangeSelection
  const targets = ids
    ? ids.map((id) => requireNode(context, id))
    : allowedNodes(context).filter((node) => {
        const groupId = node.metadata.groupId
        return typeof groupId !== 'string' || !context.allowedNodeIds.has(groupId)
      })
  const positions = arrangePositions(targets, args.columns)
  const nodes = moveNodes(context, positions)
  context.document = parseGuard({ ...context.document, nodes })
  const targetIds = [...positions.keys()]
  pushOperation(
    context,
    call,
    { targetIds, summary: `整理 ${targetIds.length} 个节点` },
    { proposed: true, nodeIds: targetIds },
  )
}

function executeWrite(context: Batch, call: AssistantToolCall, raw: unknown): void {
  if (call.name === 'create_text_node') writeTextNode(context, call, parseCreateTextArgs(raw))
  else if (call.name === 'update_text_node') updateTextNode(context, call, parseUpdateTextArgs(raw))
  else if (call.name === 'update_node') updateNode(context, call, parseUpdateNodeArgs(raw))
  else if (call.name === 'delete_node') deleteNode(context, call, raw)
  else if (call.name === 'create_connection') createConnection(context, call, parseCreateConnectionArgs(raw))
  else if (call.name === 'delete_connection') deleteConnection(context, call, raw)
  else if (call.name === 'arrange_nodes') arrangeNodes(context, call, parseArrangeNodesArgs(raw))
}

function executeCall(context: Batch, call: AssistantToolCall): void {
  const definition = assistantToolNamed(call.name)
  if (!definition || !context.allowedTools.has(call.name)) {
    return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', `工具未授权：${call.name}`)
  }
  if (definition.kind === 'write') {
    executeWrite(context, call, call.arguments)
    return
  }
  let result: ArgsRecord
  if (call.name === 'get_canvas_summary') {
    if (Object.keys(call.arguments).length)
      assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '画布摘要不接受参数')
    result = summaryOf(context)
  } else if (call.name === 'query_canvas_nodes')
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
  arrangeSelection?: readonly string[],
): AssistantToolContext {
  assertCallsValid(calls, context.allowedTools)
  const batch: Batch = {
    ...context,
    aliases: new Map(),
    arrangeSelection,
    allowedNodeIds: new Set(context.allowedNodeIds),
    operations: [],
    toolResults: [],
  }
  const beforeDocument = context.document
  for (const call of calls) {
    try {
      executeCall(batch, call)
      assertChangeWithinAllowedNodes(beforeDocument, batch.document, batch.allowedNodeIds)
    } catch (error) {
      if (error instanceof AssistantError) error.toolName = call.name
      throw error
    }
  }
  context.document = batch.document
  context.operations.push(...batch.operations)
  context.toolResults.push(...batch.toolResults)
  return context
}

export { AssistantError }

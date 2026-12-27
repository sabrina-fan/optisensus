import {
  CanvasError,
  parseCanvasDocument,
  type CanvasDocument,
  type CanvasNode,
  type CanvasEdge,
} from '../canvas/index.js'
import { assistantFail } from './errors.js'
import type { AssistantOperation, AssistantToolCall, AssistantToolContext } from './types.js'

export type Batch = AssistantToolContext & {
  turn?: { selectedNodeIds: readonly string[]; canSuggestTitle: boolean } | undefined
  aliases: Map<string, string>
  arrangeSelection?: readonly string[] | undefined
}

export function contextError(error: unknown): never {
  if (error instanceof CanvasError) {
    return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', `操作会生成非法画布结构：${error.message}`)
  }
  throw error
}

export function parseGuard(document: unknown): CanvasDocument {
  try {
    return parseCanvasDocument(document)
  } catch (error) {
    contextError(error)
  }
}

export function requireNode(context: Batch, reference: string): CanvasNode {
  const nodeId = context.aliases.get(reference) ?? reference
  requireAllowed(context, nodeId)
  const node = context.document.nodes.find((item) => item.id === nodeId)
  if (!node) return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', `节点不存在：${nodeId}`)
  return node
}

export function requireAllowed(context: AssistantToolContext, nodeId: string): void {
  if (!context.allowedNodeIds.has(nodeId)) {
    assistantFail('ASSISTANT_TARGET_FORBIDDEN', `节点不在授权范围：${nodeId}`)
  }
}

export function nodeSummary(node: CanvasNode) {
  return { id: node.id, type: node.type, title: node.title, position: node.position }
}

export function allowedNodes(context: AssistantToolContext): CanvasNode[] {
  return context.document.nodes.filter((node) => context.allowedNodeIds.has(node.id))
}

export function allowedEdges(context: AssistantToolContext): CanvasEdge[] {
  return context.document.edges.filter(
    (edge) => context.allowedNodeIds.has(edge.fromNodeId) && context.allowedNodeIds.has(edge.toNodeId),
  )
}

export function pushOperation(
  context: AssistantToolContext,
  call: AssistantToolCall,
  operation: Omit<AssistantOperation, 'tool' | 'kind'>,
  result: Record<string, unknown>,
): void {
  context.operations.push({ tool: call.name, kind: 'write', ...operation })
  context.toolResults.push({ callId: call.id, name: call.name, kind: 'write', result })
}

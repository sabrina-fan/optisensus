import { isDeepStrictEqual } from 'node:util'
import { parseCanvasDocument, type CanvasDocument } from '../canvas/index.ts'
import { assistantFail } from './errors.js'
import type { AssistantDiff, AssistantOperation } from './types.ts'

function nodesById(document: CanvasDocument) {
  return new Map(document.nodes.map((node) => [node.id, node]))
}

function edgesById(document: CanvasDocument) {
  return new Map(document.edges.map((edge) => [edge.id, edge]))
}

export function diffDocuments(beforeInput: unknown, afterInput: unknown): AssistantDiff {
  const before = parseCanvasDocument(beforeInput)
  const after = parseCanvasDocument(afterInput)
  const beforeNodes = nodesById(before)
  const afterNodes = nodesById(after)
  const beforeEdges = edgesById(before)
  const afterEdges = edgesById(after)
  const addedNodeIds = [...afterNodes.keys()].filter((id) => !beforeNodes.has(id))
  const removedNodeIds = [...beforeNodes.keys()].filter((id) => !afterNodes.has(id))
  const updatedNodeIds = [...afterNodes.keys()].filter((id) => {
    const previous = beforeNodes.get(id)
    const next = afterNodes.get(id)
    return previous !== undefined && next !== undefined && !isDeepStrictEqual(previous, next)
  })
  const addedEdgeIds = [...afterEdges.keys()].filter((id) => !beforeEdges.has(id))
  const removedEdgeIds = [...beforeEdges.keys()].filter((id) => !afterEdges.has(id))
  const updatedEdgeIds = [...afterEdges.keys()].filter((id) => {
    const previous = beforeEdges.get(id)
    const next = afterEdges.get(id)
    return previous !== undefined && next !== undefined && !isDeepStrictEqual(previous, next)
  })
  return {
    addedNodeIds,
    updatedNodeIds: [...updatedNodeIds, ...updatedEdgeIds.filter((id) => !updatedNodeIds.includes(id))],
    removedNodeIds,
    addedEdgeIds,
    removedEdgeIds,
  }
}

export function assertChangeWithinAllowedNodes(
  before: CanvasDocument,
  after: CanvasDocument,
  allowedNodeIds: ReadonlySet<string>,
): void {
  const afterNodes = nodesById(after)
  for (const node of before.nodes) {
    if (!allowedNodeIds.has(node.id) && !isDeepStrictEqual(node, afterNodes.get(node.id))) {
      assistantFail('ASSISTANT_TARGET_FORBIDDEN', `节点不在授权范围：${node.id}`)
    }
  }
}

export function changeSummary(operations: readonly AssistantOperation[]): string {
  const text = operations.map((operation) => operation.summary).join('；')
  return text.length > 0 ? text.slice(0, 500) : '画布变更'
}

import { parseCanvasDocument, type CanvasDocument } from '../canvas/index.ts'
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
    return previous !== undefined && next !== undefined && JSON.stringify(previous) !== JSON.stringify(next)
  })
  const addedEdgeIds = [...afterEdges.keys()].filter((id) => !beforeEdges.has(id))
  const removedEdgeIds = [...beforeEdges.keys()].filter((id) => !afterEdges.has(id))
  const updatedEdgeIds = [...afterEdges.keys()].filter((id) => {
    const previous = beforeEdges.get(id)
    const next = afterEdges.get(id)
    return previous !== undefined && next !== undefined && JSON.stringify(previous) !== JSON.stringify(next)
  })
  return {
    addedNodeIds,
    updatedNodeIds: [...updatedNodeIds, ...updatedEdgeIds.filter((id) => !updatedNodeIds.includes(id))],
    removedNodeIds,
    addedEdgeIds,
    removedEdgeIds,
  }
}

export function changeSummary(operations: readonly AssistantOperation[]): string {
  const text = operations.map((operation) => operation.summary).join('；')
  return text.length > 0 ? text.slice(0, 500) : '画布变更'
}

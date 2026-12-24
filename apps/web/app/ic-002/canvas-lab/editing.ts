import { mediaKindForMime } from './clipboard.ts'
import { getNodeBounds } from './geometry.ts'
import {
  expandDragIds,
  findContainingGroupId,
  findGroupDropTarget,
  snapNodesIntoGroup,
  withGroupId,
  withoutGroupId,
} from './grouping.ts'
import { allocateNodeId, nextNodeId } from './ids.ts'
import {
  cloneJsonObject,
  metadataString,
  type CanvasLabDocument,
  type CanvasLabEdge,
  type CanvasLabNode,
  type CanvasLabPort,
  type CanvasMediaImport,
  type Point,
} from './model.ts'

export type NodeMoveStart = { id: string; x: number; y: number }

export type FinishNodeMoveInput = {
  nodes: readonly CanvasLabNode[]
  initial: readonly NodeMoveStart[]
  movedIds: ReadonlySet<string>
  offset: Point
}

export type SelectionClipboard = {
  nodes: readonly CanvasLabNode[]
  edges: readonly CanvasLabEdge[]
}

export type InsertTextResult = { document: CanvasLabDocument; node: CanvasLabNode }

export type InsertMediaResult = { document: CanvasLabDocument; nodes: CanvasLabNode[] }

export type DeleteNodesResult = { document: CanvasLabDocument; deletedIds: string[] }

export type PasteNodesResult = { document: CanvasLabDocument; addedIds: string[] }

export function insertTextAtCenter(
  document: CanvasLabDocument,
  rawText: string,
  center: Point,
): InsertTextResult | null {
  const content = rawText.trim()
  if (content.length === 0) {
    return null
  }
  const node: CanvasLabNode = {
    id: nextNodeId(document, 'text'),
    type: 'text',
    title: content.slice(0, 32),
    position: { x: center.x - 140, y: center.y - 70 },
    width: 280,
    height: 140,
    ports: [{ id: 'out', direction: 'output', mediaType: 'text' }],
    metadata: { content, status: 'success', fontSize: 14 },
  }
  return { document: { ...document, nodes: [...document.nodes, node] }, node }
}

function mediaPort(kind: 'image' | 'video'): CanvasLabPort {
  return { id: 'out', direction: 'output', mediaType: kind }
}

function mediaSize(kind: 'image' | 'video'): { width: number; height: number } {
  return kind === 'image' ? { width: 300, height: 170 } : { width: 320, height: 180 }
}

function buildMediaNode(document: CanvasLabDocument, item: CanvasMediaImport, center: Point): CanvasLabNode {
  const size = mediaSize(item.kind)
  return {
    id: nextNodeId(document, item.kind),
    type: item.kind,
    title: item.fileName,
    position: { x: center.x - size.width / 2, y: center.y - size.height / 2 },
    width: size.width,
    height: size.height,
    ports: [mediaPort(item.kind)],
    metadata: {
      fileName: item.fileName,
      mimeType: item.mimeType,
      bytes: item.bytes,
      status: 'success',
    },
  }
}

function isImportableMedia(item: CanvasMediaImport): boolean {
  return (
    Number.isFinite(item.bytes) &&
    item.bytes > 0 &&
    mediaKindForMime(item.mimeType) === item.kind &&
    item.fileName.length > 0
  )
}

export function insertMediaList(
  document: CanvasLabDocument,
  items: readonly CanvasMediaImport[],
  center: Point,
): InsertMediaResult | null {
  const validItems = items.filter(isImportableMedia)
  if (validItems.length === 0) {
    return null
  }
  let current = document
  const nodes: CanvasLabNode[] = []
  validItems.forEach((item, index) => {
    const offsetCenter = { x: center.x + index * 48, y: center.y + index * 48 }
    const node = buildMediaNode(current, item, offsetCenter)
    current = { ...current, nodes: [...current.nodes, node] }
    nodes.push(node)
  })
  return { document: current, nodes }
}

export function applyNodeMove(
  nodes: readonly CanvasLabNode[],
  initial: readonly NodeMoveStart[],
  offset: Point,
): CanvasLabNode[] {
  const startById = new Map(initial.map((item) => [item.id, item]))
  return nodes.map((node) => {
    const start = startById.get(node.id)
    if (start === undefined) {
      return node
    }
    return {
      ...node,
      position: { x: start.x + offset.x, y: start.y + offset.y },
    }
  })
}

export function finishNodeMove(input: FinishNodeMoveInput): CanvasLabNode[] {
  const moved = applyNodeMove(input.nodes, input.initial, input.offset)
  const dropGroup = findGroupDropTarget(input.movedIds, moved)
  const snapped = dropGroup === null ? moved : snapNodesIntoGroup(moved, input.movedIds, dropGroup)
  return snapped.map((node) => {
    if (!input.movedIds.has(node.id) || node.type === 'group') {
      return node
    }
    const containing = findContainingGroupId(node, snapped)
    const currentGroup = metadataString(node, 'groupId')
    if (containing === undefined) {
      return currentGroup === undefined ? node : withoutGroupId(node)
    }
    return containing === currentGroup ? node : withGroupId(node, containing)
  })
}

export function deleteNodes(document: CanvasLabDocument, ids: ReadonlySet<string>): DeleteNodesResult {
  const deleted = document.nodes.filter((node) => ids.has(node.id))
  if (deleted.length === 0) {
    return { document, deletedIds: [] }
  }
  const removedIds = new Set(deleted.map((node) => node.id))
  const nodes = document.nodes
    .filter((node) => !removedIds.has(node.id))
    .map((node) => {
      const groupId = metadataString(node, 'groupId')
      return groupId !== undefined && removedIds.has(groupId) ? withoutGroupId(node) : node
    })
  const edges = document.edges.filter(
    (edge) => !removedIds.has(edge.fromNodeId) && !removedIds.has(edge.toNodeId),
  )
  return {
    document: { ...document, nodes, edges },
    deletedIds: deleted.map((node) => node.id),
  }
}

function cloneNode(node: CanvasLabNode): CanvasLabNode {
  return {
    ...node,
    position: { ...node.position },
    ports: node.ports.map((port) => ({ ...port })),
    metadata: cloneJsonObject(node.metadata),
  }
}

export function copyNodes(
  document: CanvasLabDocument,
  selectedIds: ReadonlySet<string>,
): SelectionClipboard | null {
  if (selectedIds.size === 0) {
    return null
  }
  const copiedIds = expandDragIds(document.nodes, selectedIds)
  const nodes = document.nodes.filter((node) => copiedIds.has(node.id)).map(cloneNode)
  if (nodes.length === 0) {
    return null
  }
  const edges = document.edges
    .filter((edge) => copiedIds.has(edge.fromNodeId) && copiedIds.has(edge.toNodeId))
    .map((edge) => ({ ...edge }))
  return { nodes, edges }
}

function copyTitle(title: string): string {
  return title.endsWith(' Copy') ? title : `${title} Copy`
}

function buildPastedNodes(
  clipboard: SelectionClipboard,
  idMap: ReadonlyMap<string, string>,
  offset: Point,
): CanvasLabNode[] {
  return clipboard.nodes.map((node) => {
    const newId = idMap.get(node.id) ?? node.id
    const metadata = cloneJsonObject(node.metadata)
    const oldGroupId = metadataString(node, 'groupId')
    if (oldGroupId !== undefined) {
      const mappedGroupId = idMap.get(oldGroupId)
      if (mappedGroupId === undefined) {
        delete metadata.groupId
      } else {
        metadata.groupId = mappedGroupId
      }
    }
    return {
      ...node,
      id: newId,
      title: copyTitle(node.title),
      position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
      ports: node.ports.map((port) => ({ ...port })),
      metadata,
    }
  })
}

function allocateEdgeId(usedIds: ReadonlySet<string>): string {
  let serial = 1
  while (usedIds.has(`edge-${serial}`)) {
    serial += 1
  }
  return `edge-${serial}`
}

function buildPastedEdges(
  clipboard: SelectionClipboard,
  idMap: ReadonlyMap<string, string>,
  existingEdges: readonly CanvasLabEdge[],
): CanvasLabEdge[] {
  const usedIds = new Set(existingEdges.map((edge) => edge.id))
  const edges: CanvasLabEdge[] = []
  for (const edge of clipboard.edges) {
    const fromNodeId = idMap.get(edge.fromNodeId)
    const toNodeId = idMap.get(edge.toNodeId)
    if (fromNodeId === undefined || toNodeId === undefined) {
      continue
    }
    const id = allocateEdgeId(usedIds)
    usedIds.add(id)
    const base: CanvasLabEdge = {
      id,
      fromNodeId,
      fromPortId: edge.fromPortId,
      toNodeId,
      toPortId: edge.toPortId,
    }
    edges.push(edge.referenceOrder === undefined ? base : { ...base, referenceOrder: edge.referenceOrder })
  }
  return edges
}

export function pasteNodes(
  document: CanvasLabDocument,
  clipboard: SelectionClipboard,
  center: Point,
): PasteNodesResult | null {
  if (clipboard.nodes.length === 0) {
    return null
  }
  const usedNodeIds = new Set(document.nodes.map((node) => node.id))
  const idMap = new Map<string, string>()
  for (const node of clipboard.nodes) {
    const newId = allocateNodeId(usedNodeIds, node.type)
    usedNodeIds.add(newId)
    idMap.set(node.id, newId)
  }
  const bounds = getNodeBounds(clipboard.nodes)
  const offset = {
    x: center.x - (bounds.left + bounds.right) / 2,
    y: center.y - (bounds.top + bounds.bottom) / 2,
  }
  const pastedNodes = buildPastedNodes(clipboard, idMap, offset)
  const pastedEdges = buildPastedEdges(clipboard, idMap, document.edges)
  return {
    document: {
      ...document,
      nodes: [...document.nodes, ...pastedNodes],
      edges: [...document.edges, ...pastedEdges],
    },
    addedIds: pastedNodes.map((node) => node.id),
  }
}

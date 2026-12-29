import {
  GROUP_PADDING,
  getNodeBounds,
  isPointInBounds,
  nodeBounds,
  nodeCenter,
  type Bounds,
} from './geometry.ts'
import { allocateNodeId } from './ids.ts'
import { cloneJsonObject, metadataString, type CanvasLabDocument, type CanvasLabNode } from './model.ts'

export type CreateGroupResult =
  | { ok: true; document: CanvasLabDocument; group: CanvasLabNode }
  | { ok: false; reason: string }

function withGroupId(node: CanvasLabNode, groupId: string): CanvasLabNode {
  return {
    ...node,
    metadata: { ...cloneJsonObject(node.metadata), groupId },
  }
}

export function withoutGroupId(node: CanvasLabNode): CanvasLabNode {
  if (metadataString(node, 'groupId') === undefined) {
    return node
  }
  const metadata = cloneJsonObject(node.metadata)
  delete metadata.groupId
  return { ...node, metadata }
}

export function expandDragIds(
  nodes: readonly CanvasLabNode[],
  selectedIds: ReadonlySet<string>,
): Set<string> {
  const movingIds = new Set(selectedIds)
  for (const node of nodes) {
    if (node.type !== 'group' || !movingIds.has(node.id)) {
      continue
    }
    for (const child of nodes) {
      if (metadataString(child, 'groupId') === node.id) {
        movingIds.add(child.id)
      }
    }
  }
  return movingIds
}

export function findContainingGroupId(
  node: CanvasLabNode,
  nodes: readonly CanvasLabNode[],
): string | undefined {
  const center = nodeCenter(node)
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const candidate = nodes[index]
    if (candidate === undefined || candidate.type !== 'group' || candidate.id === node.id) {
      continue
    }
    if (isPointInBounds(center, nodeBounds(candidate))) {
      return candidate.id
    }
  }
  return undefined
}

function isInsideGroup(node: CanvasLabNode, group: CanvasLabNode): boolean {
  return isPointInBounds(nodeCenter(node), nodeBounds(group))
}

function groupMovesWithSelection(node: CanvasLabNode, movedIds: ReadonlySet<string>): boolean {
  const groupId = metadataString(node, 'groupId')
  return groupId !== undefined && movedIds.has(groupId)
}

function currentGroupNode(node: CanvasLabNode, nodes: readonly CanvasLabNode[]): CanvasLabNode | undefined {
  const groupId = metadataString(node, 'groupId')
  if (groupId === undefined) {
    return undefined
  }
  return nodes.find((item) => item.id === groupId && item.type === 'group')
}

function nodesReadyToDrop(nodes: readonly CanvasLabNode[], movedIds: ReadonlySet<string>): CanvasLabNode[] {
  return nodes.filter(
    (node) => movedIds.has(node.id) && node.type !== 'group' && !keepsCurrentGroup(node, movedIds, nodes),
  )
}

export function findGroupDropTarget(
  movedIds: ReadonlySet<string>,
  nodes: readonly CanvasLabNode[],
): CanvasLabNode | null {
  const dropping = nodesReadyToDrop(nodes, movedIds)
  if (dropping.length === 0) {
    return null
  }
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const candidate = nodes[index]
    if (candidate === undefined || candidate.type !== 'group' || movedIds.has(candidate.id)) {
      continue
    }
    if (dropping.some((node) => isInsideGroup(node, candidate))) {
      return candidate
    }
  }
  return null
}

export function snapNodesIntoGroup(
  nodes: readonly CanvasLabNode[],
  movedIds: ReadonlySet<string>,
  group: CanvasLabNode,
): CanvasLabNode[] {
  const dropping = nodesReadyToDrop(nodes, movedIds)
  if (dropping.length === 0) {
    return [...nodes]
  }
  const bounds = getNodeBounds(dropping)
  const deltaX = group.position.x + GROUP_PADDING - bounds.left
  const deltaY = group.position.y + GROUP_PADDING - bounds.top
  const droppingIds = new Set(dropping.map((node) => node.id))
  return nodes.map((node) => {
    if (!droppingIds.has(node.id)) {
      return node
    }
    return withGroupId(
      {
        ...node,
        position: { x: node.position.x + deltaX, y: node.position.y + deltaY },
      },
      group.id,
    )
  })
}

function keepsCurrentGroup(
  node: CanvasLabNode,
  movedIds: ReadonlySet<string>,
  nodes: readonly CanvasLabNode[],
): boolean {
  if (groupMovesWithSelection(node, movedIds)) {
    return true
  }
  const current = currentGroupNode(node, nodes)
  return current !== undefined && isInsideGroup(node, current)
}

export function settleMovedNodes(
  nodes: readonly CanvasLabNode[],
  movedIds: ReadonlySet<string>,
): CanvasLabNode[] {
  const dropGroup = findGroupDropTarget(movedIds, nodes)
  const snapped = dropGroup === null ? nodes : snapNodesIntoGroup(nodes, movedIds, dropGroup)
  return snapped.map((node) => {
    if (!movedIds.has(node.id) || node.type === 'group') {
      return node
    }
    if (keepsCurrentGroup(node, movedIds, snapped)) {
      return node
    }
    const containing = findContainingGroupId(node, snapped)
    if (containing === undefined) {
      return withoutGroupId(node)
    }
    return metadataString(node, 'groupId') === containing ? node : withGroupId(node, containing)
  })
}

function groupBounds(nodes: readonly CanvasLabNode[]): Bounds {
  const bounds = getNodeBounds(nodes)
  return {
    left: bounds.left - GROUP_PADDING,
    top: bounds.top - GROUP_PADDING,
    right: bounds.right + GROUP_PADDING,
    bottom: bounds.bottom + GROUP_PADDING,
  }
}

function invalidGroupSelection(nodes: readonly CanvasLabNode[]): string | null {
  if (nodes.length < 2) {
    return '至少选择两个节点才能分组'
  }
  if (nodes.some((node) => node.type === 'group')) {
    return '分组节点不能再次分组'
  }
  if (nodes.some((node) => metadataString(node, 'groupId') !== undefined)) {
    return '已有分组的节点不能再次分组'
  }
  return null
}

export function canGroupSelection(document: CanvasLabDocument, selectedIds: ReadonlySet<string>): boolean {
  const selectedNodes = document.nodes.filter((node) => selectedIds.has(node.id))
  return invalidGroupSelection(selectedNodes) === null
}

export function createGroupFromSelection(
  document: CanvasLabDocument,
  selectedIds: ReadonlySet<string>,
): CreateGroupResult {
  const selectedNodes = document.nodes.filter((node) => selectedIds.has(node.id))
  const invalidReason = invalidGroupSelection(selectedNodes)
  if (invalidReason !== null) {
    return { ok: false, reason: invalidReason }
  }
  const bounds = groupBounds(selectedNodes)
  const groupId = allocateNodeId(new Set(document.nodes.map((node) => node.id)), 'group')
  const group: CanvasLabNode = {
    id: groupId,
    type: 'group',
    title: '分组',
    position: { x: bounds.left, y: bounds.top },
    width: bounds.right - bounds.left,
    height: bounds.bottom - bounds.top,
    ports: [],
    metadata: {},
  }
  const nodes = document.nodes.map((node) => (selectedIds.has(node.id) ? withGroupId(node, groupId) : node))
  return { ok: true, document: { ...document, nodes: [...nodes, group] }, group }
}

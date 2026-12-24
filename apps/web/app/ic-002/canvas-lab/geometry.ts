import type { CanvasLabNode, Point } from './model.ts'

export type Bounds = { left: number; top: number; right: number; bottom: number }

export const GROUP_PADDING = 24

export function nodeCenter(node: CanvasLabNode): Point {
  return { x: node.position.x + node.width / 2, y: node.position.y + node.height / 2 }
}

export function nodeBounds(node: CanvasLabNode): Bounds {
  return {
    left: node.position.x,
    top: node.position.y,
    right: node.position.x + node.width,
    bottom: node.position.y + node.height,
  }
}

export function getNodeBounds(nodes: readonly CanvasLabNode[]): Bounds {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const node of nodes) {
    const bounds = nodeBounds(node)
    left = Math.min(left, bounds.left)
    top = Math.min(top, bounds.top)
    right = Math.max(right, bounds.right)
    bottom = Math.max(bottom, bounds.bottom)
  }
  return { left, top, right, bottom }
}

export function boundsFromPoints(a: Point, b: Point): Bounds {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  }
}

function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

export function nodesInBounds(nodes: readonly CanvasLabNode[], bounds: Bounds): string[] {
  return nodes.filter((node) => boundsIntersect(nodeBounds(node), bounds)).map((node) => node.id)
}

export function isPointInBounds(point: Point, bounds: Bounds): boolean {
  return (
    point.x >= bounds.left && point.x <= bounds.right && point.y >= bounds.top && point.y <= bounds.bottom
  )
}

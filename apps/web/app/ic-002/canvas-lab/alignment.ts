import { getNodeBounds, type Bounds } from './geometry.ts'
import type { CanvasLabNode, Point } from './model.ts'

export const ALIGNMENT_SNAP_THRESHOLD = 7

type AlignmentAxis = readonly [number, number, number]

export type AlignmentContext = {
  movingBounds: Bounds
  targets: { x: AlignmentAxis; y: AlignmentAxis }[]
}

export type AlignmentGuides = { vertical?: number; horizontal?: number }

export type AlignmentResult = { offset: Point; guides: AlignmentGuides }

type SnapCandidate = { delta: number; guide: number }

function axisSnap(
  moving: readonly number[],
  targets: readonly (readonly number[])[],
  threshold: number,
): SnapCandidate | null {
  let best: SnapCandidate | null = null
  for (const target of targets) {
    for (let index = 0; index < moving.length; index += 1) {
      const movingValue = moving[index]
      const targetValue = target[index]
      if (movingValue === undefined || targetValue === undefined) {
        continue
      }
      const delta = targetValue - movingValue
      if (Math.abs(delta) < threshold && (best === null || Math.abs(delta) < Math.abs(best.delta))) {
        best = { delta, guide: targetValue }
      }
    }
  }
  return best
}

export function createAlignmentContext(
  nodes: readonly CanvasLabNode[],
  movingIds: ReadonlySet<string>,
): AlignmentContext | null {
  const movingNodes = nodes.filter((node) => movingIds.has(node.id))
  if (movingNodes.length === 0) {
    return null
  }
  const targets = nodes
    .filter((node) => !movingIds.has(node.id))
    .map((node) => {
      const bounds = getNodeBounds([node])
      const x: AlignmentAxis = [bounds.left, (bounds.left + bounds.right) / 2, bounds.right]
      const y: AlignmentAxis = [bounds.top, (bounds.top + bounds.bottom) / 2, bounds.bottom]
      return { x, y }
    })
  return { movingBounds: getNodeBounds(movingNodes), targets }
}

export function calculateAlignment(
  context: AlignmentContext | null,
  rawOffset: Point,
  threshold: number,
): AlignmentResult {
  if (context === null) {
    return { offset: { x: rawOffset.x, y: rawOffset.y }, guides: {} }
  }
  const bounds = context.movingBounds
  const movedX: AlignmentAxis = [
    bounds.left + rawOffset.x,
    (bounds.left + bounds.right) / 2 + rawOffset.x,
    bounds.right + rawOffset.x,
  ]
  const movedY: AlignmentAxis = [
    bounds.top + rawOffset.y,
    (bounds.top + bounds.bottom) / 2 + rawOffset.y,
    bounds.bottom + rawOffset.y,
  ]
  const bestX = axisSnap(
    movedX,
    context.targets.map((target) => target.x),
    threshold,
  )
  const bestY = axisSnap(
    movedY,
    context.targets.map((target) => target.y),
    threshold,
  )
  return {
    offset: {
      x: rawOffset.x + (bestX?.delta ?? 0),
      y: rawOffset.y + (bestY?.delta ?? 0),
    },
    guides: {
      ...(bestX === null ? {} : { vertical: bestX.guide }),
      ...(bestY === null ? {} : { horizontal: bestY.guide }),
    },
  }
}

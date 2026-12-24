import { getNodeBounds, type Bounds } from './geometry.ts'
import type { CanvasLabNode, CanvasLabViewport, Point } from './model.ts'

export const MINIMAP_WIDTH = 240
export const MINIMAP_HEIGHT = 160

const MINIMAP_WORLD_MARGIN = 500
const MINIMAP_EMPTY_SCALE = 0.16
const MINIMAP_VIEWPORT_MIN_SIZE = 4

export type MinimapLayout = { bounds: Bounds; scale: number; offset: Point }

export type MinimapViewportRect = { left: number; top: number; width: number; height: number }

export type ViewportSize = { width: number; height: number }

function emptyMinimapLayout(): MinimapLayout {
  return {
    bounds: { left: -MINIMAP_WORLD_MARGIN, top: -MINIMAP_WORLD_MARGIN, right: 500, bottom: 500 },
    scale: MINIMAP_EMPTY_SCALE,
    offset: { x: 40, y: 0 },
  }
}

export function createMinimapLayout(nodes: readonly CanvasLabNode[]): MinimapLayout {
  if (nodes.length === 0) {
    return emptyMinimapLayout()
  }
  const raw = getNodeBounds(nodes)
  const bounds: Bounds = {
    left: raw.left - MINIMAP_WORLD_MARGIN,
    top: raw.top - MINIMAP_WORLD_MARGIN,
    right: raw.right + MINIMAP_WORLD_MARGIN,
    bottom: raw.bottom + MINIMAP_WORLD_MARGIN,
  }
  const width = bounds.right - bounds.left
  const height = bounds.bottom - bounds.top
  const scale = Math.min(MINIMAP_WIDTH / width, MINIMAP_HEIGHT / height)
  return {
    bounds,
    scale,
    offset: {
      x: (MINIMAP_WIDTH - width * scale) / 2,
      y: (MINIMAP_HEIGHT - height * scale) / 2,
    },
  }
}

export function worldToMinimap(layout: MinimapLayout, point: Point): Point {
  return {
    x: (point.x - layout.bounds.left) * layout.scale + layout.offset.x,
    y: (point.y - layout.bounds.top) * layout.scale + layout.offset.y,
  }
}

export function minimapToWorld(layout: MinimapLayout, point: Point): Point {
  return {
    x: (point.x - layout.offset.x) / layout.scale + layout.bounds.left,
    y: (point.y - layout.offset.y) / layout.scale + layout.bounds.top,
  }
}

export function minimapViewportRect(
  layout: MinimapLayout,
  viewport: CanvasLabViewport,
  viewportSize: ViewportSize,
): MinimapViewportRect {
  const worldLeft = -viewport.x / viewport.k
  const worldTop = -viewport.y / viewport.k
  const worldRight = worldLeft + viewportSize.width / viewport.k
  const worldBottom = worldTop + viewportSize.height / viewport.k
  const topLeft = worldToMinimap(layout, { x: worldLeft, y: worldTop })
  const bottomRight = worldToMinimap(layout, { x: worldRight, y: worldBottom })
  return {
    left: topLeft.x,
    top: topLeft.y,
    width: Math.max(bottomRight.x - topLeft.x, MINIMAP_VIEWPORT_MIN_SIZE),
    height: Math.max(bottomRight.y - topLeft.y, MINIMAP_VIEWPORT_MIN_SIZE),
  }
}

export function minimapClickViewport(
  layout: MinimapLayout,
  minimapPoint: Point,
  viewportSize: ViewportSize,
  scale: number,
): CanvasLabViewport {
  const world = minimapToWorld(layout, minimapPoint)
  return {
    x: viewportSize.width / 2 - world.x * scale,
    y: viewportSize.height / 2 - world.y * scale,
    k: scale,
  }
}

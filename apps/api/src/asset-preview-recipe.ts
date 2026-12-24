import type { ProbeResultV3 } from './mp-003-contract.ts'
import type { PreviewGeometry } from './mp-003-preview.ts'

const PREVIEW_RECIPE_PREFIX = 'optisensus-preview-box1280x720-v1'
const PREVIEW_BOX = { width: 1280, height: 720 } as const
const PREVIEW_MAX_FPS = 30

export type PreviewRecipe = {
  readonly id: string
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly fit: 'contain'
  readonly maxBytes: number
}

function evenFloor(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2)
}

function boundedDimension(value: number): number {
  return Math.min(4096, evenFloor(value))
}

function recipeFps(probe: ProbeResultV3): number {
  const fps = Math.ceil(probe.frameRateNumerator / probe.frameRateDenominator)
  return Math.min(PREVIEW_MAX_FPS, Math.max(1, fps))
}

export function previewRecipeFor(
  probe: ProbeResultV3,
  geometry: PreviewGeometry,
  maxBytes: number,
): PreviewRecipe {
  const scale = Math.min(1, PREVIEW_BOX.width / geometry.width, PREVIEW_BOX.height / geometry.height)
  const width = boundedDimension(geometry.width * scale)
  const height = boundedDimension(geometry.height * scale)
  const fps = recipeFps(probe)
  return {
    id: `${PREVIEW_RECIPE_PREFIX}:${width}x${height}@${fps}`,
    width,
    height,
    fps,
    fit: 'contain',
    maxBytes,
  }
}

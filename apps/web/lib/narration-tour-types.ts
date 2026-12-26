export type TourSettings = {
  theme: string
  style: string
  route: 'auto' | 'theme'
  outfit_policy: 'base' | 'occasional'
  product: string
  product_details: string
  camera: 'selfie' | 'follow'
  rhythm: 'auto' | 'long' | 'short'
  shot_pacing: 'continuous' | 'adaptive'
  extras: boolean
  notes: string
}

export type TourStyleOption = { id: string; title: string; description: string }

export type TourAreaOption = {
  id: string
  title: string
  description: string
  ambience: string
  sound: string
  outfits: string[]
  shot_destinations: string[]
  destinations: string[]
}

export type TourThemeCatalog = {
  title: string
  styles: TourStyleOption[]
  areas: TourAreaOption[]
}

export type TourCatalog = {
  themes: Record<string, TourThemeCatalog>
  outfits: Record<string, string>
  products: Record<string, string>
  defaults: TourSettings
}

export type TourShot = {
  start: number
  end: number
  kind: string
  text: string
  description: string
}

export type TourSegmentSummary = {
  index: number
  position: number
  text: string
  duration: number
  speech_rate: number | null
  status: string
  frozen: boolean
  has_file: boolean
  theme: string
  style: string
  area: string
  area_title: string
  movement: string
  end_area: string
  route: string
  route_areas: string[]
  cut_policy: string
  cut_reason: string
  shot_end_area: string
  camera: string
  outfit_mode: string
  outfit_custom: string
  notes: string
  ending_pose: string
  action: string
  sound: string
  shots: TourShot[]
  prompt: string
}

export type TourPacingSummary = {
  duration: number
  target: number
  planned: number
  generation_segments: number
  note: string
  warning: string
}

export type TourRoutePlan = {
  segment_count: number
  total_duration: number
  style_title: string
  product_title: string
  stops: string[]
  route_text: string
}

export type TourSnapshot = {
  kind: 'tour_route'
  format_version: number
  task_id: string
  task_version: number
  route_version: number
  source: string
  style: string
  theme: string
  settings: TourSettings
  pacing: TourPacingSummary
  segments: TourSegmentSummary[]
  route_plan: TourRoutePlan
  digest: string
}

export type JmTourTaskSummary = {
  enabled: boolean
  locked: boolean
  segment_count: number
  frozen_segments: number[]
  pending_segments: number[]
}

export type TourHistorySnapshot =
  | TourSnapshot
  | {
      kind: 'tour_route_summary'
      digest: string
      route_plan: TourRoutePlan
    }

export type JmTourRouteVersion = {
  id: string
  route_version: number
  task_version: number
  source: string
  snapshot_digest: string
  snapshot: TourHistorySnapshot | null
  created_at: string
}

export type JmTourOperation = {
  id: string
  sequence: number
  kind: string
  before_task_version: number
  after_task_version: number
  before_route_version: number | null
  after_route_version: number
  before_snapshot: TourHistorySnapshot | null
  after_snapshot: TourHistorySnapshot | null
  updated_segments: number[]
  unchanged_segments: number[]
  summary: Record<string, unknown>
  created_at: string
}

export type JmTourDetail = {
  task_id: string
  enabled: boolean
  locked: boolean
  segment_count: number
  pending_segments: number[]
  frozen_segments: number[]
  settings: TourSettings | null
  route_version: number
  snapshot: TourSnapshot | null
  segments: TourSegmentSummary[]
  route_versions: JmTourRouteVersion[]
  operations: JmTourOperation[]
}

export type JmTourHistory = {
  task_id: string
  enabled: boolean
  route_version: number
  route_versions: JmTourRouteVersion[]
  operations: JmTourOperation[]
}

export const DEFAULT_TOUR_SETTINGS: TourSettings = {
  theme: 'factory',
  style: 'natural',
  route: 'theme',
  outfit_policy: 'base',
  product: 'auto',
  product_details: '',
  camera: 'follow',
  rhythm: 'auto',
  shot_pacing: 'adaptive',
  extras: true,
  notes: '',
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOf(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.length <= max ? value : undefined
}

function nonEmptyTextOf(value: unknown, max: number): string | undefined {
  const text = textOf(value, max)
  return text !== undefined && text.length > 0 ? text : undefined
}

function enumOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined
}

export function fallbackTourSettings(): TourSettings {
  return { ...DEFAULT_TOUR_SETTINGS }
}

export function parseTourSettings(value: unknown): TourSettings | undefined {
  if (!isPlainRecord(value)) return undefined
  const route = enumOf(value.route, ['auto', 'theme'] as const)
  const outfitPolicy = enumOf(value.outfit_policy, ['base', 'occasional'] as const)
  const camera = enumOf(value.camera, ['selfie', 'follow'] as const)
  const rhythm = enumOf(value.rhythm, ['auto', 'long', 'short'] as const)
  const pacing = enumOf(value.shot_pacing, ['continuous', 'adaptive'] as const)
  const theme = nonEmptyTextOf(value.theme, 64)
  const style = nonEmptyTextOf(value.style, 64)
  const product = nonEmptyTextOf(value.product, 64)
  const productDetails = textOf(value.product_details, 1000)
  const notes = textOf(value.notes, 1000)
  const extras = typeof value.extras === 'boolean' ? value.extras : undefined
  const fields = [route, outfitPolicy, camera, rhythm, pacing, theme, style, product, productDetails, extras]
  if (notes === undefined || fields.includes(undefined)) return undefined
  return {
    theme: theme!,
    style: style!,
    route: route!,
    outfit_policy: outfitPolicy!,
    product: product!,
    product_details: productDetails!,
    camera: camera!,
    rhythm: rhythm!,
    shot_pacing: pacing!,
    extras: extras!,
    notes,
  }
}

function numberArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined
  const numbers: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isSafeInteger(item) || item < 0) return undefined
    numbers.push(item)
  }
  return numbers
}

export function parseTourTaskSummary(value: unknown, segmentCount: number): JmTourTaskSummary {
  const fallback: JmTourTaskSummary = {
    enabled: false,
    locked: false,
    segment_count: segmentCount,
    frozen_segments: [],
    pending_segments: [],
  }
  if (!isPlainRecord(value)) return fallback
  const frozen = numberArray(value.frozen_segments)
  const pending = numberArray(value.pending_segments)
  if (
    typeof value.enabled !== 'boolean' ||
    typeof value.locked !== 'boolean' ||
    typeof value.segment_count !== 'number' ||
    frozen === undefined ||
    pending === undefined
  ) {
    return fallback
  }
  return {
    enabled: value.enabled,
    locked: value.locked,
    segment_count: value.segment_count,
    frozen_segments: frozen,
    pending_segments: pending,
  }
}

export type TourSettingsField = keyof TourSettings

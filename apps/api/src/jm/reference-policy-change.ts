import { activeGenerationRecord, type JmGenerationState } from './generation-types.ts'
import { JmError } from './errors.ts'
import { hasSameOutfit } from './tour/outfit.ts'
import { isFrozenSegment, readTourData } from './tour/segment-model.ts'
import {
  appliesToFirstSegment,
  outfitKeyOf,
  REFERENCE_LOCK_MESSAGE,
  type JmReferenceRole,
} from './reference-policy-base.ts'
import type { JmSegment } from './types.ts'

function isTourSegments(segments: readonly JmSegment[], tour?: boolean): boolean {
  if (tour !== undefined) return tour
  return readTourData(segments[0] ?? {}) !== null
}

export function assertReferenceRoleAllowed(role: JmReferenceRole, tour: boolean): void {
  if (role === 'location' && !tour) {
    throw new JmError('JM_REFERENCE_ROLE_INVALID', '场地参考仅适用于场景带看', 'invalid_jm_input')
  }
}

function affectedPositions(input: {
  segments: readonly JmSegment[]
  role: JmReferenceRole
  tour: boolean | undefined
}): number[] {
  const { segments, role } = input
  const tour = isTourSegments(segments, input.tour)
  assertReferenceRoleAllowed(role, tour)
  if (role === 'scene_image') return []
  const first = segments[0] ?? {}
  const positions: number[] = []
  const start = appliesToFirstSegment(role, tour) ? 0 : 1
  for (let position = start; position < segments.length; position += 1) {
    const item = segments[position]!
    if (role === 'wardrobe' && tour && !hasSameOutfit(first, item)) continue
    positions.push(position)
  }
  return positions
}

function withDependencies(segment: JmSegment, deps: Record<string, Record<string, unknown>>): JmSegment {
  return { ...segment, reference_dependencies: deps as unknown as JmSegment['reference_dependencies'] }
}

function dependenciesOf(segment: JmSegment): Record<string, Record<string, unknown>> {
  const raw = segment.reference_dependencies
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  return JSON.parse(JSON.stringify(raw)) as Record<string, Record<string, unknown>>
}

export function segmentDependency(segment: JmSegment, key: string): Record<string, unknown> | null {
  const deps = segment.reference_dependencies
  if (typeof deps !== 'object' || deps === null || Array.isArray(deps)) return null
  const entry = (deps as Record<string, unknown>)[key]
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null
  return entry as Record<string, unknown>
}

export type ReferenceChangePlan = {
  blocked: boolean
  message: string | null
  blockedIndexes: number[]
  staleIndexes: number[]
  unchangedIndexes: number[]
  segments: JmSegment[]
}

type ReferenceChangeContext = {
  mode: 'bind' | 'replace' | 'remove'
  nextRevision: number | undefined
  platformVersionId: string | undefined
  now: string
}

function blockedReferencePlan(segments: readonly JmSegment[], blockedIndexes: number[]): ReferenceChangePlan {
  return {
    blocked: true,
    message: REFERENCE_LOCK_MESSAGE,
    blockedIndexes,
    staleIndexes: [],
    unchangedIndexes: segments.map((_, position) => position),
    segments: segments as JmSegment[],
  }
}

function boundDependency(
  previous: Record<string, unknown>,
  context: ReferenceChangeContext,
): Record<string, unknown> {
  const next: Record<string, unknown> = {
    ...previous,
    revision: context.nextRevision ?? 1,
    platform_version_id: context.platformVersionId ?? null,
    stale: false,
    bound_at: context.now,
  }
  delete next.stale_reason
  delete next.stale_at
  return next
}

function replacedDependency(
  previous: Record<string, unknown>,
  context: ReferenceChangeContext,
): Record<string, unknown> {
  return {
    ...previous,
    revision: context.nextRevision ?? Number(previous.revision ?? 1) + 1,
    platform_version_id: context.platformVersionId ?? null,
    stale: true,
    stale_reason: 'reference_replaced',
    stale_at: context.now,
  }
}

function removedDependency(
  previous: Record<string, unknown>,
  context: ReferenceChangeContext,
): Record<string, unknown> {
  return {
    ...previous,
    stale: true,
    stale_reason: 'reference_removed',
    stale_at: context.now,
  }
}

function dependencyUpdate(
  previous: Record<string, unknown>,
  context: ReferenceChangeContext,
): { entry: Record<string, unknown>; stale: boolean } {
  if (context.mode === 'bind') return { entry: boundDependency(previous, context), stale: false }
  if (context.mode === 'replace') return { entry: replacedDependency(previous, context), stale: true }
  return { entry: removedDependency(previous, context), stale: true }
}

type ReferenceRound = {
  segments: readonly JmSegment[]
  spent?: number
  generationState?: JmGenerationState | null
  budgetRequests?: readonly { settledAmount: number }[]
}

function lockedPositions(round: ReferenceRound): number[] | null {
  const frozen = round.segments.flatMap((segment, i) => (isFrozenSegment(segment) ? [i] : []))
  const running = round.generationState && activeGenerationRecord(round.generationState)
  const charged = round.budgetRequests?.some((request) => request.settledAmount > 0)
  return frozen.length > 0 || (round.spent ?? 0) > 0 || charged || running ? frozen : null
}

export function referencesLocked(round: ReferenceRound): boolean {
  return lockedPositions(round) !== null
}

export function assertReferenceEditable(round: ReferenceRound): void {
  if (referencesLocked(round)) throw new JmError('JM_TASK_LOCKED', REFERENCE_LOCK_MESSAGE)
}

export function planReferenceChange(
  input: ReferenceRound & {
    role: JmReferenceRole
    mode: 'bind' | 'replace' | 'remove'
    nextRevision?: number
    platformVersionId?: string
    now: string
    tour?: boolean
  },
): ReferenceChangePlan {
  const { segments, role, mode, now } = input
  // 整轮锁定与草稿失效范围分开判断，首段和不同服装的回片也保护原任务。
  const blocked = lockedPositions(input)
  if (blocked) return blockedReferencePlan(segments, blocked)
  const candidates = affectedPositions({ segments, role, tour: input.tour })
  const context: ReferenceChangeContext = {
    mode,
    nextRevision: input.nextRevision,
    platformVersionId: input.platformVersionId,
    now,
  }
  const candidateSet = new Set(candidates)
  const nextSegments = segments.map((segment) => ({ ...segment }))
  const staleIndexes: number[] = []
  const unchangedIndexes: number[] = []
  for (let position = 0; position < nextSegments.length; position += 1) {
    if (!candidateSet.has(position)) {
      unchangedIndexes.push(position)
      continue
    }
    const segment = nextSegments[position]!
    const deps = dependenciesOf(segment)
    const previous = deps[role] ?? {}
    const update = dependencyUpdate(previous, context)
    deps[role] = update.entry
    nextSegments[position] = withDependencies(segment, deps)
    if (update.stale) staleIndexes.push(position)
    else unchangedIndexes.push(position)
  }
  return {
    blocked: false,
    message: null,
    blockedIndexes: [],
    staleIndexes,
    unchangedIndexes,
    segments: nextSegments,
  }
}

export type WardrobePlan = {
  blocked: boolean
  usedIndexes: number[]
  frozenAffectedIndexes: number[]
  unchangedIndexes: number[]
  applicableIndexes: number[]
  segments: JmSegment[]
}

export function planFirstSegmentWardrobe(input: {
  segments: readonly JmSegment[]
  extractionId: string
  sourceSha256: string
  platformVersionId: string
  now: string
}): WardrobePlan {
  const { segments, extractionId, sourceSha256, platformVersionId, now } = input
  const first = segments[0] ?? {}
  const applicableIndexes: number[] = []
  const usedIndexes: number[] = []
  const frozenAffectedIndexes: number[] = []
  const unchangedIndexes: number[] = []
  const nextSegments = segments.map((segment) => ({ ...segment }))
  for (let position = 1; position < nextSegments.length; position += 1) {
    const segment = nextSegments[position]!
    if (!hasSameOutfit(first, segment)) {
      unchangedIndexes.push(position)
      continue
    }
    applicableIndexes.push(position)
    if (isFrozenSegment(segment)) {
      frozenAffectedIndexes.push(position)
      unchangedIndexes.push(position)
      continue
    }
    const deps = dependenciesOf(segment)
    const previous = deps.first_segment_wardrobe
    const sameExtraction = previous?.extraction_id === extractionId
    deps.first_segment_wardrobe = {
      extraction_id: extractionId,
      source_sha256: sourceSha256,
      platform_version_id: platformVersionId,
      stale: sameExtraction ? false : previous !== undefined,
      ...(sameExtraction || previous === undefined ? {} : { stale_reason: 'first_segment_wardrobe_changed' }),
      updated_at: now,
    }
    nextSegments[position] = withDependencies(segment, deps)
    usedIndexes.push(position)
  }
  unchangedIndexes.unshift(0)
  unchangedIndexes.sort((left, right) => left - right)
  return {
    blocked: false,
    usedIndexes,
    frozenAffectedIndexes,
    unchangedIndexes,
    applicableIndexes,
    segments: nextSegments,
  }
}

export type WardrobeUsage = {
  index: number
  outfit_mode: string
  outfit_custom: string
  outfit_key: string
  same_outfit: boolean
  uses_first_segment_wardrobe: boolean
  stale: boolean
  stale_reason: string | null
  extraction_id: string | null
}

function stringFieldOf(dep: Record<string, unknown> | null, key: string): string | null {
  const value = dep?.[key]
  return typeof value === 'string' ? value : null
}

function wardrobeUsageOf(segment: JmSegment, position: number, first: JmSegment): WardrobeUsage {
  const tour = readTourData(segment)
  const key = outfitKeyOf(segment)
  const dep = segmentDependency(segment, 'first_segment_wardrobe')
  const sameOutfit = hasSameOutfit(first, segment)
  return {
    index: position,
    outfit_mode: tour ? tour.outfit_mode : 'base',
    outfit_custom: tour ? tour.outfit_custom : '',
    outfit_key: key,
    same_outfit: sameOutfit,
    uses_first_segment_wardrobe: sameOutfit && dep !== null,
    stale: dep?.stale === true,
    stale_reason: stringFieldOf(dep, 'stale_reason'),
    extraction_id: stringFieldOf(dep, 'extraction_id'),
  }
}

export function wardrobeUsages(segments: readonly JmSegment[]): WardrobeUsage[] {
  const first = segments[0] ?? {}
  const usages: WardrobeUsage[] = []
  for (let position = 1; position < segments.length; position += 1) {
    usages.push(wardrobeUsageOf(segments[position]!, position, first))
  }
  return usages
}

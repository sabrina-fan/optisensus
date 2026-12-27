import { JmError } from './errors.ts'
import { appliesToFirstSegment, JM_GENERATION_REFERENCE_ROLES } from './reference-policy-base.ts'
import type { JmReferenceRole } from './reference-policy-base.ts'
import { hasSameOutfit } from './tour/outfit.ts'
import type { JmTaskReferenceRecord, JmWardrobeExtractionRecord } from './reference-types.ts'
import { isFrozenSegment } from './tour/segment-model.ts'
import type { JmSegment, JmTaskRecord } from './types.ts'

type DependencyMap = Record<string, Record<string, unknown>>

type RoleDependencyInput = {
  deps: DependencyMap
  active: JmTaskReferenceRecord
  role: JmReferenceRole
  now: string
}

type WardrobeDependencyInput = {
  deps: DependencyMap
  extraction: JmWardrobeExtractionRecord | null
  sourceSha256: string | null
  now: string
}

export type ReferenceReconfirmPlan = {
  changed: boolean
  rebindsRole: boolean
  segments: JmSegment[]
  changedIndexes: number[]
  unchangedIndexes: number[]
}

export type ReferenceReconfirmInput = {
  segments: readonly JmSegment[]
  taskKind: JmTaskRecord['kind']
  references: readonly JmTaskReferenceRecord[]
  extraction: JmWardrobeExtractionRecord | null
  sourceSha256: string | null
  now: string
}

function referenceInvalid(message: string): JmError {
  return new JmError('JM_GENERATION_REFERENCE_INVALID', message)
}

function cloneSegments(segments: readonly JmSegment[]): JmSegment[] {
  return JSON.parse(JSON.stringify(segments)) as JmSegment[]
}

function dependenciesOf(segment: JmSegment): DependencyMap {
  const raw = segment.reference_dependencies
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  return JSON.parse(JSON.stringify(raw)) as DependencyMap
}

function withDependencies(segment: JmSegment, deps: DependencyMap): JmSegment {
  return {
    ...segment,
    reference_dependencies: deps as unknown as JmSegment['reference_dependencies'],
  }
}

function activeReference(
  references: readonly JmTaskReferenceRecord[],
  role: JmReferenceRole,
): JmTaskReferenceRecord | null {
  return references.find((entry) => entry.role === role && entry.status === 'active') ?? null
}

function roleApplicable(
  taskKind: JmTaskRecord['kind'],
  first: JmSegment | undefined,
  segment: JmSegment,
  role: JmReferenceRole,
): boolean {
  if (!first) return appliesToFirstSegment(role, taskKind === 'tour')
  if (role === 'location') return taskKind === 'tour'
  if (role !== 'wardrobe' || taskKind !== 'tour') return true
  return hasSameOutfit(first, segment)
}

function sameBinding(previous: Record<string, unknown> | undefined, active: JmTaskReferenceRecord): boolean {
  return (
    previous?.revision === active.revision &&
    previous.platform_version_id === active.processed.platformVersionId
  )
}

function roleDependencyCurrent(previous: Record<string, unknown>, active: JmTaskReferenceRecord): boolean {
  return (
    sameBinding(previous, active) &&
    previous.stale === false &&
    previous.stale_reason === undefined &&
    previous.stale_at === undefined
  )
}

function reconfirmedRoleDependency(input: RoleDependencyInput): boolean {
  const previous = input.deps[input.role] ?? null
  if (previous !== null && roleDependencyCurrent(previous, input.active)) return false
  const next: Record<string, unknown> = {
    ...previous,
    revision: input.active.revision,
    platform_version_id: input.active.processed.platformVersionId,
    stale: false,
    reconfirmed_at: input.now,
  }
  delete next.stale_reason
  delete next.stale_at
  input.deps[input.role] = next
  return true
}

function wardrobeDependencyCurrent(
  previous: Record<string, unknown>,
  extraction: JmWardrobeExtractionRecord,
  sourceSha256: string,
): boolean {
  return (
    previous.extraction_id === extraction.id &&
    previous.source_sha256 === sourceSha256 &&
    previous.platform_version_id === extraction.platformVersionId &&
    previous.stale === false &&
    previous.stale_reason === undefined
  )
}

function reconfirmWardrobeDependency(input: WardrobeDependencyInput): boolean {
  const previous = input.deps.first_segment_wardrobe ?? null
  if (input.extraction === null) {
    if (previous !== null) {
      throw referenceInvalid('首段上衣参考尚未提取或已失效，请先重新提取首段上衣参考')
    }
    return false
  }
  if (
    previous !== null &&
    input.sourceSha256 !== null &&
    wardrobeDependencyCurrent(previous, input.extraction, input.sourceSha256)
  ) {
    return false
  }
  const next: Record<string, unknown> = {
    ...previous,
    extraction_id: input.extraction.id,
    source_sha256: input.sourceSha256,
    platform_version_id: input.extraction.platformVersionId,
    stale: false,
    updated_at: input.now,
  }
  delete next.stale_reason
  input.deps.first_segment_wardrobe = next
  return true
}

function applyRoles(input: {
  deps: DependencyMap
  references: readonly JmTaskReferenceRecord[]
  taskKind: JmTaskRecord['kind']
  first: JmSegment | undefined
  segment: JmSegment
  now: string
}): { changed: boolean; rebindsRole: boolean } {
  let changed = false
  let rebindsRole = false
  for (const role of JM_GENERATION_REFERENCE_ROLES) {
    if (!roleApplicable(input.taskKind, input.first, input.segment, role)) continue
    const active = activeReference(input.references, role)
    if (active === null) {
      if (input.deps[role] !== undefined) {
        throw referenceInvalid(`参考${role}已移除但分段仍依赖，请重新绑定参考后再确认`)
      }
      continue
    }
    // 替换时已写入新修订号和资产版本。清除该版本的待确认标记不会更换任务素材。
    rebindsRole ||= !sameBinding(input.deps[role], active)
    if (reconfirmedRoleDependency({ deps: input.deps, active, role, now: input.now })) {
      changed = true
    }
  }
  return { changed, rebindsRole }
}

function sameOutfitAsFirst(first: JmSegment | undefined, segment: JmSegment): boolean {
  return first !== undefined && hasSameOutfit(first, segment)
}

function applySegment(input: {
  segment: JmSegment
  taskKind: JmTaskRecord['kind']
  first: JmSegment | undefined
  references: readonly JmTaskReferenceRecord[]
  extraction: JmWardrobeExtractionRecord | null
  sourceSha256: string | null
  now: string
}): { segment: JmSegment; changed: boolean; rebindsRole: boolean } {
  const deps = dependenciesOf(input.segment)
  const roles = applyRoles({ ...input, deps })
  let changed = roles.changed
  if (
    input.taskKind === 'tour' &&
    sameOutfitAsFirst(input.first, input.segment) &&
    reconfirmWardrobeDependency({
      deps,
      extraction: input.extraction,
      sourceSha256: input.sourceSha256,
      now: input.now,
    })
  ) {
    changed = true
  }
  return {
    segment: changed ? withDependencies(input.segment, deps) : input.segment,
    changed,
    rebindsRole: roles.rebindsRole,
  }
}

function roleNeedsReconfirm(
  deps: DependencyMap,
  references: readonly JmTaskReferenceRecord[],
  role: JmReferenceRole,
): boolean {
  const previous = deps[role] ?? null
  const active = activeReference(references, role)
  if (active === null) return previous !== null
  if (previous === null) return true
  return !roleDependencyCurrent(previous, active)
}

function wardrobeNeedsReconfirm(
  deps: DependencyMap,
  extraction: JmWardrobeExtractionRecord | null,
  sourceSha256: string | null,
): boolean {
  const previous = deps.first_segment_wardrobe ?? null
  if (extraction === null) return previous !== null
  if (previous === null || sourceSha256 === null) return true
  return !wardrobeDependencyCurrent(previous, extraction, sourceSha256)
}

function segmentNeedsReconfirm(
  input: ReferenceReconfirmInput,
  position: number,
  first: JmSegment | undefined,
): boolean {
  const segment = input.segments[position]!
  const deps = dependenciesOf(segment)
  const rolesPending = JM_GENERATION_REFERENCE_ROLES.some(
    (role) =>
      roleApplicable(input.taskKind, first, segment, role) &&
      roleNeedsReconfirm(deps, input.references, role),
  )
  const wardrobePending =
    input.taskKind === 'tour' &&
    sameOutfitAsFirst(first, segment) &&
    wardrobeNeedsReconfirm(deps, input.extraction, input.sourceSha256)
  return rolesPending || wardrobePending
}

export function pendingReconfirmIndexes(input: ReferenceReconfirmInput): number[] {
  const indexes: number[] = []
  const first = input.segments[0]
  for (let position = 0; position < input.segments.length; position += 1) {
    if (isFrozenSegment(input.segments[position]!)) continue
    if (segmentNeedsReconfirm(input, position, position === 0 ? undefined : first)) indexes.push(position)
  }
  return indexes
}

export function planReferenceReconfirm(input: ReferenceReconfirmInput): ReferenceReconfirmPlan {
  const nextSegments = cloneSegments(input.segments)
  const first = nextSegments[0]
  let rebindsRole = false
  const changedIndexes: number[] = []
  const unchangedIndexes: number[] = []
  for (let position = 0; position < nextSegments.length; position += 1) {
    const segment = nextSegments[position]!
    if (isFrozenSegment(segment)) {
      unchangedIndexes.push(position)
      continue
    }
    const applied = applySegment({
      segment,
      taskKind: input.taskKind,
      first: position === 0 ? undefined : first,
      references: input.references,
      extraction: input.extraction,
      sourceSha256: input.sourceSha256,
      now: input.now,
    })
    rebindsRole ||= applied.rebindsRole
    nextSegments[position] = applied.segment
    if (applied.changed) changedIndexes.push(position)
    else unchangedIndexes.push(position)
  }
  return {
    rebindsRole,
    changed: changedIndexes.length > 0,
    segments: nextSegments,
    changedIndexes,
    unchangedIndexes,
  }
}

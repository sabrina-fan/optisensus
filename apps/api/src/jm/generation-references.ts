import { JmError } from './errors.ts'
import type { JmGenerationReferenceRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { appliesToFirstSegment, type JmGenerationReferenceRole } from './reference-policy-base.ts'
import { segmentDependency } from './reference-policy.ts'
import type { JmTaskReferenceRecord, JmWardrobeExtractionRecord } from './reference-types.ts'
import { JM_TAIL_FRAME_CONTENT_TYPE } from './tail-frame.ts'
import type { JmSegment, JmTaskMediaRecord, JmTaskRecord, JmTailFrameState } from './types.ts'

type RoleLabelMap = Record<JmGenerationReferenceRole, string>

const ROLE_LABELS: RoleLabelMap = { person: '人物', product: '产品', location: '场地', wardrobe: '服装' }

type ReferenceInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  segment: JmSegment
  position: number
  hasActive: boolean
  media: { person: JmTaskMediaRecord; voice: JmTaskMediaRecord }
}

type RoleReferenceInput = ReferenceInput & {
  references: readonly JmTaskReferenceRecord[]
  role: JmGenerationReferenceRole
}

type DependencyCheckInput = {
  dep: Record<string, unknown> | null
  active: JmTaskReferenceRecord | null
  role: JmGenerationReferenceRole
  position: number
  hasActive: boolean
}

type WardrobeCheckInput = {
  dep: Record<string, unknown> | null
  extraction: JmWardrobeExtractionRecord
  sourceSha: string
  position: number
  hasActive: boolean
}

function referenceInvalid(message: string): JmError {
  return new JmError('JM_GENERATION_REFERENCE_INVALID', message)
}

function segmentLabel(position: number): string {
  return `第${position + 1}段`
}

function activeReference(
  references: readonly JmTaskReferenceRecord[],
  role: JmGenerationReferenceRole,
): JmTaskReferenceRecord | null {
  return references.find((entry) => entry.role === role && entry.status === 'active') ?? null
}

function roleApplicable(input: RoleReferenceInput): boolean {
  const tour = input.task.kind === 'tour'
  if (input.position === 0) return appliesToFirstSegment(input.role, tour)
  return tour ? input.role !== 'wardrobe' : input.role !== 'location'
}

// Older tour bindings recorded the initial product at task level only for the opening shot.
// A replacement must go through segment reconfirmation, even if the asset still exists.
function openingProductBinding(input: RoleReferenceInput, active: JmTaskReferenceRecord) {
  if (input.position !== 0 || input.task.kind !== 'tour' || input.role !== 'product') return false
  const latest = active.history.at(-1)
  return (
    latest?.event === 'bound' &&
    latest.revision === active.revision &&
    latest.platformVersionId === active.processed.platformVersionId
  )
}

function staleDependencyMessage(input: DependencyCheckInput): string {
  const label = ROLE_LABELS[input.role]
  const where = segmentLabel(input.position)
  if (input.dep?.stale_reason === 'reference_removed') {
    return `${where}${label}参考已移除，请重新绑定参考并重新确认后再生成`
  }
  return `${where}${label}参考已变更，请重新确认参考后再生成`
}

function dependencyMatches(dep: Record<string, unknown>, active: JmTaskReferenceRecord): boolean {
  return dep.revision === active.revision && dep.platform_version_id === active.processed.platformVersionId
}

function assertDependencyState(input: DependencyCheckInput): void {
  const label = ROLE_LABELS[input.role]
  const where = segmentLabel(input.position)
  if (input.dep?.stale === true) throw referenceInvalid(staleDependencyMessage(input))
  if (input.active === null) {
    if (input.dep !== null) {
      throw referenceInvalid(`${where}${label}参考已移除或失效，请重新绑定参考并重新确认后再生成`)
    }
    return
  }
  if (input.dep === null) {
    if (!input.hasActive) {
      throw referenceInvalid(`${where}${label}参考尚未确认，请重新确认参考后再生成`)
    }
    return
  }
  if (!dependencyMatches(input.dep, input.active) && !input.hasActive) {
    throw referenceInvalid(`${where}${label}参考与当前确认版本不一致，请重新确认参考后再生成`)
  }
}

function boundReferenceRecord(
  role: JmGenerationReferenceRole,
  active: JmTaskReferenceRecord,
): JmGenerationReferenceRecord {
  const processed = active.processed
  return {
    role: 'reference',
    label: role,
    platformVersionId: processed.platformVersionId,
    digest: processed.sha256,
    mediaType: processed.contentType,
    referenceId: active.id,
    referenceRevision: active.revision,
    holderId: processed.holderId,
  }
}

// Tour identity is bound to the task. Older opening shots only record product and
// location dependencies, while person replacements require confirmation on later shots.
function openingTourPerson(input: RoleReferenceInput): JmGenerationReferenceRecord | null {
  const active = activeReference(input.references, 'person')
  if (!active && input.references.some((entry) => entry.role === 'person')) {
    throw referenceInvalid('带看人物参考已移除，请重新绑定参考并重新确认后再生成')
  }
  if (!active && !segmentDependency(input.segment, 'person')) return null
  for (const [position, segment] of input.task.segments.entries()) {
    const dep = segmentDependency(segment, 'person')
    if (dep !== null) {
      assertDependencyState({ dep, active, role: 'person', position, hasActive: false })
    }
  }
  return active === null ? null : boundReferenceRecord('person', active)
}

function roleReference(input: RoleReferenceInput): JmGenerationReferenceRecord | null {
  if (input.position === 0 && input.task.kind === 'tour' && input.role === 'person') {
    return openingTourPerson(input)
  }
  if (!roleApplicable(input)) return null
  const active = activeReference(input.references, input.role)
  const dep = segmentDependency(input.segment, input.role)
  if (dep === null && active && openingProductBinding(input, active))
    return boundReferenceRecord(input.role, active)
  assertDependencyState({
    dep,
    active,
    role: input.role,
    position: input.position,
    hasActive: input.hasActive,
  })
  return active === null ? null : boundReferenceRecord(input.role, active)
}

function libraryPersonReference(media: JmTaskMediaRecord): JmGenerationReferenceRecord {
  return {
    role: 'reference',
    label: 'person',
    platformVersionId: media.platformVersionId,
    digest: media.sha256,
    mediaType: media.contentType,
  }
}

function voiceReference(media: JmTaskMediaRecord): JmGenerationReferenceRecord {
  return {
    role: 'audio_reference',
    label: 'voice',
    platformVersionId: media.platformVersionId,
    digest: media.sha256,
    mediaType: media.contentType,
  }
}

function wardrobeDependencyMatches(
  dep: Record<string, unknown>,
  extraction: JmWardrobeExtractionRecord,
  sourceSha: string,
): boolean {
  return (
    dep.extraction_id === extraction.id &&
    dep.source_sha256 === sourceSha &&
    dep.platform_version_id === extraction.platformVersionId
  )
}

function assertWardrobeDependency(input: WardrobeCheckInput): void {
  const where = segmentLabel(input.position)
  if (input.dep?.stale === true) {
    throw referenceInvalid(`${where}首段上衣参考已变更，请重新确认后再生成`)
  }
  if (wardrobeDependencyMatches(input.dep ?? {}, input.extraction, input.sourceSha)) return
  if (input.hasActive) return
  if (input.dep === null) {
    throw referenceInvalid(`${where}首段上衣参考尚未确认，请重新确认后再生成`)
  }
  throw referenceInvalid(`${where}首段上衣参考与当前提取不一致，请重新确认后再生成`)
}

async function currentWardrobeExtraction(input: ReferenceInput): Promise<{
  extraction: JmWardrobeExtractionRecord
  sourceSha: string
}> {
  const source = input.task.tailFrameState?.source ?? null
  if (source === null) {
    throw new JmError('JM_FIRST_SEGMENT_REQUIRED', '请先准备首段成片或权威首段输入以提取首段上衣参考')
  }
  const extraction = await input.deps.store.latestWardrobeExtractionForSource(
    input.task.id,
    input.context.scope,
    source.sha256,
  )
  if (extraction !== null) return { extraction, sourceSha: source.sha256 }
  const previous = await input.deps.store.latestWardrobeExtraction(input.task.id, input.context.scope)
  if (previous !== null) {
    throw referenceInvalid('首段视频已更换，旧首段上衣参考已失效，请重新提取并确认后再生成')
  }
  throw referenceInvalid('同服装带看段需先提取首段上衣参考并确认后再生成')
}

function wardrobeReferenceRecord(extraction: JmWardrobeExtractionRecord): JmGenerationReferenceRecord {
  return {
    role: 'reference',
    label: 'first_segment_wardrobe',
    platformVersionId: extraction.platformVersionId,
    digest: extraction.imageSha256,
    mediaType: JM_TAIL_FRAME_CONTENT_TYPE,
    extractionId: extraction.id,
    holderId: extraction.holderId,
    sourceVersionId: extraction.sourceVersionId,
    cropVersion: extraction.cropVersion,
  }
}

export async function firstSegmentWardrobeReference(
  input: ReferenceInput,
): Promise<JmGenerationReferenceRecord> {
  const { extraction, sourceSha } = await currentWardrobeExtraction(input)
  const dep = segmentDependency(input.segment, 'first_segment_wardrobe')
  assertWardrobeDependency({
    dep,
    extraction,
    sourceSha,
    position: input.position,
    hasActive: input.hasActive,
  })
  return wardrobeReferenceRecord(extraction)
}

export async function generationReferences(
  input: ReferenceInput,
  tail: JmTailFrameState['cache'] = null,
): Promise<JmGenerationReferenceRecord[]> {
  const references = await input.deps.store.taskReferences(input.task.id, input.context.scope)
  const result: JmGenerationReferenceRecord[] = []
  const person = roleReference({ ...input, references, role: 'person' })
  result.push(person ?? libraryPersonReference(input.media.person))
  if (tail) {
    result.push({
      role: 'reference',
      label: 'tail_frame',
      platformVersionId: tail.platformVersionId,
      digest: tail.imageSha256,
      mediaType: JM_TAIL_FRAME_CONTENT_TYPE,
    })
  }
  result.push(voiceReference(input.media.voice))
  const product = roleReference({ ...input, references, role: 'product' })
  if (product !== null) result.push(product)
  const detail = roleReference({
    ...input,
    references,
    role: input.task.kind === 'tour' ? 'location' : 'wardrobe',
  })
  if (detail !== null) result.push(detail)
  return result
}

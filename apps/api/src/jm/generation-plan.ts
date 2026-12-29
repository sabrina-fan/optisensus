import { assertVideoPlan } from './model-video.ts'
import type { ModelCapabilityView } from '../mp-005-views.ts'
import { normalizeModelParameters } from './model-params.ts'
import { segmentGenerationProfile } from './budget-estimate.ts'
import type { JmGenerationMode } from './budget-estimate-types.ts'
import { JmError } from './errors.ts'
import { firstSegmentWardrobeReference, generationReferences } from './generation-references.ts'
import type { JmGenerationContinuity, JmGenerationReferenceRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { promptFor } from './prompt-rules.ts'
import type { JmSegmentVersionRecord } from './segment-types.ts'
import { segmentStateForTask } from './segment-views.ts'
import { isTailCacheValid, tailFramePolicyFingerprint } from './tail-frame.ts'
import { prepareTourGeneration } from './tour/generation.ts'
import { hasSameOutfit } from './tour/outfit.ts'
import { readTourData } from './tour/segment-model.ts'
import type { JmSegment, JmTaskMediaRecord, JmTaskRecord, JmTailFrameState } from './types.ts'

type SegmentState = ReturnType<typeof segmentStateForTask>

export type GenerationPlan = {
  prompt: string
  references: JmGenerationReferenceRecord[]
  continuity: JmGenerationContinuity | null
  durationSec: number
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  mode: JmGenerationMode
}

export function segmentPosition(task: JmTaskRecord, segmentIndex: number): number {
  const position = task.segments.findIndex((segment, index) => {
    const idx =
      typeof segment.index === 'number' && Number.isInteger(segment.index) ? segment.index : index + 1
    return idx === segmentIndex
  })
  if (position < 0) throw new JmError('JM_SEGMENTS_INVALID', `第${segmentIndex}段不存在`)
  return position
}

function segmentDurationOf(segment: JmSegment): number {
  const duration = segment.duration
  if (typeof duration !== 'number' || !Number.isInteger(duration) || duration <= 0) {
    throw new JmError('JM_SEGMENTS_INVALID', '分段时长无效')
  }
  return duration
}

export function activeVersionFor(
  versions: readonly JmSegmentVersionRecord[],
  position: number,
): JmSegmentVersionRecord | null {
  return versions.find((version) => version.segmentIndex === position && version.isActive) ?? null
}

type Outfit = { mode: string; custom: string }

function outfitOf(data: { outfit_mode: string; outfit_custom: string }): Outfit {
  return {
    mode: data.outfit_mode.trim().length > 0 ? data.outfit_mode.trim() : 'base',
    custom: data.outfit_custom.trim(),
  }
}

function requireConfirmedSegment(state: SegmentState, index: number, message: string): void {
  const segment = state.segments[index]
  if (!segment || segment.activeVersionId === null || segment.state !== 'confirmed') {
    throw new JmError('JM_SEGMENT_REVIEW_REQUIRED', message)
  }
}

function tailReferenceError(tail: JmTailFrameState | null): JmError {
  if ((tail?.invalidatedAt ?? null) === null) {
    return new JmError('JM_TAIL_FRAME_REQUIRED', '请先提取第一段尾帧后再生成后续段')
  }
  return new JmError(
    'JM_GENERATION_REFERENCE_INVALID',
    '首段视频已更换，旧尾帧缓存已失效，请重新确认首段并提取尾帧',
  )
}

function requireTailCache(
  task: JmTaskRecord,
  context: JmProjectContext,
): NonNullable<JmTailFrameState['cache']> {
  const tail = task.tailFrameState
  const source = tail?.source ?? null
  if (!source) throw new JmError('JM_TAIL_FRAME_REQUIRED', '请先提取第一段尾帧后再生成后续段')
  const cache = tail?.cache ?? null
  if (!cache) throw tailReferenceError(tail)
  const policyFingerprint = tailFramePolicyFingerprint({
    scope: {
      ownerNamespace: context.scope.ownerNamespace,
      workspaceId: context.scope.workspaceId,
      workbench: context.scope.workbench,
      projectId: context.scope.projectId,
      userId: context.userId,
    },
    source,
  })
  if (!isTailCacheValid(tail, source, policyFingerprint)) {
    throw new JmError('JM_GENERATION_REFERENCE_INVALID', '第一段尾帧缓存已失效，请重新提取尾帧')
  }
  return cache
}

function assertTailMatchesFirst(
  versions: readonly JmSegmentVersionRecord[],
  cache: NonNullable<JmTailFrameState['cache']>,
): void {
  const firstActive = activeVersionFor(versions, 0)
  const matches =
    firstActive !== null &&
    cache.sourceVersionId === firstActive.platformVersionId &&
    cache.sourceSha256 === firstActive.sha256
  if (!matches) {
    throw new JmError(
      'JM_GENERATION_REFERENCE_INVALID',
      '尾帧缓存与当前首段版本不一致。请先绑定当前首段的原版本，再提取尾帧。手动导入时请使用该分段的原上传编号，重新上传同一文件会产生新版本。',
    )
  }
}

type PlanInput = {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  segment: JmSegment
  position: number
  segmentIndex: number
  versions: readonly JmSegmentVersionRecord[]
  state: SegmentState
  durationSec: number
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  mode: JmGenerationMode
  hasActive: boolean
  media: { person: JmTaskMediaRecord; voice: JmTaskMediaRecord }
}

async function narrationPlan(input: PlanInput): Promise<GenerationPlan> {
  const { task, segment, position, segmentIndex, versions, state } = input
  const prompt = promptFor(task, { ...segment, index: segmentIndex })
  let cache: NonNullable<JmTailFrameState['cache']> | null = null
  if (position > 0) {
    requireConfirmedSegment(
      state,
      position - 1,
      `第${position}段需先完成复核确认后才能生成第${segmentIndex}段`,
    )
    requireConfirmedSegment(state, 0, '第1段需先完成复核确认后才能生成后续段')
    cache = requireTailCache(task, input.context)
    assertTailMatchesFirst(versions, cache)
  }
  const references = await generationReferences(input, cache)
  return {
    prompt,
    references,
    continuity: null,
    durationSec: input.durationSec,
    resolution: input.resolution,
    aspectRatio: input.aspectRatio,
    mode: input.mode,
  }
}

type TourContext = {
  outfit: Outfit
  previousActive: JmSegmentVersionRecord | null
  previousOutfit: Outfit | null
  sameOutfit: boolean
}

function tourContext(input: {
  task: JmTaskRecord
  state: SegmentState
  position: number
  segmentIndex: number
  outfit: Outfit
  versions: readonly JmSegmentVersionRecord[]
}): TourContext {
  const { task, state, position, segmentIndex, outfit, versions } = input
  if (position === 0) {
    return { outfit, previousActive: null, previousOutfit: null, sameOutfit: false }
  }
  requireConfirmedSegment(state, position - 1, `第${position}段需先完成复核确认后才能生成第${segmentIndex}段`)
  const previousActive = activeVersionFor(versions, position - 1)
  if (!previousActive) {
    throw new JmError('JM_SEGMENT_REVIEW_REQUIRED', `第${position}段缺少已确认成片`)
  }
  const previousData = readTourData(task.segments[position - 1]!)
  if (!previousData) {
    throw new JmError('JM_TOUR_PLAN_INVALID', '前一段缺少场景分镜，请保存文案重新规划')
  }
  const previousOutfit = outfitOf(previousData)
  const sameOutfit = hasSameOutfit(task.segments[position - 1]!, task.segments[position]!, task.wardrobe)
  return { outfit, previousActive, previousOutfit, sameOutfit }
}

function tourContinuity(position: number, context: TourContext): JmGenerationContinuity | null {
  if (position === 0 || context.previousOutfit === null) return null
  return {
    outfitMode: context.outfit.mode,
    outfitCustom: context.outfit.custom,
    previousOutfitMode: context.previousOutfit.mode,
    previousOutfitCustom: context.previousOutfit.custom,
    sameOutfit: context.sameOutfit,
    previousSegmentIndex: position,
    previousVersionId: context.previousActive ? context.previousActive.id : null,
    referenceIncluded: false,
  }
}

async function tourPlan(input: PlanInput): Promise<GenerationPlan> {
  const { task, segment, position, segmentIndex, versions, state } = input
  const data = readTourData(segment)
  if (!data) throw new JmError('JM_TOUR_PLAN_INVALID', '本段缺少场景分镜，请保存文案重新规划')
  const context = tourContext({
    task,
    state,
    position,
    segmentIndex,
    outfit: outfitOf(data),
    versions,
  })
  const bound = await generationReferences(input)
  const prepared = prepareTourGeneration({
    task,
    position,
    hasProductReference: bound.some((r) => r.label === 'product'),
    hasLocationReference: bound.some((r) => r.label === 'location'),
  })
  if (prepared.useFirstWardrobe) bound.push(await firstSegmentWardrobeReference(input))
  const references = prepared.referenceOrder.map((label) => {
    const found = bound.find((r) => r.label === label)
    if (!found) throw new JmError('JM_GENERATION_REFERENCE_INVALID', '带看参考未就绪，请确认参考后再生成')
    return found
  })
  return {
    prompt: prepared.prompt,
    references,
    continuity: tourContinuity(position, context),
    durationSec: input.durationSec,
    resolution: input.resolution,
    aspectRatio: input.aspectRatio,
    mode: input.mode,
  }
}

export async function buildPlan(input: {
  deps: JmOperationDeps
  context: JmProjectContext
  task: JmTaskRecord
  segment: JmSegment
  position: number
  segmentIndex: number
  versions: readonly JmSegmentVersionRecord[]
  media: { person: JmTaskMediaRecord; voice: JmTaskMediaRecord }
}): Promise<GenerationPlan> {
  const { deps, context, task, segment, position, segmentIndex, versions, media } = input
  const [reviews, confirmations] = await Promise.all([
    deps.store.segmentReviewsForTask(task.id, context.scope),
    deps.store.segmentConfirmationsForTask(task.id, context.scope),
  ])
  const state = segmentStateForTask(task, versions, reviews, confirmations)
  const durationSec = segmentDurationOf(segment)
  const profile = segmentGenerationProfile(task.kind, segmentIndex, task.modelParameters)
  const common: PlanInput = {
    deps,
    context,
    task,
    segment,
    position,
    segmentIndex,
    versions,
    state,
    durationSec,
    resolution: profile.resolution,
    aspectRatio: profile.aspectRatio,
    mode: profile.mode,
    hasActive: activeVersionFor(versions, position) !== null,
    media,
  }
  if (task.kind === 'narration') return narrationPlan(common)
  return tourPlan(common)
}

export function generationParameters(
  task: Pick<JmTaskRecord, 'id' | 'modelParameters'>,
  model: ModelCapabilityView,
  plan: GenerationPlan,
) {
  const normalized = normalizeModelParameters(model.parameters, {
    ...task.modelParameters,
    prompt: plan.prompt,
    durationSec: plan.durationSec,
    ...(Object.hasOwn(model.parameters, 'draft') ? { draft: plan.mode === 'draft' } : {}),
    ...(model.parameters.omniReferenceTaskType ? { omniReferenceTaskType: 'reference' } : {}),
  })
  if (!normalized.ok) {
    throw new JmError('JM_MODEL_PARAMETERS_INVALID', normalized.message, 'invalid_jm_input')
  }
  assertVideoPlan(model, { ...plan, parameters: normalized.value }, task.id)
  return normalized.value
}

import { segmentGenerationProfile } from './budget-estimate.ts'
import type { JmGenerationMode } from './budget-estimate-types.ts'
import { JmError } from './errors.ts'
import { generationReferences } from './generation-references.ts'
import type { JmGenerationContinuity, JmGenerationReferenceRecord } from './generation-types.ts'
import type { JmOperationDeps, JmProjectContext } from './ops-shared.ts'
import { promptFor } from './prompt-rules.ts'
import type { JmSegmentVersionRecord } from './segment-types.ts'
import { segmentStateForTask } from './segment-views.ts'
import { isTailCacheValid, tailFramePolicyFingerprint, JM_TAIL_FRAME_CONTENT_TYPE } from './tail-frame.ts'
import { DEFAULTS } from './tour/catalog-options.ts'
import { buildWork, readTourData } from './tour/segment-model.ts'
import { buildPrompt } from './tour/rules.ts'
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

function outfitText(outfit: Outfit): string {
  if (outfit.custom.length > 0) return outfit.custom
  if (outfit.mode === 'base') return '基础服装'
  return outfit.mode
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
      '尾帧缓存与当前首段版本不一致，请重新确认首段并提取尾帧',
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

function referencesFor(input: PlanInput): Promise<JmGenerationReferenceRecord[]> {
  return generationReferences({
    deps: input.deps,
    context: input.context,
    task: input.task,
    segment: input.segment,
    position: input.position,
    hasActive: input.hasActive,
    media: input.media,
  })
}

async function narrationPlan(input: PlanInput): Promise<GenerationPlan> {
  const { task, segment, position, segmentIndex, versions, state } = input
  const prompt = promptFor(
    {
      shootingMode: task.shootingMode,
      wardrobe: task.wardrobe,
      scene: task.scene,
      segments: task.segments,
    },
    { ...segment, index: segmentIndex },
  )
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
  const references = await referencesFor(input)
  if (cache !== null) {
    references.push({
      role: 'reference',
      label: 'tail_frame',
      platformVersionId: cache.platformVersionId,
      digest: cache.imageSha256,
      mediaType: JM_TAIL_FRAME_CONTENT_TYPE,
    })
  }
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
  const sameOutfit = outfit.mode === previousOutfit.mode && outfit.custom === previousOutfit.custom
  return { outfit, previousActive, previousOutfit, sameOutfit }
}

function tourBasePrompt(task: JmTaskRecord, segment: JmSegment, position: number): string {
  const override = typeof segment.prompt_override === 'string' ? segment.prompt_override.trim() : ''
  if (override.length > 0) return segment.prompt_override as string
  if (typeof segment.prompt === 'string' && segment.prompt.trim().length > 0) return segment.prompt
  const work = buildWork(task.segments)
  const settings = task.tourSettings ?? { ...DEFAULTS }
  return buildPrompt(work, work[position]!, settings, task.script)
}

function tourPlanPrompt(
  task: JmTaskRecord,
  segment: JmSegment,
  position: number,
  context: TourContext,
): string {
  const prompt = tourBasePrompt(task, segment, position)
  if (position === 0 || context.sameOutfit || context.previousOutfit === null) return prompt
  return (
    `${prompt}\n【换装】本段服装：${outfitText(context.outfit)}（前段：${outfitText(context.previousOutfit)}），` +
    `与前段服装不同，不引用前段视频。`
  )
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
    referenceIncluded: context.sameOutfit,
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
  const references = await referencesFor(input)
  if (position > 0 && context.sameOutfit && context.previousActive) {
    references.push({
      role: 'reference',
      label: 'previous_segment',
      platformVersionId: context.previousActive.platformVersionId,
      digest: context.previousActive.sha256,
      mediaType:
        context.previousActive.contentType.length > 0 ? context.previousActive.contentType : 'video/mp4',
      segmentIndex: segmentIndex - 1,
    })
  }
  return {
    prompt: tourPlanPrompt(task, segment, position, context),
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

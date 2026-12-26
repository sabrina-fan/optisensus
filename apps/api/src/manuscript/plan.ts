import { ManuscriptError } from './errors.ts'
import { codePointLength, roundHalfEven, secondsOf } from './numbers.ts'
import {
  MANUSCRIPT_DEFAULT_DURATION_SECONDS,
  MANUSCRIPT_DEFAULT_LABEL,
  MANUSCRIPT_MAX_INSERTION_SECONDS,
  MANUSCRIPT_MAX_INSERTIONS,
  MANUSCRIPT_MAX_LABEL_CHARS,
  MANUSCRIPT_NEAR_END_FACTOR,
  type InsertionInput,
  type InsertionPlanSegment,
  type ManuscriptAssetRef,
  type ManuscriptInsertion,
  type ManuscriptPlan,
  type ManuscriptPlanSegment,
  type ManuscriptTimeline,
} from './types.ts'

const INSERTION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/u

export function insertionAssetKey(assetId: string, versionId: string): string {
  return `${assetId}\u0000${versionId}`
}

function insertionIdOf(input: InsertionInput, index: number, used: Set<string>): string {
  const id = input.id ?? `ins_${index + 1}`
  if (!INSERTION_ID_PATTERN.test(id) || used.has(id)) {
    throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '请求参数不合法')
  }
  used.add(id)
  return id
}

function labelOf(input: InsertionInput): string {
  const raw = input.label ?? ''
  if (typeof raw !== 'string' || codePointLength(raw) > MANUSCRIPT_MAX_LABEL_CHARS) {
    throw new ManuscriptError('MANUSCRIPT_INSERTION_LABEL_INVALID', '图片说明最多 32 个字。')
  }
  const collapsed = raw.replace(/\s+/gu, ' ').trim()
  if (collapsed.length === 0) return MANUSCRIPT_DEFAULT_LABEL
  if (codePointLength(collapsed) > MANUSCRIPT_MAX_LABEL_CHARS) {
    throw new ManuscriptError('MANUSCRIPT_INSERTION_LABEL_INVALID', '图片说明最多 32 个字。')
  }
  return collapsed
}

function validateAtSeconds(atSeconds: number): void {
  if (
    typeof atSeconds !== 'number' ||
    !Number.isFinite(atSeconds) ||
    atSeconds < 0 ||
    atSeconds >= MANUSCRIPT_MAX_INSERTION_SECONDS
  ) {
    throw new ManuscriptError('MANUSCRIPT_TIMING_INVALID', '截图时间无效。')
  }
}

function validateDurationSeconds(durationSeconds: number): void {
  if (
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    durationSeconds > MANUSCRIPT_MAX_INSERTION_SECONDS
  ) {
    throw new ManuscriptError('MANUSCRIPT_TIMING_INVALID', '插图时长无效。')
  }
}

function timingOf(
  input: InsertionInput,
  timeline: ManuscriptTimeline,
): {
  atSeconds: number
  durationSeconds: number
  startFrame: number
  endFrame: number
} {
  const { atSeconds } = input
  validateAtSeconds(atSeconds)
  const durationSeconds = input.durationSeconds ?? MANUSCRIPT_DEFAULT_DURATION_SECONDS
  validateDurationSeconds(durationSeconds)
  if (atSeconds * timeline.fps >= timeline.frameCount) {
    throw new ManuscriptError('MANUSCRIPT_INSERTION_TIME_EXCEEDED', '截图时间超过配音时长，请修改后再生成。')
  }
  const startFrame = Math.min(timeline.frameCount - 1, roundHalfEven(atSeconds * timeline.fps))
  const durationFrames = roundHalfEven(durationSeconds * timeline.fps)
  if (durationFrames < 1) {
    throw new ManuscriptError('MANUSCRIPT_TIMING_INVALID', '插图时长无效。')
  }
  const clippedEnd = Math.min(timeline.frameCount, startFrame + durationFrames)
  return {
    atSeconds,
    durationSeconds,
    startFrame,
    endFrame: clippedEnd,
  }
}

function finalizeTimings(insertions: ManuscriptInsertion[], timeline: ManuscriptTimeline): void {
  const sorted = [...insertions].sort((left, right) => left.startFrame - right.startFrame)
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1]
    const current = sorted[index]
    if (previous && current && previous.endFrame > current.startFrame) {
      throw new ManuscriptError('MANUSCRIPT_INSERTION_OVERLAP', '插图时段不能重叠。')
    }
  }
  const last = sorted.at(-1)
  if (last && timeline.frameCount - last.endFrame < timeline.fps * MANUSCRIPT_NEAR_END_FACTOR) {
    last.endFrame = timeline.frameCount
  }
}

export function buildInsertions(
  timeline: ManuscriptTimeline,
  inputs: readonly InsertionInput[],
  assets: ReadonlyMap<string, ManuscriptAssetRef>,
): ManuscriptInsertion[] {
  if (inputs.length > MANUSCRIPT_MAX_INSERTIONS) {
    throw new ManuscriptError('MANUSCRIPT_INVALID_INPUT', '请求参数不合法')
  }
  const used = new Set<string>()
  const result: ManuscriptInsertion[] = []
  for (let index = 0; index < inputs.length; index += 1) {
    const input = inputs[index]
    if (!input) continue
    const id = insertionIdOf(input, index, used)
    const label = labelOf(input)
    const timing = timingOf(input, timeline)
    const asset = assets.get(insertionAssetKey(input.assetId, input.versionId))
    if (!asset) throw new ManuscriptError('MANUSCRIPT_ASSET_UNAVAILABLE', '素材不存在或无权访问')
    result.push({
      id,
      asset,
      atSeconds: timing.atSeconds,
      durationSeconds: timing.durationSeconds,
      startFrame: timing.startFrame,
      endFrame: timing.endFrame,
      label,
    })
  }
  finalizeTimings(result, timeline)
  return result
}

function insertionSegment(
  insertion: ManuscriptInsertion,
  timeline: ManuscriptTimeline,
): InsertionPlanSegment {
  return {
    kind: 'insertion',
    fromFrame: insertion.startFrame,
    toFrame: insertion.endFrame,
    startSeconds: secondsOf(insertion.startFrame, timeline.fps),
    endSeconds: secondsOf(insertion.endFrame, timeline.fps),
    insertionId: insertion.id,
    asset: insertion.asset,
    label: insertion.label,
    atSeconds: insertion.atSeconds,
    durationSeconds: insertion.durationSeconds,
  }
}

export function buildPlan(
  timeline: ManuscriptTimeline,
  insertions: readonly ManuscriptInsertion[],
): ManuscriptPlan {
  const sorted = [...insertions].sort(
    (left, right) => left.startFrame - right.startFrame || left.endFrame - right.endFrame,
  )
  const segments: ManuscriptPlanSegment[] = []
  let cursor = 0
  for (const insertion of sorted) {
    if (cursor < insertion.startFrame) {
      segments.push({
        kind: 'source',
        fromFrame: cursor,
        toFrame: insertion.startFrame,
        startSeconds: secondsOf(cursor, timeline.fps),
        endSeconds: secondsOf(insertion.startFrame, timeline.fps),
      })
    }
    segments.push(insertionSegment(insertion, timeline))
    cursor = insertion.endFrame
  }
  if (cursor < timeline.frameCount) {
    segments.push({
      kind: 'source',
      fromFrame: cursor,
      toFrame: timeline.frameCount,
      startSeconds: secondsOf(cursor, timeline.fps),
      endSeconds: secondsOf(timeline.frameCount, timeline.fps),
    })
  }
  return {
    fps: timeline.fps,
    frameCount: timeline.frameCount,
    durationSeconds: timeline.durationSeconds,
    segments,
  }
}

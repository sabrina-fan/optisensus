import { DepthDomainError, depthFail } from './errors.ts'
import { parseDepthReceipt } from './receipt.ts'
import {
  DEPTH_LIMITS,
  type DepthAssembly,
  type DepthDimensions,
  type DepthReceipt,
  type DepthSample,
  type DepthSegmentPlan,
  type DepthSourceFrame,
} from './types.ts'

const SEAM_CODES = new Set([
  'DEPTH_FRAMES_MISSING',
  'DEPTH_FRAME_DUPLICATE',
  'DEPTH_FRAME_INDEX_INVALID',
  'DEPTH_FRAME_DIMENSIONS_INVALID',
])

type SegmentLimits = {
  readonly segmentFrameLimit: number
  readonly segmentOverlapFrames: number
}

function validInteger(value: number, min: number, max: number): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max
}

function validateSegmentLimits(input: SegmentLimits): void {
  if (!validInteger(input.segmentFrameLimit, DEPTH_LIMITS.minSegmentFrames, DEPTH_LIMITS.maxSegmentFrames)) {
    depthFail('DEPTH_OUTPUT_INVALID', '分段帧数必须在 2 到 1000 之间', 400)
  }
  const maxOverlap = Math.min(DEPTH_LIMITS.maxSegmentOverlapFrames, input.segmentFrameLimit - 1)
  if (!validInteger(input.segmentOverlapFrames, 0, maxOverlap)) {
    depthFail('DEPTH_OUTPUT_INVALID', '分段重叠帧数超出允许范围', 400)
  }
}

export function planDepthSegments(frameCount: number, limits: SegmentLimits): DepthSegmentPlan[] {
  validateSegmentLimits(limits)
  if (!validInteger(frameCount, 1, DEPTH_LIMITS.maxFrames)) {
    return depthFail('DEPTH_OUTPUT_INVALID', '深度帧数必须在 1 到 5400 之间', 400)
  }
  const plans: DepthSegmentPlan[] = []
  let start = 0
  while (start < frameCount) {
    const end = Math.min(start + limits.segmentFrameLimit, frameCount)
    plans.push({
      index: plans.length,
      startFrame: start,
      endFrame: end,
      frameCount: end - start,
      overlapsPrevious: plans.length > 0,
    })
    if (end === frameCount) break
    const next = end - limits.segmentOverlapFrames
    if (next <= start) return depthFail('DEPTH_SEAM_INVALID', '分段计划无法推进')
    start = next
  }
  return plans
}

type ParseContext = {
  readonly sample: DepthSample
  readonly frameIntervalMs: number
  readonly overlapFrames: number
}

function parseSegmentReceipt(plan: DepthSegmentPlan, output: unknown, ctx: ParseContext): DepthReceipt {
  try {
    return parseDepthReceipt(output, {
      sample: ctx.sample,
      frameCount: plan.frameCount,
      frameIntervalMs: ctx.frameIntervalMs,
    })
  } catch (error) {
    if (
      error instanceof DepthDomainError &&
      plan.index > 0 &&
      ctx.overlapFrames > 0 &&
      SEAM_CODES.has(error.code)
    ) {
      return depthFail('DEPTH_SEAM_INVALID', `分段接缝不连续：${error.message}`)
    }
    throw error
  }
}

function sourceFramesOf(receipt: DepthReceipt, plan: DepthSegmentPlan): DepthSourceFrame[] {
  return receipt.frames.map((frame) => ({
    sourceFrameIndex: plan.startFrame + frame.index,
    timeMs: (plan.startFrame + frame.index) * receipt.frameIntervalMs,
    width: frame.width,
    height: frame.height,
    depth: frame.depth,
  }))
}

function sameDimensions(left: DepthDimensions, right: DepthDimensions): boolean {
  return left.width === right.width && left.height === right.height
}

function blendDepth(previous: readonly number[], next: readonly number[], t: number): number[] {
  return previous.map((value, index) => {
    const blended = (1 - t) * value + t * (next[index] ?? value)
    return Math.round(blended * 1_000_000) / 1_000_000
  })
}

type MergeState = {
  frames: DepthSourceFrame[]
  dimensions: DepthDimensions
  overlapTotal: number
}

function blendOverlap(
  state: MergeState,
  nextFrames: readonly DepthSourceFrame[],
  plan: DepthSegmentPlan,
  previousEnd: number,
): void {
  const overlapCount = previousEnd - plan.startFrame
  if (overlapCount < 0 || overlapCount > nextFrames.length) {
    return depthFail('DEPTH_SEAM_INVALID', '分段重叠区与计划不一致')
  }
  for (let j = 0; j < overlapCount; j += 1) {
    const globalIndex = plan.startFrame + j
    const current = state.frames[globalIndex]
    const incoming = nextFrames[j]
    if (current === undefined || incoming === undefined) {
      return depthFail('DEPTH_SEAM_INVALID', '分段重叠区帧缺失')
    }
    const t = (j + 1) / (overlapCount + 1)
    state.frames[globalIndex] = { ...current, depth: blendDepth(current.depth, incoming.depth, t) }
  }
  state.overlapTotal += overlapCount
}

function appendRemainder(
  state: MergeState,
  nextFrames: readonly DepthSourceFrame[],
  plan: DepthSegmentPlan,
  previousEnd: number,
): void {
  for (const frame of nextFrames) {
    if (frame.sourceFrameIndex < previousEnd) continue
    if (frame.sourceFrameIndex !== state.frames.length) {
      return depthFail('DEPTH_SEAM_INVALID', '分段衔接后源帧序号不连续')
    }
    state.frames.push(frame)
  }
}

function mergeSegment(
  state: MergeState,
  receipt: DepthReceipt,
  plan: DepthSegmentPlan,
  previousEnd: number,
): void {
  if (!sameDimensions(state.dimensions, receipt.dimensions)) {
    return depthFail('DEPTH_SEAM_INVALID', '分段接缝处深度帧尺寸不一致')
  }
  const nextFrames = sourceFramesOf(receipt, plan)
  if (previousEnd > plan.startFrame) blendOverlap(state, nextFrames, plan, previousEnd)
  appendRemainder(state, nextFrames, plan, previousEnd)
}

type AssembleDepthInput = {
  readonly sample: DepthSample
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly plans: readonly DepthSegmentPlan[]
  readonly outputs: readonly unknown[]
  readonly segmentOverlapFrames: number
}

function verifyAssembly(frames: readonly DepthSourceFrame[], frameCount: number): void {
  if (frames.length !== frameCount) {
    return depthFail('DEPTH_SEAM_INVALID', `合并后帧数不完整：期望 ${frameCount}，实际 ${frames.length}`)
  }
  for (let index = 0; index < frames.length; index += 1) {
    if (frames[index]?.sourceFrameIndex !== index) {
      return depthFail('DEPTH_SEAM_INVALID', `源帧重排后序号不连续：${index}`)
    }
  }
}

export function assembleDepthSegments(input: AssembleDepthInput): DepthAssembly {
  if (input.plans.length === 0 || input.plans.length !== input.outputs.length) {
    return depthFail('DEPTH_OUTPUT_INVALID', '分段回执数量与计划不一致')
  }
  const ctx: ParseContext = {
    sample: input.sample,
    frameIntervalMs: input.frameIntervalMs,
    overlapFrames: input.segmentOverlapFrames,
  }
  const first = input.plans[0]
  if (first === undefined || first.startFrame !== 0) {
    return depthFail('DEPTH_OUTPUT_INVALID', '分段计划必须从第 0 帧开始')
  }
  let reorderedFrames = 0
  const state: MergeState = { frames: [], dimensions: { width: 0, height: 0 }, overlapTotal: 0 }
  for (const [index, plan] of input.plans.entries()) {
    const receipt = parseSegmentReceipt(plan, input.outputs[index], ctx)
    reorderedFrames += receipt.reorderedFrames
    if (index === 0) {
      state.dimensions = receipt.dimensions
      state.frames.push(...sourceFramesOf(receipt, plan))
      continue
    }
    const previous = input.plans[index - 1] as DepthSegmentPlan
    mergeSegment(state, receipt, plan, previous.endFrame)
  }
  verifyAssembly(state.frames, input.frameCount)
  return {
    frames: state.frames,
    dimensions: state.dimensions,
    reorderedFrames,
    seam: {
      segmentCount: input.plans.length,
      boundaryCount: Math.max(0, input.plans.length - 1),
      overlapFrames: state.overlapTotal,
      fusedFrames: state.overlapTotal,
    },
  }
}

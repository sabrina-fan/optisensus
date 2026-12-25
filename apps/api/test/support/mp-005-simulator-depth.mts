import type { SimUsage } from './mp-005-simulator-types.mts'
import { invalidRequest, isRecord, validBoundedInt } from './mp-005-simulator-shared.mts'

export type DepthSimOutcome = {
  readonly status: 'succeeded' | 'failed'
  readonly output: unknown
  readonly error: { readonly code: string; readonly retryable: boolean } | null
  readonly usage: SimUsage
  readonly stream: null
}

type DepthRawFrame = {
  index: number
  timeMs: number
  width: number
  height: number
  depth: number[]
}

type DepthMeta = { readonly count: number; readonly interval: number }

const DEPTH_USAGE: SimUsage = {
  inputTokens: 40,
  outputTokens: 15,
  totalTokens: 55,
  providerFeeMicros: 60,
}

const DEPTH_KEYS = ['sample', 'frameCount', 'frameIntervalMs']
const DEPTH_SAMPLE_KEYS = ['assetVersionId', 'digest', 'mediaType']
const DEPTH_KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const DEPTH_DIGEST = /^[0-9a-f]{64}$/u
const DEPTH_MEDIA = /^video\/[a-z0-9][a-z0-9.+-]{0,63}$/u
const FRAMES_INVALID = 'MODEL_DEPTH_FRAMES_INVALID'
const OUTPUT_INVALID = 'MODEL_DEPTH_OUTPUT_INVALID'

function validateDepthSample(sample: unknown): void {
  if (!isRecord(sample) || Object.keys(sample).length !== DEPTH_SAMPLE_KEYS.length) invalidRequest()
  if (DEPTH_SAMPLE_KEYS.some((key) => !Object.hasOwn(sample, key))) invalidRequest()
  if (typeof sample.assetVersionId !== 'string' || !DEPTH_KEY.test(sample.assetVersionId)) invalidRequest()
  if (typeof sample.digest !== 'string' || !DEPTH_DIGEST.test(sample.digest)) invalidRequest()
  if (typeof sample.mediaType !== 'string' || !DEPTH_MEDIA.test(sample.mediaType)) invalidRequest()
}

export function validateDepthShape(value: unknown): void {
  if (!isRecord(value)) invalidRequest()
  if (
    !DEPTH_KEYS.every((key) => Object.hasOwn(value, key)) ||
    Object.keys(value).length !== DEPTH_KEYS.length
  ) {
    invalidRequest()
  }
  validateDepthSample(value.sample)
  if (!validBoundedInt(value.frameCount, 1, 1000)) invalidRequest()
  if (!validBoundedInt(value.frameIntervalMs, 1, 60_000)) invalidRequest()
}

function baseFrame(index: number, interval: number): DepthRawFrame {
  return {
    index,
    timeMs: index * interval,
    width: 2,
    height: 2,
    depth: [Number((0.1 + (index % 9) * 0.1).toFixed(1)), 0.2, 0.3, 0.4],
  }
}

function makeGap(frames: DepthRawFrame[]): void {
  const second = frames[1]
  if (second !== undefined) second.index = 0
}

function makeInvalidValues(frames: DepthRawFrame[]): void {
  const first = frames[0]
  if (first !== undefined) first.depth = [1.2, 0.2, 0.3, 0.4]
}

function makeInvalidDims(frames: DepthRawFrame[]): void {
  const second = frames[1]
  if (second !== undefined) second.width = 3
}

function makeFlat(frames: DepthRawFrame[]): void {
  for (const frame of frames) frame.depth = frame.depth.map(() => 0.05)
}

function mutateFrame(frames: DepthRawFrame[], modelId: string): void {
  if (modelId.includes('depth-missing')) frames.pop()
  if (modelId.includes('depth-gap')) makeGap(frames)
  if (modelId.includes('depth-order')) frames.reverse()
  if (modelId.includes('depth-values')) makeInvalidValues(frames)
  if (modelId.includes('depth-dims')) makeInvalidDims(frames)
  if (modelId.includes('depth-flat')) makeFlat(frames)
}

function startFrameOf(parameters: Record<string, unknown>): number {
  const value = parameters.depthRangeStartFrame
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function trackFrame(localIndex: number, interval: number, startFrame: number): DepthRawFrame {
  const global = startFrame + localIndex
  const boxX = 4 + ((global * 2) % 20)
  const width = 32
  const height = 18
  const depth = Array.from({ length: width * height }, (_, offset) => {
    const x = offset % width
    const y = Math.floor(offset / width)
    return x >= boxX && x < boxX + 4 && y >= 6 && y < 10 ? 0.9 : 0.05
  })
  return { index: localIndex, timeMs: localIndex * interval, width, height, depth }
}

function depthFrames(
  depth: Record<string, unknown>,
  modelId: string,
  parameters: Record<string, unknown>,
): DepthRawFrame[] {
  const count = depth.frameCount as number
  const interval = depth.frameIntervalMs as number
  const startFrame = startFrameOf(parameters)
  const track = modelId.includes('depth-track')
  const frames = Array.from({ length: count }, (_, index) =>
    track ? trackFrame(index, interval, startFrame) : baseFrame(index, interval),
  )
  if (!track) mutateFrame(frames, modelId)
  return frames
}

function specialSuccess(
  modelId: string,
  frames: DepthRawFrame[],
  depth: Record<string, unknown>,
  parameters: Record<string, unknown>,
): DepthSimOutcome | undefined {
  const meta: DepthMeta = { count: depth.frameCount as number, interval: depth.frameIntervalMs as number }
  const startFrame = startFrameOf(parameters)
  if (modelId.includes('depth-track-seam-dims') && startFrame > 0 && frames[1] !== undefined) {
    frames[1].width = 3
    frames[1].depth = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6]
    return {
      status: 'succeeded',
      output: { sample: depth.sample, frameCount: meta.count, frameIntervalMs: meta.interval, frames },
      error: null,
      usage: DEPTH_USAGE,
      stream: null,
    }
  }
  if (modelId.includes('depth-track-seam-missing') && startFrame > 0) {
    frames.pop()
    return {
      status: 'succeeded',
      output: { sample: depth.sample, frameCount: meta.count, frameIntervalMs: meta.interval, frames },
      error: null,
      usage: DEPTH_USAGE,
      stream: null,
    }
  }
  if (modelId.includes('depth-unordered')) {
    frames.reverse()
    return {
      status: 'succeeded',
      output: { sample: depth.sample, frameCount: meta.count, frameIntervalMs: meta.interval, frames },
      error: null,
      usage: DEPTH_USAGE,
      stream: null,
    }
  }
  return undefined
}

function validDims(frame: DepthRawFrame): boolean {
  if (!Number.isSafeInteger(frame.width) || !Number.isSafeInteger(frame.height)) return false
  if (frame.width < 1 || frame.height < 1) return false
  if (frame.width > 4096 || frame.height > 4096) return false
  return frame.width * frame.height <= 65_536
}

function validDepthValue(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function frameMatchesDims(frame: DepthRawFrame, first: DepthRawFrame): boolean {
  if (frame.width !== first.width) return false
  if (frame.height !== first.height) return false
  if (!validDims(frame)) return false
  return frame.depth.length === frame.width * frame.height
}

function depthFailure(frames: DepthRawFrame[], meta: DepthMeta): string | null {
  if (frames.length !== meta.count) return FRAMES_INVALID
  const first = frames[0]
  if (first === undefined) return FRAMES_INVALID
  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index] as DepthRawFrame
    if (frame.index !== index) return FRAMES_INVALID
    if (frame.timeMs !== index * meta.interval) return FRAMES_INVALID
    if (!frameMatchesDims(frame, first)) return OUTPUT_INVALID
    if (!frame.depth.every(validDepthValue)) return OUTPUT_INVALID
  }
  return null
}

function failed(code: string): DepthSimOutcome {
  return {
    status: 'failed',
    output: null,
    error: { code, retryable: false },
    usage: DEPTH_USAGE,
    stream: null,
  }
}

export function depthOutcome(
  modelId: string,
  input: Record<string, unknown>,
  parameters: Record<string, unknown> = {},
): DepthSimOutcome {
  const depth = isRecord(input.depth) ? input.depth : {}
  if (modelId.includes('-text')) return failed(FRAMES_INVALID)
  const meta: DepthMeta = { count: depth.frameCount as number, interval: depth.frameIntervalMs as number }
  const frames = depthFrames(depth, modelId, parameters)
  const special = specialSuccess(modelId, frames, depth, parameters)
  if (special !== undefined) return special
  const code = depthFailure(frames, meta)
  if (code !== null) return failed(code)
  const output = { sample: depth.sample, frameCount: meta.count, frameIntervalMs: meta.interval, frames }
  return { status: 'succeeded', output, error: null, usage: DEPTH_USAGE, stream: null }
}

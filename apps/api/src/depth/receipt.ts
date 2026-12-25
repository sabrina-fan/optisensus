import { depthFail } from './errors.ts'
import type { DepthDimensions, DepthFrame, DepthReceipt, DepthSample } from './types.ts'

const MAX_DIMENSION = 4096
const MAX_PIXELS = 65_536
const RECEIPT_KEYS = ['sample', 'frameCount', 'frameIntervalMs', 'frames']
const SAMPLE_KEYS = ['assetVersionId', 'digest', 'mediaType']
const FRAME_KEYS = ['index', 'timeMs', 'width', 'height', 'depth']

type RecordValue = Record<string, unknown>

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(record: RecordValue, keys: readonly string[]): boolean {
  return Object.keys(record).length === keys.length && keys.every((key) => Object.hasOwn(record, key))
}

function validDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_DIMENSION
}

function parseSample(value: unknown, expected: DepthSample): DepthSample {
  if (!isRecord(value) || !exactKeys(value, SAMPLE_KEYS)) {
    return depthFail('DEPTH_SAMPLE_MISMATCH', '深度回执样本身份字段不完整')
  }
  if (
    value.assetVersionId !== expected.assetVersionId ||
    value.digest !== expected.digest ||
    value.mediaType !== expected.mediaType
  ) {
    return depthFail('DEPTH_SAMPLE_MISMATCH', '深度回执与之请求的视频样本身份不一致')
  }
  return { ...expected }
}

function parseDimensions(record: RecordValue, expected: DepthDimensions | undefined): DepthDimensions {
  const width = record.width
  const height = record.height
  if (!validDimension(width) || !validDimension(height) || width * height > MAX_PIXELS) {
    return depthFail('DEPTH_FRAME_DIMENSIONS_INVALID', '深度帧尺寸超出允许范围')
  }
  const dims = { width, height }
  if (expected !== undefined && (expected.width !== dims.width || expected.height !== dims.height)) {
    return depthFail('DEPTH_FRAME_DIMENSIONS_INVALID', '深度帧尺寸在序列内不一致')
  }
  return dims
}

function validDepthArray(value: unknown, expectedLength: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === expectedLength &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item) && item >= 0 && item <= 1)
  )
}

function parseFrameRecord(
  value: unknown,
  expectedIndexMatch: 'any',
  frameCount: number,
  intervalMs: number,
  dimensions: DepthDimensions | undefined,
): { frame: DepthFrame; dimensions: DepthDimensions } | undefined {
  void expectedIndexMatch
  if (!isRecord(value) || !exactKeys(value, FRAME_KEYS)) return undefined
  const index = value.index
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index >= frameCount) {
    return depthFail('DEPTH_FRAME_INDEX_INVALID', '深度帧序号超出范围')
  }
  if (value.timeMs !== index * intervalMs) {
    return depthFail('DEPTH_FRAME_TIME_INVALID', '深度帧时间戳与帧间隔不一致')
  }
  const dims = parseDimensions(value, dimensions)
  if (!validDepthArray(value.depth, dims.width * dims.height)) {
    return depthFail('DEPTH_FRAME_VALUES_INVALID', '深度帧数值不合法或长度不匹配')
  }
  return {
    frame: {
      index,
      timeMs: index * intervalMs,
      width: dims.width,
      height: dims.height,
      depth: [...value.depth],
    },
    dimensions: dims,
  }
}

type ParsedFrameSlot = {
  readonly frame?: DepthFrame
  readonly dimensions?: DepthDimensions
}

function parseFrame(
  value: unknown,
  frameCount: number,
  intervalMs: number,
  dimensions: DepthDimensions | undefined,
): ParsedFrameSlot {
  const parsed = parseFrameRecord(value, 'any', frameCount, intervalMs, dimensions)
  if (parsed === undefined) return {}
  return parsed
}

function requireFramesArray(value: unknown, frameCount: number): unknown[] {
  if (!Array.isArray(value)) {
    return depthFail('DEPTH_OUTPUT_INVALID', '深度回执 frames 必须是数组')
  }
  if (value.length < frameCount) {
    return depthFail('DEPTH_FRAMES_MISSING', `深度回执缺少帧：期望 ${frameCount}，实际 ${value.length}`)
  }
  if (value.length > frameCount) {
    return depthFail('DEPTH_OUTPUT_INVALID', '深度回执帧数超过请求帧数')
  }
  return value
}

function collectFrames(
  items: readonly unknown[],
  frameCount: number,
  intervalMs: number,
): { frames: Map<number, DepthFrame>; dimensions: DepthDimensions } {
  const frames = new Map<number, DepthFrame>()
  let dimensions: DepthDimensions | undefined
  for (const item of items) {
    const parsed = parseFrame(item, frameCount, intervalMs, dimensions)
    if (parsed.frame === undefined || parsed.dimensions === undefined) {
      return depthFail('DEPTH_OUTPUT_INVALID', '深度帧结构不合法')
    }
    if (frames.has(parsed.frame.index)) {
      return depthFail('DEPTH_FRAME_DUPLICATE', `深度帧序号重复：${parsed.frame.index}`)
    }
    frames.set(parsed.frame.index, parsed.frame)
    dimensions = parsed.dimensions
  }
  if (dimensions === undefined) return depthFail('DEPTH_FRAMES_MISSING', '深度回执缺少帧')
  return { frames, dimensions }
}

function orderedFrames(map: ReadonlyMap<number, DepthFrame>, frameCount: number): DepthFrame[] {
  const ordered: DepthFrame[] = []
  for (let index = 0; index < frameCount; index += 1) {
    const frame = map.get(index)
    if (frame === undefined) {
      return depthFail('DEPTH_FRAMES_MISSING', `深度回执缺少帧序号：${index}`)
    }
    ordered.push(frame)
  }
  return ordered
}

function reorderedCount(ordered: readonly DepthFrame[], items: readonly unknown[]): number {
  let count = 0
  for (let position = 0; position < items.length; position += 1) {
    const item = items[position]
    if (!isRecord(item) || item.index !== position) count += 1
  }
  void ordered
  return count
}

export function parseDepthReceipt(
  value: unknown,
  expected: { readonly sample: DepthSample; readonly frameCount: number; readonly frameIntervalMs: number },
): DepthReceipt {
  if (!isRecord(value) || !exactKeys(value, RECEIPT_KEYS)) {
    return depthFail('DEPTH_OUTPUT_INVALID', '深度回执字段不完整')
  }
  const sample = parseSample(value.sample, expected.sample)
  if (value.frameCount !== expected.frameCount || value.frameIntervalMs !== expected.frameIntervalMs) {
    return depthFail('DEPTH_OUTPUT_INVALID', '深度回执帧数或帧间隔与请求不一致')
  }
  const items = requireFramesArray(value.frames, expected.frameCount)
  const collected = collectFrames(items, expected.frameCount, expected.frameIntervalMs)
  const frames = orderedFrames(collected.frames, expected.frameCount)
  return {
    sample,
    frameCount: expected.frameCount,
    frameIntervalMs: expected.frameIntervalMs,
    dimensions: collected.dimensions,
    frames,
    reorderedFrames: reorderedCount(frames, items),
  }
}

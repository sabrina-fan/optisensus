import { depthFail } from './errors.ts'
import type { DepthCameraKey, DepthFrame, DepthTrajectory, DepthTrajectoryKey } from './types.ts'

const STEP_THRESHOLD = 0.0008
const CLIP_LIMIT = 0.35
const GAUSSIAN = [1, 6, 15, 20, 15, 6, 1] as const
const GAUSSIAN_TOTAL = 64

type Point = { x: number; y: number }

function percentileSampled(depth: readonly number[], width: number, height: number): number {
  const samples: number[] = []
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) samples.push(depth[y * width + x] ?? 0)
  }
  samples.sort((left, right) => left - right)
  if (samples.length === 0) return 0.18
  const position = 0.68 * (samples.length - 1)
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  const low = samples[lower] ?? 0
  const high = samples[upper] ?? low
  return low + (high - low) * (position - lower)
}

function centroidOf(frame: DepthFrame, frameIndex: number): Point | null {
  const threshold = Math.max(0.18, percentileSampled(frame.depth, frame.width, frame.height))
  let total = 0
  let sumX = 0
  let sumY = 0
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const value = frame.depth[y * frame.width + x] ?? 0
      if (value <= threshold) continue
      const weight = value - threshold
      if (weight <= 0) continue
      total += weight
      sumX += (x + 0.5) * weight
      sumY += (y + 0.5) * weight
    }
  }
  if (total <= 1e-9) return null
  void frameIndex
  return { x: sumX / total / frame.width, y: sumY / total / frame.height }
}

function requireCentroids(frames: readonly DepthFrame[]): Point[] {
  const centroids: Point[] = []
  for (const [index, frame] of frames.entries()) {
    const centroid = centroidOf(frame, index)
    if (centroid === null) {
      return depthFail('DEPTH_TRAJECTORY_INCOMPLETE', `第 ${index} 帧缺少可跟踪前景，轨迹不完整`, 422)
    }
    centroids.push(centroid)
  }
  return centroids
}

function validCameraKey(key: DepthCameraKey | undefined, previousFrame: number): boolean {
  if (key === undefined || !Number.isFinite(key.dx) || !Number.isFinite(key.dy)) return false
  if (!Number.isSafeInteger(key.frame) || key.frame < 0) return false
  return key.frame > previousFrame
}

function validCameraKeys(keys: readonly DepthCameraKey[]): boolean {
  let previousFrame = -1
  for (const key of keys) {
    if (!validCameraKey(key, previousFrame)) return false
    previousFrame = key.frame
  }
  return true
}

function cameraAt(keys: readonly DepthCameraKey[], frame: number): Point {
  if (keys.length === 0) return { x: 0, y: 0 }
  const first = keys[0] as DepthCameraKey
  const last = keys[keys.length - 1] as DepthCameraKey
  if (frame <= first.frame) return { x: first.dx, y: first.dy }
  if (frame >= last.frame) return { x: last.dx, y: last.dy }
  for (let index = 1; index < keys.length; index += 1) {
    const right = keys[index] as DepthCameraKey
    const left = keys[index - 1] as DepthCameraKey
    if (frame > right.frame) continue
    const span = right.frame - left.frame
    const t = span === 0 ? 0 : (frame - left.frame) / span
    return {
      x: left.dx + (right.dx - left.dx) * t,
      y: left.dy + (right.dy - left.dy) * t,
    }
  }
  return { x: last.dx, y: last.dy }
}

function rawPath(centroids: readonly Point[], cameraKeys: readonly DepthCameraKey[]): Point[] {
  const path: Point[] = [{ x: 0, y: 0 }]
  let current = { x: 0, y: 0 }
  for (let index = 1; index < centroids.length; index += 1) {
    const previousCentroid = centroids[index - 1] as Point
    const centroid = centroids[index] as Point
    const deltaX = centroid.x - previousCentroid.x
    const deltaY = centroid.y - previousCentroid.y
    const cameraPrev = cameraAt(cameraKeys, index - 1)
    const cameraNow = cameraAt(cameraKeys, index)
    const stepX = deltaX - (cameraNow.x - cameraPrev.x)
    const stepY = deltaY - (cameraNow.y - cameraPrev.y)
    if (Math.hypot(stepX, stepY) > STEP_THRESHOLD) {
      current = { x: current.x + stepX, y: current.y + stepY }
    }
    path.push(current)
  }
  return path
}

function sampleAt(points: readonly Point[], index: number): Point {
  const clamped = Math.max(0, Math.min(points.length - 1, index))
  return points[clamped] ?? { x: 0, y: 0 }
}

function smoothPath(path: readonly Point[]): Point[] {
  const half = Math.floor(GAUSSIAN.length / 2)
  return path.map((_, index) => {
    let x = 0
    let y = 0
    for (let offset = 0; offset < GAUSSIAN.length; offset += 1) {
      const sample = sampleAt(path, index + offset - half)
      const weight = GAUSSIAN[offset] ?? 0
      x += sample.x * weight
      y += sample.y * weight
    }
    return { x: x / GAUSSIAN_TOTAL, y: y / GAUSSIAN_TOTAL }
  })
}

function clippedPath(path: readonly Point[]): Point[] {
  const origin = path[0] ?? { x: 0, y: 0 }
  return path.map((point) => ({
    x: Math.max(-CLIP_LIMIT, Math.min(CLIP_LIMIT, point.x - origin.x)),
    y: Math.max(-CLIP_LIMIT, Math.min(CLIP_LIMIT, point.y - origin.y)),
  }))
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function keyFramesOf(count: number): number[] {
  const stride = Math.max(2, Math.floor(count / 100))
  const keys: number[] = []
  for (let index = 0; index < count; index += stride) keys.push(index)
  const last = count - 1
  if (last >= 0 && keys[keys.length - 1] !== last) keys.push(last)
  return keys
}

function trajectoryKeys(path: readonly Point[]): DepthTrajectoryKey[] {
  return keyFramesOf(path.length).map((frameIndex) => {
    const point = path[frameIndex] ?? { x: 0, y: 0 }
    return {
      frameIndex,
      dx: round6(point.x),
      dy: round6(point.y),
      weight: 1,
      angle: 0,
    }
  })
}

type TrajectoryInput = {
  readonly frames: readonly DepthFrame[]
  readonly frameIntervalMs: number
  readonly cameraMotion?: readonly DepthCameraKey[]
}

export function computeDepthTrajectory(input: TrajectoryInput): DepthTrajectory {
  if (input.frames.length === 0) {
    return depthFail('DEPTH_TRAJECTORY_INCOMPLETE', '缺少深度帧，无法生成轨迹')
  }
  const cameraMotion = input.cameraMotion ?? []
  if (!validCameraKeys(cameraMotion)) {
    return depthFail('DEPTH_OUTPUT_INVALID', '相机运动关键帧必须按帧号递增且数值有限', 400)
  }
  const centroids = requireCentroids(input.frames)
  const raw = rawPath(centroids, cameraMotion)
  const path = clippedPath(smoothPath(raw))
  return {
    algorithm: 'depth-centroid-v1',
    sourceFrameCount: input.frames.length,
    trackedFrames: input.frames.length,
    frameIntervalMs: input.frameIntervalMs,
    cameraCompensated: cameraMotion.length > 0,
    keys: trajectoryKeys(path),
  }
}

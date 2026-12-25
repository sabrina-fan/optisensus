import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import {
  DepthDomainError,
  assembleDepthSegments,
  computeDepthTrajectory,
  parseDepthReceipt,
  planDepthSegments,
  renderDepthVideo,
} from '../src/depth/index.ts'
import type { DepthFrame, DepthSample } from '../src/depth/index.ts'

const sample: DepthSample = {
  assetVersionId: 'av-demo-1',
  digest: 'a'.repeat(64),
  mediaType: 'video/mp4',
}

function frame(
  index: number,
  width: number,
  height: number,
  depth: number[] | ((x: number, y: number) => number),
  intervalMs = 100,
): DepthFrame {
  const values =
    typeof depth === 'function'
      ? Array.from({ length: width * height }, (_, offset) =>
          depth(offset % width, Math.floor(offset / width)),
        )
      : depth
  return { index, timeMs: index * intervalMs, width, height, depth: values }
}

function receipt(frames: unknown[], frameCount = frames.length, intervalMs = 100): Record<string, unknown> {
  return { sample, frameCount, frameIntervalMs: intervalMs, frames }
}

function expectDepthError(run: () => unknown, code: string, status?: number): void {
  try {
    run()
    assert.fail(`expected ${code}`)
  } catch (error) {
    assert.ok(error instanceof DepthDomainError, String(error))
    assert.equal(error.code, code)
    if (status !== undefined) assert.equal(error.status, status)
  }
}

function boxFrame(index: number, x: number, width = 32, height = 18): DepthFrame {
  const depth = Array.from({ length: width * height }, (_, offset) => {
    const px = offset % width
    const py = Math.floor(offset / width)
    return px >= x && px < x + 4 && py >= 6 && py < 10 ? 0.9 : 0.05
  })
  return frame(index, width, height, depth)
}

test('深度回执乱序帧按序号重排并记录乱序数量', () => {
  const frames = [
    frame(2, 2, 2, [0.2, 0.3, 0.4, 0.5]),
    frame(0, 2, 2, [0, 0.1, 0.2, 0.3]),
    frame(1, 2, 2, [0.1, 0.2, 0.3, 0.4]),
  ]
  const parsed = parseDepthReceipt(receipt(frames, 3), { sample, frameCount: 3, frameIntervalMs: 100 })
  assert.deepEqual(
    parsed.frames.map((item) => item.index),
    [0, 1, 2],
  )
  assert.deepEqual(
    parsed.frames.map((item) => item.timeMs),
    [0, 100, 200],
  )
  assert.ok(parsed.reorderedFrames >= 2)
  assert.deepEqual(parsed.dimensions, { width: 2, height: 2 })
})

test('深度回执拒绝缺帧、重复、越界、时间与维度错误', () => {
  const base = frame(0, 2, 2, [0.1, 0.2, 0.3, 0.4])
  expectDepthError(
    () => parseDepthReceipt(receipt([base], 2), { sample, frameCount: 2, frameIntervalMs: 100 }),
    'DEPTH_FRAMES_MISSING',
  )
  expectDepthError(
    () => parseDepthReceipt(receipt([base, { ...base }], 2), { sample, frameCount: 2, frameIntervalMs: 100 }),
    'DEPTH_FRAME_DUPLICATE',
  )
  expectDepthError(
    () =>
      parseDepthReceipt(receipt([base, frame(2, 2, 2, [0.1, 0.2, 0.3, 0.4])], 2), {
        sample,
        frameCount: 2,
        frameIntervalMs: 100,
      }),
    'DEPTH_FRAME_INDEX_INVALID',
  )
  expectDepthError(
    () =>
      parseDepthReceipt(receipt([{ ...base, timeMs: 50 }, frame(1, 2, 2, [0.1, 0.2, 0.3, 0.4])], 2), {
        sample,
        frameCount: 2,
        frameIntervalMs: 100,
      }),
    'DEPTH_FRAME_TIME_INVALID',
  )
  expectDepthError(
    () =>
      parseDepthReceipt(receipt([base, frame(1, 3, 2, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6])], 2), {
        sample,
        frameCount: 2,
        frameIntervalMs: 100,
      }),
    'DEPTH_FRAME_DIMENSIONS_INVALID',
  )
  expectDepthError(
    () =>
      parseDepthReceipt(receipt([base, frame(1, 2, 2, [0.1, 0.2, 0.3, 2])], 2), {
        sample,
        frameCount: 2,
        frameIntervalMs: 100,
      }),
    'DEPTH_FRAME_VALUES_INVALID',
  )
})

test('深度回执校验样本身份与输出结构', () => {
  const base = frame(0, 2, 2, [0.1, 0.2, 0.3, 0.4])
  expectDepthError(
    () =>
      parseDepthReceipt(
        { ...receipt([base], 1), sample: { ...sample, digest: 'b'.repeat(64) } },
        { sample, frameCount: 1, frameIntervalMs: 100 },
      ),
    'DEPTH_SAMPLE_MISMATCH',
  )
  expectDepthError(
    () =>
      parseDepthReceipt(
        { ...receipt([base], 1), sample: { ...sample, extra: true } },
        { sample, frameCount: 1, frameIntervalMs: 100 },
      ),
    'DEPTH_SAMPLE_MISMATCH',
  )
  expectDepthError(
    () =>
      parseDepthReceipt({ ...receipt([base], 1), extra: 1 }, { sample, frameCount: 1, frameIntervalMs: 100 }),
    'DEPTH_OUTPUT_INVALID',
  )
  expectDepthError(
    () =>
      parseDepthReceipt(receipt([{ ...base, extra: 1 }], 1), { sample, frameCount: 1, frameIntervalMs: 100 }),
    'DEPTH_OUTPUT_INVALID',
  )
  expectDepthError(
    () => parseDepthReceipt(receipt([base], 1), { sample, frameCount: 1, frameIntervalMs: 200 }),
    'DEPTH_OUTPUT_INVALID',
  )
})

test('分段计划覆盖全部源帧并在重叠区线性融合', () => {
  const plans = planDepthSegments(5, { segmentFrameLimit: 3, segmentOverlapFrames: 1 })
  assert.deepEqual(plans, [
    { index: 0, startFrame: 0, endFrame: 3, frameCount: 3, overlapsPrevious: false },
    { index: 1, startFrame: 2, endFrame: 5, frameCount: 3, overlapsPrevious: true },
  ])
  const first = [0, 1, 2].map((index) => frame(index, 2, 1, [1, 1]))
  const second = [0, 1, 2].map((index) => frame(index, 2, 1, [0, 0]))
  const assembled = assembleDepthSegments({
    sample,
    frameCount: 5,
    frameIntervalMs: 100,
    plans,
    outputs: [receipt(first, 3), receipt([second[2], second[1], second[0]], 3)],
    segmentOverlapFrames: 1,
  })
  assert.equal(assembled.frames.length, 5)
  assert.deepEqual(
    assembled.frames.map((item) => item.sourceFrameIndex),
    [0, 1, 2, 3, 4],
  )
  assert.deepEqual(assembled.frames[2]?.depth, [0.5, 0.5])
  assert.deepEqual(assembled.frames[3]?.depth, [0, 0])
  assert.equal(assembled.reorderedFrames, 2)
  assert.deepEqual(assembled.seam, {
    segmentCount: 2,
    boundaryCount: 1,
    overlapFrames: 1,
    fusedFrames: 1,
  })
})

test('分段接缝缺帧或尺寸不一致时拒绝且不产出轨迹', () => {
  const plans = planDepthSegments(5, { segmentFrameLimit: 3, segmentOverlapFrames: 1 })
  const first = [0, 1, 2].map((index) => frame(index, 2, 1, [1, 1]))
  const short = [frame(0, 2, 1, [0, 0]), frame(2, 2, 1, [0, 0])]
  expectDepthError(
    () =>
      assembleDepthSegments({
        sample,
        frameCount: 5,
        frameIntervalMs: 100,
        plans,
        outputs: [receipt(first, 3), receipt(short, 3)],
        segmentOverlapFrames: 1,
      }),
    'DEPTH_SEAM_INVALID',
  )
  const wrongDims = [0, 1, 2].map((index) => frame(index, 3, 1, [0, 0, 0]))
  expectDepthError(
    () =>
      assembleDepthSegments({
        sample,
        frameCount: 5,
        frameIntervalMs: 100,
        plans,
        outputs: [receipt(first, 3), receipt(wrongDims, 3)],
        segmentOverlapFrames: 1,
      }),
    'DEPTH_SEAM_INVALID',
  )
})

function expectKeysInRange(keys: readonly { dx: number; dy: number }[]): void {
  for (const key of keys) {
    assert.ok(key.dx >= -0.35 && key.dx <= 0.35)
    assert.ok(key.dy >= -0.35 && key.dy <= 0.35)
  }
}

test('轨迹按前景质心生成、相机运动补偿并裁剪范围', () => {
  const frames = [0, 1, 2, 3, 4].map((index) => boxFrame(index, 4 + index * 2))
  const trajectory = computeDepthTrajectory({ frames, frameIntervalMs: 100 })
  assert.equal(trajectory.algorithm, 'depth-centroid-v1')
  assert.equal(trajectory.sourceFrameCount, 5)
  assert.equal(trajectory.trackedFrames, 5)
  assert.equal(trajectory.cameraCompensated, false)
  assert.equal(trajectory.keys.length, 3)
  assert.deepEqual(
    trajectory.keys.map((key) => key.frameIndex),
    [0, 2, 4],
  )
  const first = trajectory.keys[0]
  const far = trajectory.keys[2]
  assert.ok(first)
  assert.ok(far)
  assert.equal(first.dx, 0)
  assert.ok(far.dx > 0)
  assert.ok(Math.abs(far.dy) < 0.01)
  expectKeysInRange(trajectory.keys)
  const compensated = computeDepthTrajectory({
    frames: [0, 1, 2, 3, 4].map((index) => boxFrame(index, 12)),
    frameIntervalMs: 100,
    cameraMotion: [
      { frame: 0, dx: 0, dy: 0 },
      { frame: 4, dx: 0.4, dy: 0 },
    ],
  })
  assert.equal(compensated.cameraCompensated, true)
  const last = compensated.keys.at(-1)
  assert.ok(last)
  assert.ok(last.dx < 0)
})

test('缺少可跟踪前景时轨迹不完整并失败', () => {
  const empty = frame(
    0,
    8,
    8,
    Array.from({ length: 64 }, () => 0),
  )
  expectDepthError(
    () => computeDepthTrajectory({ frames: [empty], frameIntervalMs: 100 }),
    'DEPTH_TRAJECTORY_INCOMPLETE',
    422,
  )
  const uniform = frame(
    0,
    8,
    8,
    Array.from({ length: 64 }, () => 0.6),
  )
  expectDepthError(
    () => computeDepthTrajectory({ frames: [uniform], frameIntervalMs: 100 }),
    'DEPTH_TRAJECTORY_INCOMPLETE',
  )
})

test('深度视频输出可解码 MJPEG AVI 且确定性一致', () => {
  const frames = [0, 1, 2].map((index) => boxFrame(index, 6 + index * 2))
  const video = renderDepthVideo(frames, 100)
  assert.equal(video.contentType, 'video/x-msvideo')
  assert.equal(video.width, 256)
  assert.equal(video.height, 144)
  assert.equal(video.frameCount, 3)
  assert.equal(video.durationMs, 300)
  assert.equal(video.bytes, video.data.length)
  assert.equal(video.sha256, createHash('sha256').update(video.data).digest('hex'))
  assert.equal(video.data.subarray(0, 4).toString('ascii'), 'RIFF')
  assert.equal(video.data.readUInt32LE(4), video.data.length - 8)
  assert.equal(video.data.subarray(8, 12).toString('ascii'), 'AVI ')
  assert.ok(video.data.includes(Buffer.from('MJPG', 'ascii')))
  assert.ok(video.data.includes(Buffer.from([0xff, 0xd8])))
  assert.ok(video.data.includes(Buffer.from('idx1', 'ascii')))
  assert.ok(video.data.includes(Buffer.from('00dc', 'ascii')))
  const again = renderDepthVideo(frames, 100)
  assert.equal(again.sha256, video.sha256)
  const single = renderDepthVideo([frames[0] as DepthFrame], 250)
  assert.equal(single.frameCount, 1)
  assert.equal(single.durationMs, 250)
  expectDepthError(() => renderDepthVideo([], 100), 'DEPTH_ARTIFACT_RENDER_FAILED')
})

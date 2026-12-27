import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workClock, calibrationOf } from '../app/depth/depth-calibration.ts'
import { parseResult } from '../lib/depth-parse-fields.ts'

test('30 fps depth supports lost foreground in one shot without accepting partial legacy receipts', () => {
  const frameIntervalMs = 1000 / 30
  const dimensions = { width: 480, height: 270 }
  const result = {
    source: { assetVersionId: 'source', digest: 'a'.repeat(64), mediaType: 'video/mp4' },
    dimensions,
    frameCount: 90,
    frameIntervalMs,
    segmentCount: 1,
    reorderedFrames: 0,
    seam: { segmentCount: 1, boundaryCount: 0, overlapFrames: 0, fusedFrames: 0 },
    trajectory: {
      algorithm: 'depth-lk-v1',
      sourceFrameCount: 90,
      trackedFrames: 58,
      frameIntervalMs,
      cameraCompensated: true,
      keys: [{ frameIndex: 0, dx: 0, dy: 0, weight: 1, angle: 0 }],
    },
    depthVideo: {
      ...dimensions,
      frameCount: 90,
      frameIntervalMs,
      durationMs: 3000,
      bytes: 1000,
      sha256: 'f'.repeat(64),
      contentType: 'video/x-msvideo',
    },
  }
  assert.deepEqual(parseResult(result, 90, frameIntervalMs), result)
  for (const trajectory of [
    { ...result.trajectory, trackedFrames: 91 },
    { ...result.trajectory, algorithm: 'depth-centroid-v1' },
  ]) {
    assert.equal(parseResult({ ...result, trajectory }, 90, frameIntervalMs), undefined)
  }
})

test('工作时钟按源时基向上取帧，竖片偶数缩放，拒绝不完整或旋转原片', () => {
  const info = {
    assetVersionId: 'src',
    width: 1082,
    height: 1920,
    codedWidth: 1082,
    codedHeight: 1920,
    rotation: 0,
    firstPts: 0,
    durationPts: 1001,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
    frameRateNumerator: 24,
    frameRateDenominator: 1,
    endConfirmed: true,
    durationSeconds: '1.001',
  }
  assert.deepEqual(workClock(info), {
    width: 810,
    height: 1440,
    frames: 31,
    duration: 1.001,
    sourceWidth: 1082,
    sourceHeight: 1920,
  })
  assert.equal(workClock({ ...info, durationPts: 180000 }).frames, 5400)
  assert.equal(workClock({ ...info, durationPts: 299 }).frames, 9)
  assert.equal(workClock({ ...info, durationPts: 1 }).frames, 1)
  for (const change of [
    { rotation: 90 },
    { firstPts: 1 },
    { endConfirmed: false },
    { durationPts: 180001 },
    { durationPts: 0 },
    { timeBaseDenominator: 0 },
  ])
    assert.throws(() => workClock({ ...info, ...change }))
})
test('同帧近远点重合或缺项不能送单，未选切点不传空数组', () => {
  const pair = { frame: 3, near: [2, 3], far: [4, 5] } as const
  const mark = { frame: pair.frame, near: [2, 3] as [number, number], far: [4, 5] as [number, number] }
  assert.equal(calibrationOf([mark, mark], []), null)
  assert.equal(calibrationOf([mark, { frame: 2 }], []), null)
  assert.equal(calibrationOf([mark, { frame: 1, near: mark.near, far: mark.near }], []), null)
  assert.equal(calibrationOf([mark], [], 2), null)
  assert.deepEqual(calibrationOf([{ ...mark, frame: 0 }], [], 1), {
    calibration: [{ ...pair, frame: 0 }],
  })
  assert.deepEqual(calibrationOf([mark, { ...mark, frame: 1 }], []), {
    calibration: [{ ...pair, frame: 1 }, pair],
  })
})

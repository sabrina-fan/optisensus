import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProbeResultV3 } from '../src/mp-003-contract.ts'
import {
  cropRegionFromPreview,
  mapPreviewTime,
  parsePreviewSeconds,
  previewDurationSeconds,
  previewGeometryOf,
  tailSelectionOf,
} from '../src/mp-003-preview.ts'

const fixedFrameRate: ProbeResultV3 = {
  assetVersionId: 'demo-001',
  sourceObjectVersion: 'input-v1',
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 0,
  firstPts: 0,
  durationPts: 180_000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
}

const rotated: ProbeResultV3 = {
  ...fixedFrameRate,
  rotation: 90,
  codedWidth: 1920,
  codedHeight: 1080,
  width: 1080,
  height: 1920,
  firstPts: 1500,
}

const variableFrameRate: ProbeResultV3 = {
  ...fixedFrameRate,
  width: 1280,
  height: 720,
  codedWidth: 1280,
  codedHeight: 720,
  firstPts: 500,
  durationPts: 4200,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  frameRateNumerator: 30000,
  frameRateDenominator: 1001,
}

function failed(result: { readonly ok: boolean }, code?: string): void {
  assert.equal(result.ok, false)
  if (code !== undefined) assert.equal((result as { readonly code?: string }).code, code)
}

test('固定帧率、旋转和变帧率探测保留真实时基并映射时间点', () => {
  assert.equal(previewGeometryOf(fixedFrameRate).ok, true)
  const fixed = mapPreviewTime(fixedFrameRate, '1.5')
  assert.equal(fixed.ok, true)
  if (fixed.ok) {
    assert.equal(fixed.selection.strategy, 'timestamp')
    assert.equal(fixed.selection.point.pts, 135_000)
    assert.equal(fixed.selection.point.timeBaseNumerator, 1)
    assert.equal(fixed.selection.point.timeBaseDenominator, 90_000)
    assert.equal(fixed.pointSeconds, '3/2')
    assert.equal(fixed.durationSeconds, '2')
    assert.equal(fixed.timeBase.den, 90_000)
    assert.equal(fixed.geometry.orientation, 'landscape')
  }

  const geometry = previewGeometryOf(rotated)
  assert.equal(geometry.ok, true)
  if (geometry.ok) {
    assert.equal(geometry.swapped, true)
    assert.equal(geometry.codedWidth, 1920)
    assert.equal(geometry.codedHeight, 1080)
    assert.equal(geometry.width, 1080)
    assert.equal(geometry.height, 1920)
    assert.equal(geometry.orientation, 'portrait')
    assert.equal(geometry.rotation, 90)
  }
  const rotatedTime = mapPreviewTime(rotated, '1/3')
  assert.equal(rotatedTime.ok, true)
  if (rotatedTime.ok) {
    // 1/3 秒按源时基 1/90000 向下取整，不引入浮点误差。
    assert.equal(rotatedTime.selection.point.pts, 30_000)
    assert.equal(rotatedTime.pointSeconds, '1/3')
    assert.equal(rotatedTime.geometry.orientation, 'portrait')
  }

  const vfr = mapPreviewTime(variableFrameRate, '1.2349')
  assert.equal(vfr.ok, true)
  if (vfr.ok) {
    assert.equal(vfr.selection.point.pts, 1234)
    assert.equal(vfr.selection.point.timeBaseNumerator, 1)
    assert.equal(vfr.selection.point.timeBaseDenominator, 1000)
    assert.equal(vfr.pointSeconds, '617/500')
    assert.equal(vfr.durationSeconds, '21/5')
    assert.equal(vfr.geometry.width, 1280)
  }
  assert.equal(previewDurationSeconds(variableFrameRate)?.n, 21n)
  assert.equal(previewDurationSeconds(variableFrameRate)?.d, 5n)
})

test('时间点拒绝负数、越界和非法格式，尾帧拒绝不可确认末点', () => {
  failed(mapPreviewTime(fixedFrameRate, '-0.001'), 'OUT_OF_RANGE')
  failed(mapPreviewTime(fixedFrameRate, '2'), 'OUT_OF_RANGE')
  failed(mapPreviewTime(fixedFrameRate, '1e3'), 'INVALID_TIME')
  failed(mapPreviewTime(fixedFrameRate, '1/0'), 'INVALID_TIME')
  failed(mapPreviewTime(fixedFrameRate, ''), 'INVALID_TIME')
  assert.deepEqual(tailSelectionOf(fixedFrameRate), { ok: true, selection: { strategy: 'tail' } })
  assert.equal(parsePreviewSeconds('1.250')?.n, 5n)
  assert.equal(parsePreviewSeconds('1.250')?.d, 4n)

  const undecidable = tailSelectionOf({ ...fixedFrameRate, endConfirmed: false })
  failed(undecidable, 'INVALID_PROBE')
  if (!undecidable.ok) assert.equal(undecidable.reason, 'end_not_confirmed')
  const mismatched = tailSelectionOf({
    ...fixedFrameRate,
    endConfirmed: false,
    endReason: 'duration_mismatch',
  })
  failed(mismatched, 'INVALID_PROBE')
  if (!mismatched.ok) assert.equal(mismatched.reason, 'duration_mismatch')
  failed(mapPreviewTime({ ...fixedFrameRate, firstPts: Number.NaN }, '1'), 'INVALID_PROBE')
})

test('预览几何拒绝旋转与展示尺寸不一致，裁切按展示方向校验', () => {
  failed(previewGeometryOf({ ...fixedFrameRate, rotation: 90 }), 'INVALID_PROBE')
  failed(previewGeometryOf({ ...fixedFrameRate, rotation: 180, width: 1080, height: 1920 }), 'INVALID_PROBE')
  failed(previewGeometryOf({ ...fixedFrameRate, rotation: 45 as unknown as 0 }), 'INVALID_PROBE')
  failed(previewGeometryOf({ ...fixedFrameRate, durationPts: 0 }), 'INVALID_PROBE')

  const portrait = cropRegionFromPreview(rotated, { x: 0, y: 0, width: 1080, height: 1920 })
  assert.deepEqual(portrait, {
    ok: true,
    region: { x: 0, y: 0, width: 1080, height: 1920 },
  })
  failed(cropRegionFromPreview(rotated, { x: 0, y: 0, width: 1081, height: 1920 }), 'INVALID_CROP')
  failed(cropRegionFromPreview(rotated, { x: 0, y: 0, width: 1080, height: 1922 }), 'INVALID_CROP')
  failed(cropRegionFromPreview(rotated, { x: -1, y: 0, width: 1080, height: 100 }), 'INVALID_CROP')
  failed(cropRegionFromPreview(rotated, { x: 2, y: 0, width: 1080, height: 100 }), 'INVALID_CROP')
  failed(cropRegionFromPreview(fixedFrameRate, { x: 0, y: 0, width: 1, height: 100 }), 'INVALID_CROP')
})

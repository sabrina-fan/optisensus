import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deriveFrameTable, resolveProbePoint } from '../lib/frame-studio-frame-table.ts'
import {
  displaySecondsToSourcePoint,
  formatRationalTime,
  pointToDisplayExactSeconds,
  pointToExactSeconds,
  proveBrowserDisplayedFrame,
  savedSecondsOfPoint,
  secondsToPoint,
  type StudioProbeTiming,
} from '../lib/frame-studio-rational.ts'

const TB = { timeBaseNumerator: 1, timeBaseDenominator: 90_000 }
const SHIFTED: StudioProbeTiming = {
  ...TB,
  firstPts: 3_000,
  durationPts: 270_000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
}
const ZERO: StudioProbeTiming = { ...SHIFTED, firstPts: 0 }

test('界面展示秒数 0s/1s 定位到绝对帧 3000/93000，与零起点帧索引一致', () => {
  const zero = displaySecondsToSourcePoint('0', SHIFTED)
  const one = displaySecondsToSourcePoint('1', SHIFTED)
  assert.equal(zero.ok, true)
  assert.equal(one.ok, true)
  if (!zero.ok || !one.ok) return
  assert.equal(zero.point.pts, 3_000)
  assert.equal(one.point.pts, 93_000)

  const table = deriveFrameTable(SHIFTED)
  assert.ok(table)
  assert.equal(table.firstPts, 3_000)
  assert.deepEqual(table.frames[0], { frameIndex: 0, startPts: 3_000, endPts: 6_000 })
  assert.deepEqual(table.frames[30], { frameIndex: 30, startPts: 93_000, endPts: 96_000 })
  const frame0 = resolveProbePoint(SHIFTED, zero.point)
  const frame30 = resolveProbePoint(SHIFTED, one.point)
  assert.equal(frame0.ok, true)
  assert.equal(frame30.ok, true)
  if (!frame0.ok || !frame30.ok) return
  assert.equal(frame0.mapping.frameIndex, 0)
  assert.equal(frame0.mapping.frameStartPts, 3_000)
  assert.equal(frame0.mapping.sourceFirstPts, 3_000)
  assert.equal(frame30.mapping.frameIndex, 30)
  assert.equal(frame30.mapping.frameStartPts, 93_000)
  assert.equal(frame30.mapping.sourceFirstPts, 3_000)

  const zeroDisplay = secondsToPoint('1', TB)
  assert.equal(zeroDisplay.ok, true)
  if (zeroDisplay.ok) assert.equal(zeroDisplay.point.pts, 90_000)
  const zeroOne = displaySecondsToSourcePoint('1', ZERO)
  assert.equal(zeroOne.ok, true)
  if (zeroOne.ok) assert.equal(zeroOne.point.pts, 90_000)
})

test('保存秒数与播放器 seek 使用展示时钟，原始绝对 PTS 保留审计', () => {
  const one = displaySecondsToSourcePoint('1', SHIFTED)
  assert.equal(one.ok, true)
  if (!one.ok) return
  assert.equal(savedSecondsOfPoint(one.point, 3_000), '1.000')
  assert.equal(savedSecondsOfPoint(one.point, 0), '1.033')
  assert.equal(pointToDisplayExactSeconds(one.point, 3_000), 1)
  assert.equal(pointToDisplayExactSeconds(one.point, 0), 93_000 / 90_000)
  assert.equal(pointToExactSeconds(one.point), 93_000 / 90_000)
  const label = formatRationalTime(one.point, 3_000)
  assert.match(label, /展示 1 s/u)
  assert.match(label, /原始 PTS 93000/u)
  assert.match(label, /源首帧 PTS 3000/u)
})

test('浏览器 mediaTime 是展示相对时间，补源首帧后证明绝对实际帧；错帧仍拒绝', () => {
  const zero = displaySecondsToSourcePoint('0', SHIFTED)
  const one = displaySecondsToSourcePoint('1', SHIFTED)
  if (!zero.ok || !one.ok) throw new Error('display conversion failed')
  const frame0 = resolveProbePoint(SHIFTED, zero.point)
  const frame30 = resolveProbePoint(SHIFTED, one.point)
  if (!frame0.ok || !frame30.ok) throw new Error('frame resolve failed')
  const actual0 = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 0,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame0.mapping,
    sourceFirstPts: 3_000,
  })
  assert.deepEqual(actual0, { ok: true, actualPts: 3_000 })
  const actual30 = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 1,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame30.mapping,
    sourceFirstPts: 3_000,
  })
  assert.deepEqual(actual30, { ok: true, actualPts: 93_000 })
  const wrong = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 0,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame30.mapping,
    sourceFirstPts: 3_000,
  })
  assert.equal(wrong.ok, false)
  if (!wrong.ok) assert.equal(wrong.code, 'BROWSER_FRAME_MISMATCH')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  attachmentLabelFor,
  lookupFrame,
  lookupFrameAtSeconds,
  mappingDurationSeconds,
  parseRational,
  rationalToNumber,
  secondsToPlayerSeconds,
} from '../app/cy-007/frame-player/positioning.ts'
import { CFR_24_PRECISION, CFR_A_V1, VFR_B_V1 } from '../../../tools/frame-baseline/frame-oracle.mts'
import { assertMatchesOracle, cfr24Mapping } from './support/frame-player-fixtures.mts'

test('播放器秒数保留三位小数，附件标签两位小数加版本文件名，非法有理数拒绝', () => {
  assert.equal(secondsToPlayerSeconds('0.041666'), '0.042')
  assert.equal(secondsToPlayerSeconds('1/24'), '0.042')
  assert.equal(secondsToPlayerSeconds('0.75'), '0.750')
  assert.equal(secondsToPlayerSeconds('0.0414'), '0.041')
  assert.equal(secondsToPlayerSeconds('0.0295'), '0.030')
  assert.equal(attachmentLabelFor('0.041666', 'sample-cfr24-v1.webm'), '0.04s · sample-cfr24-v1.webm')
  assert.equal(attachmentLabelFor('0.125', 'out.mp4'), '0.13s · out.mp4')
  assert.equal(attachmentLabelFor('0.75', 'final.mp4'), '0.75s · final.mp4')
  assert.equal(rationalToNumber('125/3'), 125 / 3)
  assert.equal(mappingDurationSeconds(cfr24Mapping()), '1')
  assert.equal(mappingDurationSeconds({ ...cfr24Mapping(), endPts: null, reliableEndKnown: false }), null)
  for (const bad of ['', 'abc', '1/0', '1/2/3', Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => parseRational(bad), `应拒绝 ${String(bad)}`)
  }
})

test('24 fps 精确边界数学命中帧 1，回读 0.041666 秒取帧 0，41.67 ms 不按 41 ms 选帧', () => {
  const mapping = cfr24Mapping()
  const exact = lookupFrameAtSeconds(mapping, '1/24')
  assert.equal(exact.ok, true)
  if (exact.ok) {
    assert.equal(exact.frameIndex, 1)
    assert.deepEqual(exact.displayIntervalMs, ['125/3', '250/3'])
    assert.equal(exact.neighborToleranceMs, 0)
  }
  const readback = lookupFrameAtSeconds(mapping, '0.041666')
  assert.equal(readback.ok && readback.frameIndex, 0)
  const at4167 = lookupFrameAtSeconds(mapping, '0.04167')
  assert.equal(at4167.ok && at4167.frameIndex, 1)
  const truncated = lookupFrameAtSeconds(mapping, '0.041')
  assert.equal(truncated.ok && truncated.frameIndex, 0)
  assert.equal(lookupFrameAtSeconds(mapping, '0').ok, true)
  assert.equal(lookupFrameAtSeconds(mapping, '1').ok, false)
  assert.equal(lookupFrameAtSeconds(mapping, '-0.001').ok, false)
})

test('CFR 25、VFR 与 24 fps 边界命中结果与 FRAME-01 独立帧表一致', () => {
  assertMatchesOracle(CFR_A_V1, [
    { ms: '0' },
    { ms: '39' },
    { ms: '40' },
    { ms: '750' },
    { ms: '1999' },
    { ms: '2000' },
    { ms: '-1' },
  ])
  assertMatchesOracle(CFR_24_PRECISION, [
    { ms: '41' },
    { ms: '41.66' },
    { ms: '125/3' },
    { ms: '41.67' },
    { ms: '42' },
    { ms: '40' },
    { ms: '1000' },
  ])
  assertMatchesOracle(VFR_B_V1, [
    { ms: '119' },
    { ms: '120' },
    { ms: '209' },
    { ms: '210' },
    { ms: '150' },
    { ms: '-1' },
  ])
  assertMatchesOracle(
    VFR_B_V1,
    ['500', '540', '619', '620', '709', '710'].map((ms) => ({ ms, raw: true })),
  )
})

test('越界、空隙、倒退、末帧时长未知与映射缺口均明确拒绝，不吸附或改取尾帧', () => {
  const base = cfr24Mapping()
  const out = lookupFrameAtSeconds(base, '1')
  assert.equal(out.ok, false)
  if (!out.ok) {
    assert.equal(out.code, 'out-of-range')
    assert.match(out.userPrompt, /超出|越界/)
  }
  assert.equal(lookupFrameAtSeconds(base, '-0.01').ok, false)

  const gapped = { ...base, presentationGaps: [{ startPts: 1000, endPts: 1500 }] }
  const gap = lookupFrameAtSeconds(gapped, '0.1')
  assert.equal(gap.ok, false)
  if (!gap.ok) {
    assert.equal(gap.code, 'gap')
    assert.match(gap.userPrompt, /空隙/)
  }
  const boundary = lookupFrame(gapped, '125')
  assert.equal(boundary.ok && boundary.frameIndex === 3, true)

  const backwardsPts = [...base.originalPts]
  backwardsPts[3] = backwardsPts[2]!
  const backwards = lookupFrame(
    { ...base, originalPts: backwardsPts, editList: { mediaTime: 0, segmentDurationTicks: 12000 } },
    '100',
  )
  assert.equal(backwards.ok, false)
  if (!backwards.ok) assert.equal(backwards.code, 'backwards')

  const unknownEnd = lookupFrame({ ...base, endPts: null, reliableEndKnown: false }, '500')
  assert.equal(unknownEnd.ok, false)
  if (!unknownEnd.ok) {
    assert.equal(unknownEnd.code, 'last-frame-unknown')
    assert.match(unknownEnd.userPrompt, /末帧/)
  }

  const proxyUnknown = lookupFrame({ ...base, proxyMappingKnown: false }, '500')
  assert.equal(proxyUnknown.ok, false)
  if (!proxyUnknown.ok) {
    assert.equal(proxyUnknown.code, 'mapping-invalid')
    assert.match(proxyUnknown.reason, /代理映射/)
  }
  assert.equal(lookupFrame({ ...base, proxyMapping: { mappedToSameVersion: false } }, '500').ok, false)
  const editMismatch = lookupFrame(
    { ...base, editList: { mediaTime: 0, segmentDurationTicks: 11000 } },
    '500',
  )
  assert.equal(editMismatch.ok, false)
  if (!editMismatch.ok) assert.equal(editMismatch.code, 'mapping-invalid')
  const badTime = lookupFrame(base, 'not-a-time')
  assert.equal(badTime.ok, false)
  if (!badTime.ok) assert.equal(badTime.code, 'invalid-time')
  assert.equal(lookupFrame({ ...base, timeBase: { num: 1, den: 0 } }, '100').ok, false)
})

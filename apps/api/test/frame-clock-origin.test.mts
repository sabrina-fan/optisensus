import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readinessInput } from './support/frame-studio-policy-fixtures.mts'
import { mapPreviewTime, parsePreviewSeconds } from '../src/mp-003-preview.ts'
import { mapRemakeTime, validateRemakeOutput } from '../src/remake-domain.ts'
import { validateFrameTiming } from '../src/reference-proposals/interval.ts'
import { validateOutputForRequest } from '../src/mp-003-validation.ts'
import { framePointSavedSeconds } from '../src/frame-attachments.ts'
import { evaluateSourceReadiness } from '../src/frame-readiness.ts'
import type { FrameMappingContext } from '../src/frame-context.ts'
import { displaySelectionPoint, frameSelectionFailure } from '../src/media-clock.ts'
import { verifyFrameOutputClock } from '../src/frame-output-verification.ts'

import {
  shiftedProbe,
  mediaTime,
  remakeSource,
  remakeOutput,
  mappedRemake,
} from './support/frame-clock-fixtures.mts'

const negativeProbe = { ...shiftedProbe, firstPts: -6_000 }
const firstInterval = { index: 0, firstPts: -6_000, endPts: -3_000 }
const firstMapping = {
  version: 'm1',
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
  sourceFirstPts: -6_000,
  frameIndex: 0,
  frameStartPts: -6_000,
  frameEndPts: -3_000,
}

test('IC-015｜负源首帧审计保留有符号秒数，展示点从零开始', () => {
  const mapping = mappedRemake(negativeProbe, '0')
  assert.deepEqual(mapping.selection.point, mediaTime(0))
  assert.equal(mapRemakeTime(negativeProbe, '-1/30').ok, false)
  for (const frameInterval of [firstInterval, undefined]) {
    const result = validateRemakeOutput(remakeOutput({ actual: mediaTime(-6000), frameInterval }), {
      source: remakeSource(negativeProbe),
      mapping,
    })
    assert.ok(result.ok, JSON.stringify(result))
    assert.equal(result.basis.actualSeconds, '-1/15')
    assert.equal(result.basis.pointSeconds, '0')
  }
})

test('IC-015｜参考帧跨时基核对负区间，左界包含、右界排除', () => {
  const plan = (pointSeconds: string, pts = 0) => ({
    index: 0,
    fraction: 0,
    requestedSeconds: pointSeconds,
    pointSeconds,
    selection: { strategy: 'timestamp' as const, point: mediaTime(pts) },
  })
  const actual = { pts: -2, timeBaseNumerator: 1, timeBaseDenominator: 30 }
  const interval = { index: 0, firstPts: -2, endPts: -1 }
  assert.equal(validateFrameTiming(negativeProbe, plan('0'), actual, interval), undefined)
  assert.equal(validateFrameTiming(negativeProbe, plan('0'), actual), undefined)
  assert.equal(
    validateFrameTiming(negativeProbe, plan('1/30', 3000), actual, interval),
    'actual_frame_not_covering_point',
  )
})

test('MP-003｜首帧号与首 PTS 必须双向一致，实际帧不得落在右界', () => {
  const request = {
    assetVersionId: 'av-shifted',
    output: { format: 'png' as const, sizing: { mode: 'source' } },
    transfer: {
      readGrants: [{ objectVersion: 'av-shifted' }],
      writeGrant: { contentType: 'image/png' as const, maxBytes: 1024 },
    },
  }
  const check = (pts: number, index: number, firstPts: number, endPts: number) =>
    validateOutputForRequest(
      remakeOutput({ actual: mediaTime(pts), frameInterval: { index, firstPts, endPts } }),
      request,
    )
  assert.ok(check(3000, 1, 3000, 6000).includes('frame_interval_invalid'))
  assert.ok(check(3001, 0, 3000, 6000).includes('frame_interval_invalid'))
  assert.ok(check(-3000, 1, -6000, -3000).includes('frame_interval_invalid'))
  assert.deepEqual(check(-6000, 0, -6000, -3000), [])
})

test('FRAME-03｜负源定位、派发与截图秒数', () => {
  const source = readinessInput({
    probe: { ...negativeProbe, assetVersionId: 'av_1', sourceObjectVersion: 'av_1' },
    mapping: firstMapping,
    requestPoint: mediaTime(-5100),
  })
  assert.equal(evaluateSourceReadiness(source).state, 'locatable')
  assert.deepEqual(displaySelectionPoint(mediaTime(-5100), negativeProbe), mediaTime(900))
  assert.equal(framePointSavedSeconds(mediaTime(-5100), -6000), '0.010')
  assert.throws(() => framePointSavedSeconds(mediaTime(-6001), -6000), RangeError)
})

test('FRAME-03｜负源回执只能覆盖对应绝对区间', () => {
  const verify = (pts: number) =>
    verifyFrameOutputClock({
      mapping: firstMapping,
      probe: negativeProbe,
      requestPoint: mediaTime(pts),
      output: { actual: mediaTime(-6000), frameInterval: firstInterval },
    })
  assert.equal(verify(-6000), undefined)
  assert.equal(verify(-6001), 'WRONG_FRAME')
  assert.equal(verify(-3000), 'WRONG_FRAME')
})

test('IC 画布｜尾帧必须结束于已确认片尾，按回执时基核对', () => {
  const actual = { pts: 55, timeBaseNumerator: 1, timeBaseDenominator: 30 }
  const check = (endPts: number, endConfirmed = true) =>
    frameSelectionFailure(
      { actual, frameInterval: { firstPts: -2, index: 57, endPts } },
      { strategy: 'tail' },
      { ...negativeProbe, endConfirmed },
    )
  assert.equal(check(57), 'frame_interval_out_of_range')
  assert.equal(check(58), undefined)
  assert.equal(check(59), 'frame_interval_out_of_range')
  assert.equal(check(58, false), 'frame_interval_out_of_range')
  assert.equal(
    frameSelectionFailure({ actual }, { strategy: 'tail' }, negativeProbe),
    'frame_interval_invalid',
  )
})

test('IC 画布｜负源首帧与显示零点一致，负显示秒数不可提交', () => {
  const output = { actual: mediaTime(-6000), frameInterval: firstInterval }
  assert.equal(frameSelectionFailure(output, { strategy: 'head' }, negativeProbe), undefined)
  const at = (pts: number) =>
    frameSelectionFailure(output, { strategy: 'timestamp', point: mediaTime(pts) }, negativeProbe)
  assert.equal(at(0), undefined)
  assert.equal(at(2999), undefined)
  assert.equal(at(3000), 'actual_frame_not_covering_point')
  for (const text of ['-1/4', '-0.25']) {
    assert.deepEqual(parsePreviewSeconds(text), { n: -1n, d: 4n })
    assert.equal(mapPreviewTime(negativeProbe, text).ok, false)
  }
})

test('FRAME-03｜无区间旧回执也不能伪造负起点或越过映射右界', () => {
  const verify = (mapping: FrameMappingContext, pts: number) =>
    verifyFrameOutputClock({
      mapping,
      requestPoint: mediaTime(pts),
      output: { actual: mediaTime(-6000) },
    })
  assert.equal(verify(firstMapping, -6000), undefined)
  assert.equal(verify(firstMapping, -3000), 'WRONG_FRAME')
  assert.equal(verify({ ...firstMapping, sourceFirstPts: 0 }, -6000), 'WRONG_FRAME')
  assert.equal(verify({ ...firstMapping, frameIndex: 1 }, -6000), 'WRONG_FRAME')
})

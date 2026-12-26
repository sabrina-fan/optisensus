import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProbeResultV3 } from '../src/mp-003-contract.ts'
import { mapPreviewTime } from '../src/mp-003-preview.ts'
import { mapRemakeTime, validateRemakeOutput } from '../src/remake-domain.ts'
import { validateFrameTiming } from '../src/reference-proposals/interval.ts'
import { validateOutputForRequest } from '../src/mp-003-validation.ts'
import {
  frameAttachmentMarker,
  framePointSavedSeconds,
  parseFrameAttachments,
} from '../src/frame-attachments.ts'
import { evaluateSourceReadiness } from '../src/frame-readiness.ts'
import type { FrameMappingContext } from '../src/frame-context.ts'
import { displaySelectionPoint } from '../src/media-clock.ts'
import { verifyFrameOutputClock } from '../src/frame-output-verification.ts'

const SHA = 'a'.repeat(64)

const shiftedProbe: ProbeResultV3 = {
  assetVersionId: 'av-shifted',
  sourceObjectVersion: 'av-shifted',
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 0,
  firstPts: 3_000,
  durationPts: 180_000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  formatName: 'mp4',
}

const zeroProbe: ProbeResultV3 = { ...shiftedProbe, firstPts: 0 }

function mediaTime(pts: number) {
  return { pts, timeBaseNumerator: 1, timeBaseDenominator: 90_000 }
}

function remakeSource(probe: ProbeResultV3) {
  return {
    sourceVersionId: probe.assetVersionId,
    sourceObjectVersion: probe.sourceObjectVersion,
    sourceSha256: SHA,
    sourceByteSize: 64,
    probe,
  }
}

function remakeOutput(overrides: Record<string, unknown> = {}) {
  return {
    byteSize: 128,
    sha256: SHA,
    contentType: 'image/png',
    actual: mediaTime(93_000),
    sourceObjectVersion: 'av-shifted',
    objectVersion: 'out-1',
    width: 1920,
    height: 1080,
    ...overrides,
  }
}

function mappedRemake(probe: ProbeResultV3, seconds: string) {
  const mapped = mapRemakeTime(probe, seconds)
  assert.equal(mapped.ok, true)
  if (!mapped.ok) throw new Error('mapping failed')
  return mapped.mapping
}

test('展示时间映射：非零首帧 0s/1s 取展示帧 0/90000，容器绝对 PTS 保持 3000/93000', () => {
  const zero = mapPreviewTime(shiftedProbe, '0')
  const one = mapPreviewTime(shiftedProbe, '1')
  assert.equal(zero.ok, true)
  assert.equal(one.ok, true)
  if (!zero.ok || !one.ok) return
  assert.deepEqual(zero.selection, { strategy: 'timestamp', point: mediaTime(0) })
  assert.deepEqual(one.selection, { strategy: 'timestamp', point: mediaTime(90_000) })
  assert.equal(zero.pointSeconds, '0')
  assert.equal(one.pointSeconds, '1')
})

test('翻拍输出：非零首帧用绝对 PTS 审计，frameInterval 与零起点兼容', () => {
  const probe = shiftedProbe
  const mappingZero = mappedRemake(probe, '0')
  const acceptedZero = validateRemakeOutput(
    remakeOutput({
      actual: mediaTime(3_000),
      frameInterval: { index: 0, firstPts: 3_000, endPts: 6_000 },
    }),
    { source: remakeSource(probe) as never, mapping: mappingZero },
  )
  assert.equal(acceptedZero.ok, true, JSON.stringify(acceptedZero))
  if (acceptedZero.ok) {
    assert.deepEqual(acceptedZero.basis.actual, mediaTime(3_000))
    assert.equal(acceptedZero.basis.actualSeconds, '1/30')
  }

  const mappingOne = mappedRemake(probe, '1')
  const acceptedOne = validateRemakeOutput(
    remakeOutput({
      actual: mediaTime(93_000),
      frameInterval: { index: 30, firstPts: 3_000, endPts: 96_000 },
    }),
    { source: remakeSource(probe) as never, mapping: mappingOne },
  )
  assert.equal(acceptedOne.ok, true, JSON.stringify(acceptedOne))
  if (acceptedOne.ok) {
    assert.deepEqual(acceptedOne.basis.actual, mediaTime(93_000))
    assert.equal(acceptedOne.basis.actualSeconds, '31/30')
    assert.equal(acceptedOne.basis.pointSeconds, '1')
  }

  const zeroMapping = mappedRemake(zeroProbe, '1')
  const zeroAccepted = validateRemakeOutput(
    remakeOutput({
      sourceObjectVersion: 'av-shifted',
      actual: mediaTime(90_000),
      frameInterval: { index: 30, firstPts: 0, endPts: 93_000 },
    }),
    { source: remakeSource(zeroProbe) as never, mapping: zeroMapping },
  )
  assert.equal(zeroAccepted.ok, true, JSON.stringify(zeroAccepted))
})

test('翻拍 VFR 长展示帧按真实 frameInterval 接受，不用平均 fps 误拒', () => {
  const probe = shiftedProbe
  const mapping = mappedRemake(probe, '1')
  const vfr = validateRemakeOutput(
    remakeOutput({
      actual: mediaTime(84_000),
      frameInterval: { index: 40, firstPts: 3_000, endPts: 111_000 },
    }),
    { source: remakeSource(probe) as never, mapping },
  )
  assert.equal(vfr.ok, true, JSON.stringify(vfr))
  if (vfr.ok) assert.equal(vfr.basis.actualSeconds, '14/15')
})

test('翻拍缺 frameInterval 保留展示时钟兼容与错帧拒绝', () => {
  const probe = shiftedProbe
  const mapping = mappedRemake(probe, '1')
  const compatible = validateRemakeOutput(remakeOutput({ actual: mediaTime(93_000) }), {
    source: remakeSource(probe) as never,
    mapping,
  })
  assert.equal(compatible.ok, true, JSON.stringify(compatible))
  const wrong = validateRemakeOutput(remakeOutput({ actual: mediaTime(96_000) }), {
    source: remakeSource(probe) as never,
    mapping,
  })
  assert.equal(wrong.ok, false)
  if (!wrong.ok) assert.equal(wrong.reason, 'actual_after_requested')
})

test('翻拍 frameInterval 严格校验起点、窗口、索引与真实帧边界', () => {
  const probe = shiftedProbe
  const mapping = mappedRemake(probe, '1')
  const cases: [Record<string, unknown>, string][] = [
    [{ index: -1, firstPts: 3_000, endPts: 96_000 }, 'frame_interval_invalid'],
    [{ index: 30, firstPts: 3_000, endPts: 96_000, extra: 1 }, 'frame_interval_invalid'],
    [{ index: 30, firstPts: 0, endPts: 96_000 }, 'frame_interval_probe_mismatch'],
    [{ index: 30, firstPts: 3_000, endPts: 183_001 }, 'frame_interval_out_of_range'],
    [{ index: 30, firstPts: 3_000, endPts: 3_000 }, 'frame_interval_invalid'],
    [{ index: 30, firstPts: 6_000, endPts: 96_000 }, 'frame_interval_probe_mismatch'],
  ]
  for (const [interval, reason] of cases) {
    const result = validateRemakeOutput(
      remakeOutput({ actual: mediaTime(93_000), frameInterval: interval }),
      { source: remakeSource(probe) as never, mapping },
    )
    assert.equal(result.ok, false, JSON.stringify(interval))
    if (!result.ok) assert.equal(result.reason, reason, JSON.stringify(interval))
  }
  const outside = validateRemakeOutput(
    remakeOutput({
      actual: mediaTime(99_000),
      frameInterval: { index: 30, firstPts: 3_000, endPts: 96_000 },
    }),
    { source: remakeSource(probe) as never, mapping },
  )
  assert.equal(outside.ok, false)
  if (!outside.ok) assert.equal(outside.reason, 'frame_interval_actual_outside')
})

test('参考片关键帧：绝对 actualSeconds 审计，frameInterval 校验请求展示窗口', () => {
  const probe = shiftedProbe
  const plan = {
    index: 0,
    fraction: 0.6,
    requestedSeconds: '1',
    pointSeconds: '1',
    selection: { strategy: 'timestamp' as const, point: mediaTime(90_000) },
  }
  const accepted = validateFrameTiming(probe, plan, mediaTime(93_000), {
    index: 30,
    firstPts: 3_000,
    endPts: 96_000,
  })
  assert.equal(accepted, undefined)
  const wrong = validateFrameTiming(probe, plan, mediaTime(90_000), {
    index: 30,
    firstPts: 3_000,
    endPts: 93_000,
  })
  assert.equal(wrong, 'actual_frame_not_covering_point')
  const compatible = validateFrameTiming(probe, plan, mediaTime(93_000))
  assert.equal(compatible, undefined)
  const wrongFallback = validateFrameTiming(probe, plan, mediaTime(96_000))
  assert.equal(wrongFallback, 'actual_after_requested')
})

test('输出协议允许可选 frameInterval，并校验形状与自洽区间', () => {
  const request = {
    assetVersionId: 'av-shifted',
    output: { format: 'png' as const, sizing: { mode: 'source' } },
    transfer: {
      readGrants: [{ objectVersion: 'av-shifted' }],
      writeGrant: { contentType: 'image/png' as const, maxBytes: 1024 },
    },
  }
  const base = remakeOutput({ frameInterval: { index: 30, firstPts: 3_000, endPts: 96_000 } })
  assert.deepEqual(validateOutputForRequest(base, request), [])
  const malformed = validateOutputForRequest(
    remakeOutput({ frameInterval: { index: 30, firstPts: 3_000 } }),
    request,
  )
  assert.ok(malformed.includes('frame_interval_invalid'))
  const inconsistent = validateOutputForRequest(
    remakeOutput({
      actual: mediaTime(96_000),
      frameInterval: { index: 30, firstPts: 3_000, endPts: 96_000 },
    }),
    request,
  )
  assert.ok(inconsistent.includes('frame_interval_invalid'))
})

test('CY 截图展示秒数：非零首帧按源首帧换算，映射起点不一致或错秒数拒绝', () => {
  assert.equal(framePointSavedSeconds(mediaTime(93_000), 3_000), '1.000')
  assert.equal(framePointSavedSeconds(mediaTime(93_000), 0), '1.033')
  const entry = {
    sequence: 1,
    seconds: '1.000',
    versionId: 'av-shifted',
    contentType: 'image/jpeg',
    byteSize: 128,
    width: 1920,
    height: 1080,
  }
  const accepted = parseFrameAttachments([entry], {
    versionId: 'av-shifted',
    fileName: 'clip.mp4',
    requestPoint: mediaTime(93_000),
    sourceFirstPts: 3_000,
  })
  assert.equal(accepted.ok, true, JSON.stringify(accepted))
  if (accepted.ok) {
    assert.equal(accepted.attachments[0]!.savedSeconds, '1.000')
    assert.equal(accepted.attachments[0]!.marker, frameAttachmentMarker(1, '1.000', 'av-shifted'))
  }
  const wrongSeconds = parseFrameAttachments([entry], {
    versionId: 'av-shifted',
    fileName: 'clip.mp4',
    requestPoint: mediaTime(93_000),
    sourceFirstPts: 0,
  })
  assert.equal(wrongSeconds.ok, false)
  if (!wrongSeconds.ok) assert.equal(wrongSeconds.code, 'SCREENSHOT_SECONDS_MISMATCH')
})

test('CY 截图就绪：映射源首帧与探测一致才可定位', () => {
  const mapping = (sourceFirstPts: number): FrameMappingContext => ({
    version: 'probe-cfr-1_90000-30_1',
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
    frameIndex: 30,
    frameStartPts: 93_000,
    frameEndPts: 96_000,
    sourceFirstPts,
  })
  const readiness = (sourceFirstPts: number) =>
    evaluateSourceReadiness({
      link: {
        platformVersionId: 'av-shifted',
        sha256: SHA,
        byteSize: 64,
        contentType: 'video/mp4',
        fileName: 'clip.mp4',
      },
      reference: { state: 'active' },
      holds: { library: true, reference: true },
      platformVersion: {
        versionId: 'av-shifted',
        status: 'ready',
        sha256: SHA,
        byteSize: 64,
        contentType: 'video/mp4',
      } as never,
      probe: shiftedProbe,
      mapping: mapping(sourceFirstPts),
      requestPoint: mediaTime(93_000),
    })
  const matched = readiness(3_000)
  assert.equal(matched.state, 'locatable', JSON.stringify(matched))
  const mismatched = readiness(0)
  assert.equal(mismatched.state, 'failed')
  assert.equal(mismatched.reason, 'MAPPING_MISMATCH')
})

test('CY 任务边界：绝对选择点换算为中台展示点，跨时间基保持精确且拒绝负值', () => {
  assert.deepEqual(displaySelectionPoint(mediaTime(3_000), shiftedProbe), mediaTime(0))
  assert.deepEqual(displaySelectionPoint(mediaTime(93_000), shiftedProbe), mediaTime(90_000))
  assert.deepEqual(displaySelectionPoint(mediaTime(90_000), zeroProbe), mediaTime(90_000))
  assert.deepEqual(
    displaySelectionPoint(mediaTime(93_000), {
      ...shiftedProbe,
      firstPts: 1,
      timeBaseNumerator: 1,
      timeBaseDenominator: 30,
    }),
    mediaTime(90_000),
  )
  assert.equal(displaySelectionPoint(mediaTime(2_999), shiftedProbe), undefined)
  assert.equal(displaySelectionPoint(mediaTime(3_000), { ...shiftedProbe, firstPts: 6_000 }), undefined)
})

test('CY 输出时钟：请求点用绝对 PTS、区间用实际时基严格校验，保留旧输出兼容', () => {
  const mapping: FrameMappingContext = {
    version: 'probe-cfr-1_90000-30_1',
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
    frameIndex: 30,
    frameStartPts: 93_000,
    frameEndPts: 96_000,
    sourceFirstPts: 3_000,
  }
  const output = (overrides: Record<string, unknown> = {}) => ({
    actual: mediaTime(93_000),
    frameInterval: { index: 30, firstPts: 3_000, endPts: 96_000 },
    ...overrides,
  })
  const verify = (raw: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
    verifyFrameOutputClock({ mapping, requestPoint: mediaTime(93_000), output: raw, ...overrides })
  assert.equal(verify(output()), undefined)
  assert.equal(verify({ actual: mediaTime(93_000) }), undefined)
  assert.equal(verify(output({ frameInterval: { index: 30, firstPts: 0, endPts: 96_000 } })), 'WRONG_FRAME')
  assert.equal(
    verify(output({ frameInterval: { index: 31, firstPts: 3_000, endPts: 96_000 } })),
    'WRONG_FRAME',
  )
  assert.equal(
    verify(output({ frameInterval: { index: 30, firstPts: 3_000, endPts: 99_000 } })),
    'WRONG_FRAME',
  )
  assert.equal(verify(output(), { requestPoint: mediaTime(96_000) }), 'WRONG_FRAME')
  assert.equal(verify(output({ actual: mediaTime(99_000) })), 'WRONG_FRAME')
  assert.equal(verify(output({ frameInterval: { index: 30, firstPts: 3_000 } })), 'ACTUAL_PTS_UNPROVEN')
  const { sourceFirstPts: _sourceFirstPts, ...mappingWithoutOrigin } = mapping
  assert.equal(
    verifyFrameOutputClock({
      mapping: mappingWithoutOrigin,
      requestPoint: mediaTime(93_000),
      output: output(),
    }),
    'ACTUAL_PTS_UNPROVEN',
  )
  assert.equal(
    verifyFrameOutputClock({
      mapping: mappingWithoutOrigin,
      requestPoint: mediaTime(93_000),
      probe: shiftedProbe,
      output: output(),
    }),
    undefined,
  )
})

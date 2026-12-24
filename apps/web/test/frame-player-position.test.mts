import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAttachEvidence } from '../app/cy-007/frame-player/attach-evidence.ts'
import { resolveFramePosition } from '../app/cy-007/frame-player/positioning.ts'
import { CFR_A_V1, CFR_A_V2_SAME_NAME } from '../../../tools/frame-baseline/frame-oracle.mts'
import { cfr24Mapping, cfr25Sample, sampleV1, version } from './support/frame-player-fixtures.mts'

function resolvePresented(readbackSeconds: string, frameLabel: string, presentedMediaTimeSeconds: string) {
  return resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds,
    observed: {
      versionMarker: 'CFR24-SAMPLE',
      frameLabel,
      source: 'frame-pixels',
      presentedMediaTimeSeconds,
    },
  })
}

test('24 fps 请求 1/24 秒、回读 0.041666 秒且确认显示帧 0 时取帧 0，精确定位另存', () => {
  const result = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '0' },
  })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.frameIndex, 0)
  assert.equal(result.requestedFrameIndex, 1)
  assert.equal(result.savedPlayerSeconds, '0.042')
  assert.equal(result.attachmentLabel, '0.04s · sample-cfr24-v1.webm')
  assert.deepEqual(result.exactPosition, {
    requestedSeconds: '1/24',
    requestedMs: '125/3',
    readbackSeconds: '20833/500000',
    readbackMs: '20833/500',
    normalizedMs: '20833/500',
    frameIndex: 0,
    framePts: 0,
    originalPts: 0,
    timeBase: { num: 1, den: 12000 },
    displayIntervalMs: ['0', '125/3'],
    burnedLabel: '0',
    versionMarker: 'CFR24-SAMPLE',
    legacyTimeMs: null,
    losslessForLegacyTimeMs: false,
    presentedMediaTimeSeconds: null,
    presentedMediaTimeMs: null,
  })
  assert.equal(
    result.warnings.some((warning) => warning.includes('不同帧')),
    true,
  )
  assert.equal(
    result.exactPosition.displayIntervalMs[1],
    '125/3',
    '边界以精确有理数保存，不能格式化成 41 ms 再反推',
  )
})

test('数学边界命中 1 的算例取帧 1，41.67 ms 不按 41 ms 选帧', () => {
  const exact = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '1/24',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '1' },
  })
  assert.equal(exact.ok, true)
  if (exact.ok) {
    assert.equal(exact.frameIndex, 1)
    assert.equal(exact.requestedFrameIndex, 1)
    assert.deepEqual(exact.displayIntervalMs, ['125/3', '250/3'])
    assert.deepEqual(exact.warnings, [])
  }

  const at4167 = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '0.04167',
    readbackSeconds: '0.04167',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '1' },
  })
  assert.equal(at4167.ok, true)
  if (at4167.ok) {
    assert.equal(at4167.frameIndex, 1)
    assert.equal(at4167.exactPosition.readbackMs, '4167/100')
    assert.equal(at4167.savedPlayerSeconds, '0.042')
    assert.equal(at4167.attachmentLabel, '0.04s · sample-cfr24-v1.webm')
  }

  const truncated = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '0.041',
    readbackSeconds: '0.041',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '0' },
  })
  assert.equal(truncated.ok, true)
  if (truncated.ok) assert.equal(truncated.frameIndex, 0)
})

test('无法证实显示帧、版本或帧号不一致时提示且不派发', () => {
  const noObserved = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: null,
  })
  assert.equal(noObserved.ok, false)
  if (!noObserved.ok) {
    assert.equal(noObserved.code, 'display-unconfirmed')
    assert.match(noObserved.userPrompt, /无法证实/)
  }

  const noReadback = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: null,
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '0' },
  })
  assert.equal(noReadback.ok, false)
  if (!noReadback.ok) assert.equal(noReadback.code, 'display-unconfirmed')

  const wrongMarker = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: { versionMarker: 'CFR24-RAW', frameLabel: '0' },
  })
  assert.equal(wrongMarker.ok, false)
  if (!wrongMarker.ok) assert.equal(wrongMarker.code, 'version-mismatch')

  const wrongFrame = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '1' },
  })
  assert.equal(wrongFrame.ok, false)
  if (!wrongFrame.ok) assert.equal(wrongFrame.code, 'frame-mismatch')

  const v2 = version({
    id: 'cfr24-sample-v2',
    kind: 'sample',
    filename: 'sample-cfr24-v2.webm',
    marker: 'CFR24-SAMPLE-V2',
  })
  const sameNameDifferentVersion = resolveFramePosition({
    version: v2,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '0' },
  })
  assert.equal(sameNameDifferentVersion.ok, false)
  if (!sameNameDifferentVersion.ok) assert.equal(sameNameDifferentVersion.code, 'version-mismatch')
  assert.notEqual(CFR_A_V1.sourceSha256, CFR_A_V2_SAME_NAME.sourceSha256)
})

test('越界请求不能被浏览器钳制的回读吸附，空隙与末帧未知映射直接提示', () => {
  const outOfRange = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1.5',
    readbackSeconds: '0.999',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '23' },
  })
  assert.equal(outOfRange.ok, false)
  if (!outOfRange.ok) {
    assert.equal(outOfRange.code, 'out-of-range')
    assert.match(outOfRange.userPrompt, /超出|越界/)
  }

  const readbackOut = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '1',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '23' },
  })
  assert.equal(readbackOut.ok, false)
  if (!readbackOut.ok) assert.equal(readbackOut.code, 'out-of-range')

  const gapVersion = version({
    id: 'cfr24-gap-v1',
    kind: 'sample',
    filename: 'sample-gap-v1.webm',
    marker: 'CFR24-GAP',
    mapping: { ...cfr24Mapping(), presentationGaps: [{ startPts: 1000, endPts: 1500 }] },
  })
  const gap = resolveFramePosition({
    version: gapVersion,
    requestedSeconds: '0.1',
    readbackSeconds: '0.1',
    observed: { versionMarker: 'CFR24-GAP', frameLabel: '0' },
  })
  assert.equal(gap.ok, false)
  if (!gap.ok) assert.equal(gap.code, 'gap')

  const noEnd = resolveFramePosition({
    version: version({
      id: 'cfr24-noend-v1',
      kind: 'sample',
      filename: 'sample-noend-v1.webm',
      marker: 'CFR24-NOEND',
      mapping: { ...cfr24Mapping(), endPts: null, reliableEndKnown: false },
    }),
    requestedSeconds: '0.5',
    readbackSeconds: '0.5',
    observed: { versionMarker: 'CFR24-NOEND', frameLabel: '0' },
  })
  assert.equal(noEnd.ok, false)
  if (!noEnd.ok) assert.equal(noEnd.code, 'last-frame-unknown')
})

test('浏览器呈现帧时间与回读时间及像素帧号一致时保存呈现时间', () => {
  const aligned = resolvePresented('1/24', '1', '1/24')
  assert.equal(aligned.ok, true)
  if (aligned.ok) {
    assert.equal(aligned.frameIndex, 1)
    assert.equal(aligned.exactPosition.presentedMediaTimeSeconds, '1/24')
    assert.equal(aligned.exactPosition.presentedMediaTimeMs, '125/3')
  }

  const zero = resolvePresented('0.041666', '0', '0')
  assert.equal(zero.ok, true)
  if (zero.ok) {
    assert.equal(zero.exactPosition.presentedMediaTimeSeconds, '0')
    assert.equal(zero.exactPosition.presentedMediaTimeMs, '0')
  }
})

test('浏览器呈现帧时间与回读不一致、无效或越界时阻断', () => {
  const presentedNextFrame = resolvePresented('0.041666', '0', '1/24')
  assert.equal(presentedNextFrame.ok, false)
  if (!presentedNextFrame.ok) {
    assert.equal(presentedNextFrame.code, 'frame-mismatch')
    assert.match(presentedNextFrame.userPrompt, /呈现帧时间与画面不一致/)
  }

  const presentedPreviousFrame = resolvePresented('1/24', '1', '0')
  assert.equal(presentedPreviousFrame.ok, false)
  if (!presentedPreviousFrame.ok) assert.equal(presentedPreviousFrame.code, 'frame-mismatch')

  for (const [presented, code, prompt] of [
    ['bad', 'display-unconfirmed', /无法证实呈现帧时间/],
    ['-0.001', 'out-of-range', /超出可判定区间/],
    ['5', 'out-of-range', /超出|越界/],
  ] as const) {
    const blocked = resolvePresented('0.041666', '0', presented)
    assert.equal(blocked.ok, false, presented)
    if (!blocked.ok) {
      assert.equal(blocked.code, code, presented)
      assert.match(blocked.userPrompt, prompt, presented)
    }
  }
})

test('附图证据区分浏览器像素观测与固定注入测试替身，并记录呈现帧时间', () => {
  const pixelAligned = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: {
      versionMarker: 'CFR24-SAMPLE',
      frameLabel: '0',
      source: 'frame-pixels',
      presentedMediaTimeSeconds: '0',
    },
  })
  assert.equal(pixelAligned.ok, true)
  if (pixelAligned.ok) {
    const evidence = buildAttachEvidence(pixelAligned, sampleV1)
    assert.match(evidence.observationSource, /浏览器像素解码/)
    assert.match(evidence.actualFrameTime, /呈现 0s（0 ms）/)
    assert.match(evidence.actualFrameTime, /CFR24-SAMPLE#0/)
  }

  const injected = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: {
      versionMarker: 'CFR24-SAMPLE',
      frameLabel: '0',
      source: 'test-double',
    },
  })
  assert.equal(injected.ok, true)
  if (injected.ok) {
    const evidence = buildAttachEvidence(injected, sampleV1)
    assert.match(evidence.observationSource, /固定注入测试替身/)
    assert.match(evidence.actualFrameTime, /呈现 未读取/)
  }
})

test('精确定位默认无损保存，旧契约只接受整数毫秒且不截断跨帧', () => {
  const exact = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '0' },
    contract: 'exact',
  })
  assert.equal(exact.ok, true)
  if (exact.ok) assert.equal(exact.exactPosition.losslessForLegacyTimeMs, false)

  const legacy = resolveFramePosition({
    version: sampleV1,
    requestedSeconds: '1/24',
    readbackSeconds: '0.041666',
    observed: { versionMarker: 'CFR24-SAMPLE', frameLabel: '0' },
    contract: 'mp-003-0.1.0',
  })
  assert.equal(legacy.ok, false)
  if (!legacy.ok) {
    assert.equal(legacy.code, 'contract-loss')
    assert.match(legacy.userPrompt, /整数毫秒|无损/)
  }

  const okLegacy = resolveFramePosition({
    version: cfr25Sample,
    requestedSeconds: '0.75',
    readbackSeconds: '0.75',
    observed: { versionMarker: 'CFR25-SAMPLE', frameLabel: '18' },
    contract: 'mp-003-0.1.0',
  })
  assert.equal(okLegacy.ok, true)
  if (okLegacy.ok) {
    assert.equal(okLegacy.frameIndex, 18)
    assert.equal(okLegacy.exactPosition.losslessForLegacyTimeMs, true)
    assert.equal(okLegacy.exactPosition.legacyTimeMs, 750)
    assert.equal(okLegacy.savedPlayerSeconds, '0.750')
    assert.equal(okLegacy.attachmentLabel, '0.75s · sample-cfr25-v1.webm')
  }
})

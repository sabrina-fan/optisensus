import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  REMAKE_MAX_OUTPUT_BYTES,
  mapRemakeTime,
  parseRemakeFrameBody,
  parseRemakeImportBody,
  remakeDurationSeconds,
  validateProbeResultV3,
  validateRemakeOutput,
  validateRemakeProbe,
} from '../src/remake-domain.ts'

const SHA = 'a'.repeat(64)

function probe(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    assetVersionId: 'av-1',
    sourceObjectVersion: 'av-1',
    width: 1920,
    height: 1080,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 0,
    firstPts: 0,
    durationPts: 90000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90000,
    frameRateNumerator: 30,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: true,
    videoCodec: 'h264',
    audioCodec: 'aac',
    formatName: 'mp4',
    ...overrides,
  }
}

function output(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    byteSize: 128,
    sha256: SHA,
    contentType: 'image/png',
    actual: { pts: 30000, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
    sourceObjectVersion: 'av-1',
    objectVersion: 'out-1',
    width: 1920,
    height: 1080,
    ...overrides,
  }
}

function source(overrides: Record<string, unknown> = {}) {
  return {
    sourceVersionId: 'av-1',
    sourceObjectVersion: 'av-1',
    sourceSha256: SHA,
    sourceByteSize: 64,
    probe: probe() as never,
    ...overrides,
  }
}

function mapping(seconds = '1/3') {
  const probeResult = validateProbeResultV3(probe())
  assert.equal(probeResult.ok, true)
  if (!probeResult.ok) throw new Error('probe invalid')
  const mapped = mapRemakeTime(probeResult.probe, seconds)
  assert.equal(mapped.ok, true)
  if (!mapped.ok) throw new Error('time invalid')
  return mapped.mapping
}

test('探测结果严格校验字段、几何与结束确认', () => {
  assert.equal(validateProbeResultV3(probe()).ok, true)
  assert.equal(remakeDurationSeconds(probe() as never), '1')
  const rotated = validateProbeResultV3(
    probe({ width: 1080, height: 1920, codedWidth: 1920, codedHeight: 1080, rotation: 90 }),
  )
  assert.equal(rotated.ok, true)

  const cases: [Record<string, unknown>, string][] = [
    [{ endConfirmed: false, endReason: 'moov_truncated' }, 'source_end_not_confirmed'],
    [{ endConfirmed: 'yes' }, 'probe_end_flag_invalid'],
    [{ assetVersionId: '' }, 'probe_version_missing'],
    [{ videoCodec: '' }, 'probe_codec_missing'],
    [{ hasAudio: 'true' }, 'probe_audio_flag_invalid'],
    [{ extra: true }, 'probe_fields_invalid'],
    [{ codedWidth: 1280 }, '展示尺寸与编码尺寸和旋转不一致'],
    [{ width: 1280 }, '展示尺寸与编码尺寸和旋转不一致'],
    [{ width: 1080, height: 1920, rotation: 180 }, '展示尺寸与编码尺寸和旋转不一致'],
    [{ rotation: 45 }, '旋转方向无效'],
    [{ durationPts: 0 }, '探测参数不完整'],
    [{ timeBaseDenominator: 0 }, '探测参数不完整'],
    [{ frameRateNumerator: -30 }, '探测参数不完整'],
    [{ firstPts: 1.5 }, '探测参数不完整'],
  ]
  for (const [overrides, reason] of cases) {
    const result = validateProbeResultV3(probe(overrides))
    assert.equal(result.ok, false, JSON.stringify(overrides))
    if (!result.ok) assert.equal(result.reason, reason)
  }
  assert.equal(validateProbeResultV3(null).ok, false)
})

test('探测版本锁与源版本不一致时拒绝', () => {
  const ok = validateRemakeProbe(probe(), { sourceVersionId: 'av-1', sourceObjectVersion: 'av-1' })
  assert.equal(ok.ok, true)
  const versionMismatch = validateRemakeProbe(probe(), {
    sourceVersionId: 'av-2',
    sourceObjectVersion: 'av-1',
  })
  assert.equal(versionMismatch.ok, false)
  if (!versionMismatch.ok) {
    assert.equal(versionMismatch.code, 'REMAKE_SOURCE_PROBE_MISMATCH')
    assert.equal(versionMismatch.reason, 'probe_version_mismatch')
  }
  const objectMismatch = validateRemakeProbe(probe({ sourceObjectVersion: 'other-obj' }), {
    sourceVersionId: 'av-1',
    sourceObjectVersion: 'av-1',
  })
  assert.equal(objectMismatch.ok, false)
  if (!objectMismatch.ok) assert.equal(objectMismatch.reason, 'probe_object_version_mismatch')
  const indeterminate = validateRemakeProbe(probe({ endConfirmed: false }), {
    sourceVersionId: 'av-1',
    sourceObjectVersion: 'av-1',
  })
  assert.equal(indeterminate.ok, false)
  if (!indeterminate.ok) {
    assert.equal(indeterminate.code, 'REMAKE_SOURCE_INDETERMINATE')
    assert.equal(indeterminate.reason, 'source_end_not_confirmed')
  }
})

test('时间点按精确有理数映射，负值与边界外拒绝', () => {
  const probeResult = validateProbeResultV3(probe())
  assert.equal(probeResult.ok, true)
  if (!probeResult.ok) throw new Error('probe invalid')

  const third = mapRemakeTime(probeResult.probe, '1/3')
  assert.equal(third.ok, true)
  if (third.ok) {
    assert.equal(third.mapping.requestedSeconds, '1/3')
    assert.equal(third.mapping.pointSeconds, '1/3')
    assert.equal(third.mapping.durationSeconds, '1')
    assert.deepEqual(third.mapping.selection, {
      strategy: 'timestamp',
      point: { pts: 30000, timeBaseNumerator: 1, timeBaseDenominator: 90000 },
    })
  }
  const longerProbe = validateProbeResultV3(probe({ durationPts: 180000 }))
  assert.equal(longerProbe.ok, true)
  if (!longerProbe.ok) throw new Error('long probe invalid')
  const decimal = mapRemakeTime(longerProbe.probe, ' 1.500 ')
  assert.equal(decimal.ok, true)
  if (decimal.ok) {
    assert.equal(decimal.mapping.requestedSeconds, '3/2')
    assert.equal(decimal.mapping.pointSeconds, '3/2')
    assert.equal(decimal.mapping.selection.point.pts, 135000)
  }
  const numberInput = mapRemakeTime(probeResult.probe, 0.5)
  assert.equal(numberInput.ok, true)
  if (numberInput.ok) assert.equal(numberInput.mapping.requestedSeconds, '1/2')

  for (const value of ['1', '2', -1, '-1/3', 1]) {
    const rejected = mapRemakeTime(probeResult.probe, value)
    assert.equal(rejected.ok, false, String(value))
    if (!rejected.ok) {
      assert.equal(rejected.code, 'REMAKE_TIME_OUT_OF_RANGE')
      assert.equal(rejected.status, 422)
    }
  }
  for (const value of ['abc', '1e3', '1/0', '1.2.3', '', -0.00000001, Number.NaN, Number.POSITIVE_INFINITY]) {
    const rejected = mapRemakeTime(probeResult.probe, value)
    assert.equal(rejected.ok, false, String(value))
    if (!rejected.ok) {
      assert.equal(rejected.code, 'REMAKE_TIME_INVALID')
      assert.equal(rejected.status, 400)
    }
  }
})

function assertAcceptedOutputs(): void {
  const valid = validateRemakeOutput(output(), { source: source() as never, mapping: mapping() })
  assert.equal(valid.ok, true)
  if (valid.ok) {
    assert.equal(valid.basis.sourceVersionId, 'av-1')
    assert.equal(valid.basis.sourceObjectVersion, 'av-1')
    assert.equal(valid.basis.actualSeconds, '1/3')
    assert.equal(valid.basis.frameDurationSeconds, '1/30')
    assert.equal(valid.basis.output.sha256, SHA)
    assert.equal(valid.basis.output.contentType, 'image/png')
  }
  const earlierFrame = validateRemakeOutput(
    output({ actual: { pts: 29999, timeBaseNumerator: 1, timeBaseDenominator: 90000 } }),
    { source: source() as never, mapping: mapping() },
  )
  assert.equal(earlierFrame.ok, true)
  if (earlierFrame.ok) assert.equal(earlierFrame.basis.actualSeconds, '29999/90000')

  const laterFrame = validateRemakeOutput(
    output({ actual: { pts: 33000, timeBaseNumerator: 1, timeBaseDenominator: 90000 } }),
    { source: source() as never, mapping: mapping() },
  )
  assert.equal(laterFrame.ok, false)
  if (!laterFrame.ok) assert.equal(laterFrame.reason, 'actual_after_requested')

  const previousBoundary = validateRemakeOutput(
    output({ actual: { pts: 27000, timeBaseNumerator: 1, timeBaseDenominator: 90000 } }),
    { source: source() as never, mapping: mapping() },
  )
  assert.equal(previousBoundary.ok, false)
  if (!previousBoundary.ok) assert.equal(previousBoundary.reason, 'actual_frame_not_covering_point')

  const zeroPointMapping = mapping('0')
  const zeroAtBoundary = validateRemakeOutput(
    output({ actual: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 90000 } }),
    { source: source() as never, mapping: zeroPointMapping },
  )
  assert.equal(zeroAtBoundary.ok, true)
  const zeroNegative = validateRemakeOutput(
    output({ actual: { pts: -1, timeBaseNumerator: 1, timeBaseDenominator: 90000 } }),
    { source: source() as never, mapping: zeroPointMapping },
  )
  assert.equal(zeroNegative.ok, false)
  if (!zeroNegative.ok) assert.equal(zeroNegative.reason, 'actual_negative')
}

function assertRotatedOutputs(): void {
  const rotatedSource = source({
    probe: probe({ width: 1080, height: 1920, codedWidth: 1920, codedHeight: 1080, rotation: 90 }),
  })
  const rotatedGood = validateRemakeOutput(output({ width: 1080, height: 1920 }), {
    source: rotatedSource as never,
    mapping: mapping(),
  })
  assert.equal(rotatedGood.ok, true)
  const rotatedWrong = validateRemakeOutput(output({ width: 1080, height: 1079 }), {
    source: rotatedSource as never,
    mapping: mapping(),
  })
  assert.equal(rotatedWrong.ok, false)
  if (!rotatedWrong.ok) assert.equal(rotatedWrong.reason, 'output_dimensions_mismatch')
  const rotatedUpscaled = validateRemakeOutput(output({ width: 1920, height: 1080 }), {
    source: rotatedSource as never,
    mapping: mapping(),
  })
  assert.equal(rotatedUpscaled.ok, false)
  if (!rotatedUpscaled.ok) assert.equal(rotatedUpscaled.reason, 'upscaling_not_allowed')
}

function assertRejectedOutputReasons(): void {
  const failures: [Record<string, unknown>, string][] = [
    [{ extra: true }, 'output_fields_invalid'],
    [{ short: true }, 'output_fields_invalid'],
    [{ contentType: 'image/jpeg' }, 'content_type_mismatch'],
    [{ sha256: 'A'.repeat(64) }, 'sha256_invalid'],
    [{ byteSize: 0 }, 'byte_size_invalid'],
    [{ byteSize: REMAKE_MAX_OUTPUT_BYTES + 1 }, 'byte_size_invalid'],
    [{ objectVersion: '' }, 'object_version_missing'],
    [{ sourceObjectVersion: 'av-2' }, 'source_object_version_mismatch'],
    [{ width: 1919 }, 'output_dimensions_mismatch'],
    [{ width: 3840, height: 2160 }, 'upscaling_not_allowed'],
    [
      { actual: { pts: 30000, timeBaseNumerator: 1, timeBaseDenominator: 90000, extra: 1 } },
      'actual_invalid',
    ],
    [{ actual: { pts: 30000.5, timeBaseNumerator: 1, timeBaseDenominator: 90000 } }, 'actual_invalid'],
    [{ actual: null }, 'actual_invalid'],
  ]
  for (const [overrides, reason] of failures) {
    const result = validateRemakeOutput(output(overrides), {
      source: source() as never,
      mapping: mapping(),
    })
    assert.equal(result.ok, false, JSON.stringify(overrides))
    if (!result.ok) assert.equal(result.reason, reason, JSON.stringify(overrides))
  }
}

test('结果校验锁定源对象版本、尺寸、摘要与显示帧窗口', () => {
  assertAcceptedOutputs()
  assertRotatedOutputs()
  assertRejectedOutputReasons()
})

test('请求体仅接受声明的字段并拒绝身份字段注入', () => {
  assert.deepEqual(parseRemakeImportBody({ assetId: 'ast_1', versionId: 'av_1' }), {
    ok: true,
    value: { assetId: 'ast_1', versionId: 'av_1' },
  })
  assert.deepEqual(parseRemakeImportBody({ assetId: 'ast_1' }), { ok: false, tampered: false })
  assert.deepEqual(parseRemakeImportBody({ assetId: 'ast_1', versionId: 'av_1', ownerNamespace: 'ns_x' }), {
    ok: false,
    tampered: true,
  })
  assert.deepEqual(parseRemakeImportBody({ assetId: 'ast_1', versionId: 'av_1', extra: 1 }), {
    ok: false,
    tampered: false,
  })

  assert.deepEqual(parseRemakeFrameBody({ timeSeconds: '1/3' }), {
    ok: true,
    value: { timeSeconds: '1/3' },
  })
  assert.deepEqual(parseRemakeFrameBody({ timeSeconds: 0.5, requestKey: 'req-1:a_b.c' }), {
    ok: true,
    value: { timeSeconds: 0.5, requestKey: 'req-1:a_b.c' },
  })
  for (const bad of [
    {},
    { timeSeconds: '1/3', extra: 1 },
    { timeSeconds: '1/3', requestKey: 'bad key' },
    { timeSeconds: '1/3', requestKey: 'x'.repeat(65) },
    { timeSeconds: '' },
    { timeSeconds: 'abc' },
    { timeSeconds: true },
    { timeSeconds: '1/3', workbench: 'ic' },
  ]) {
    const parsed = parseRemakeFrameBody(bad)
    assert.equal(parsed.ok, false, JSON.stringify(bad))
    if (!parsed.ok) {
      assert.equal(parsed.tampered, Object.hasOwn(bad, 'workbench'))
    }
  }
})

import assert from 'node:assert/strict'
import {
  compositionPolicyView,
  parseComposeBody,
  parseFinalReadGrantBody,
  JM_COMPOSITION_FORMAT,
} from '../../src/jm/composition-policy.ts'
import { classifyCompositions, compositionView } from '../../src/jm/composition-view.ts'
import {
  compositionTimingOf,
  validateCompositionInputs,
  validateCompositionOutput,
  type CompositionClipProbe,
} from '../../src/jm/composition-validation.ts'
import { parseJm } from '../../src/jm/values.ts'
import { clip, output, record, source, throwsJm } from './jm-014-composition-domain-fixtures.mts'

export function assertPolicyContract(): void {
  assert.deepEqual(JM_COMPOSITION_FORMAT, {
    width: 720,
    height: 1280,
    fps: 24,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    audioCodec: 'aac',
    audioChannels: 1,
    audioSampleRate: 44100,
  })
  const policy = compositionPolicyView()
  const lowPolicy = compositionPolicyView(719)
  const highPolicy = compositionPolicyView(720)
  assert.deepEqual(lowPolicy.composition, { ...JM_COMPOSITION_FORMAT, width: 480, height: 854 })
  assert.deepEqual(highPolicy.composition, JM_COMPOSITION_FORMAT)
  assert.equal(policy.billing.submitsToJimeng, false)
  assert.equal(policy.billing.consumesCredits, false)
  assert.ok(policy.billing.note.includes('不提交即梦'))
  assert.ok(policy.billing.note.includes('不消耗积分'))
  assert.equal(policy.license.provider, 'jimeng')
  assert.equal(policy.license.officialWatermarkFreeRequired, true)
  assert.equal(policy.license.watermarkEraseDefault, false)
  assert.equal(policy.license.watermarkEraseEnabled, false)
  assert.ok(policy.license.note.includes('官方无水印'))
  assert.ok(policy.license.note.includes('delogo'))
  const limitations = policy.limitations.join('\n')
  for (const keyword of [
    '按段落顺序',
    '720×1280',
    '480×854',
    '24fps',
    'AAC',
    '44.1kHz',
    '未通过复核',
    '历史版本',
  ]) {
    assert.ok(limitations.includes(keyword))
  }
}

export function assertComposeBodyRules(): void {
  assert.deepEqual(parseComposeBody({ expectedVersion: 2, licenseAuthorized: true }), {
    ok: true,
    value: { expectedVersion: 2, licenseAuthorized: true, watermarkErase: false },
  })
  assert.deepEqual(parseComposeBody({ expectedVersion: 2, licenseAuthorized: true, watermarkErase: false }), {
    ok: true,
    value: { expectedVersion: 2, licenseAuthorized: true, watermarkErase: false },
  })
  const licenseDenied = parseComposeBody({ expectedVersion: 2, licenseAuthorized: false })
  assert.equal(!licenseDenied.ok && licenseDenied.code, 'JM_WATERMARK_LICENSE_REQUIRED')
  throwsJm(() => parseJm(licenseDenied), 'JM_WATERMARK_LICENSE_REQUIRED', 403)
  const eraseDenied = parseComposeBody({
    expectedVersion: 2,
    licenseAuthorized: true,
    watermarkErase: true,
  })
  assert.equal(!eraseDenied.ok && eraseDenied.code, 'JM_WATERMARK_ERASE_FORBIDDEN')
  throwsJm(() => parseJm(eraseDenied), 'JM_WATERMARK_ERASE_FORBIDDEN', 403)
  const bothDenied = parseComposeBody({
    expectedVersion: 2,
    licenseAuthorized: false,
    watermarkErase: true,
  })
  assert.equal(!bothDenied.ok && bothDenied.code, 'JM_WATERMARK_ERASE_FORBIDDEN')
  const invalidBodies: unknown[] = [
    undefined,
    null,
    [],
    {},
    { expectedVersion: 2 },
    { expectedVersion: 0, licenseAuthorized: true },
    { expectedVersion: 1.5, licenseAuthorized: true },
    { expectedVersion: 2, licenseAuthorized: 'yes' },
    { expectedVersion: 2, licenseAuthorized: true, watermarkErase: 'no' },
  ]
  for (const invalid of invalidBodies) {
    const parsed = parseComposeBody(invalid)
    assert.equal(!parsed.ok && parsed.code, 'INVALID_JM_INPUT', JSON.stringify(invalid))
  }
  const tampered = parseComposeBody({ expectedVersion: 2, licenseAuthorized: true, ownerNamespace: 'x' })
  assert.equal(!tampered.ok && tampered.tampered, true)
}

export function assertReadGrantRules(): void {
  assert.deepEqual(parseFinalReadGrantBody(undefined), { ok: true, value: { purpose: 'preview' } })
  assert.deepEqual(parseFinalReadGrantBody({ purpose: 'transfer' }), {
    ok: true,
    value: { purpose: 'transfer' },
  })
  for (const invalid of [{ purpose: 'edit' }, { purpose: 'preview', versionId: 'x' }, []]) {
    const parsed = parseFinalReadGrantBody(invalid)
    assert.equal(!parsed.ok && parsed.code, 'INVALID_JM_INPUT', JSON.stringify(invalid))
  }
  const grantTampered = parseFinalReadGrantBody({ purpose: 'preview', workspaceId: 'ws-forged' })
  assert.equal(!grantTampered.ok && grantTampered.tampered, true)
}

export function assertInputValidation(): void {
  assert.deepEqual(compositionTimingOf([clip(), clip()]), {
    durationSeconds: 8,
    expectedFrameCount: 192,
  })
  assert.deepEqual(compositionTimingOf([clip(), clip({ durationSeconds: 6, frameCount: 144 })]), {
    durationSeconds: 10,
    expectedFrameCount: 240,
  })
  assert.deepEqual(validateCompositionInputs([clip(), clip()]), { ok: true })
  const noVideo = validateCompositionInputs([clip(), clip({ hasVideo: false, videoCodec: null })])
  assert.equal(noVideo.ok, false)
  assert.ok(!noVideo.ok && noVideo.reason.includes('第2段') && noVideo.reason.includes('视频'))
  const noAudio = validateCompositionInputs([clip({ hasAudio: false, audioCodec: null })])
  assert.equal(noAudio.ok, false)
  assert.ok(!noAudio.ok && noAudio.reason.includes('第1段') && noAudio.reason.includes('音轨'))
  assert.equal(validateCompositionInputs([clip({ audioStartSeconds: null })]).ok, false)
  const emptyDuration = validateCompositionInputs([clip({ durationSeconds: 0 })])
  assert.equal(emptyDuration.ok, false)
  assert.ok(!emptyDuration.ok && emptyDuration.reason.includes('时长'))
  const invalidWidth = validateCompositionInputs([clip({ width: 0 })])
  assert.equal(invalidWidth.ok, false)
  assert.ok(!invalidWidth.ok && invalidWidth.reason.includes('宽度'))
}

export function assertOutputValidation(): void {
  assert.deepEqual(validateCompositionOutput(output(), [clip(), clip()]), { ok: true })
  assert.deepEqual(
    validateCompositionOutput(output({ width: 480, height: 854 }), [
      clip({ width: 480, height: 854 }),
      clip(),
    ]),
    { ok: true },
  )
  const lowWithHighOutput = validateCompositionOutput(output(), [clip({ width: 479, height: 854 }), clip()])
  assert.equal(lowWithHighOutput.ok, false)
  assert.ok(!lowWithHighOutput.ok && lowWithHighOutput.reason.includes('分辨率'))
  const highWithLowOutput = validateCompositionOutput(output({ width: 480, height: 854 }), [
    clip({ width: 720, height: 1280 }),
    clip(),
  ])
  assert.equal(highWithLowOutput.ok, false)
  assert.ok(!highWithLowOutput.ok && highWithLowOutput.reason.includes('分辨率'))
  const mismatches: Array<[Partial<CompositionClipProbe>, string]> = [
    [{ durationSeconds: 10 }, '时长'],
    [{ containerDurationSeconds: 10 }, '容器'],
    [{ audioDurationSeconds: 10 }, '音轨'],
    [{ audioDurationSeconds: 6 }, '音轨'],
    [{ audioDurationSeconds: null }, '音轨'],
    [{ audioStartSeconds: 1 }, '音轨'],
    [{ videoStartSeconds: 1 }, '视频'],
    [{ frameCount: 96 }, '帧数'],
    [{ width: 1280 }, '分辨率'],
    [{ height: 720 }, '分辨率'],
    [{ fps: 30 }, '帧率'],
    [{ videoCodec: 'vp9' }, '视频编码'],
    [{ pixelFormat: 'yuv444p' }, '像素格式'],
    [{ audioCodec: 'mp3' }, '音频编码'],
    [{ audioSampleRate: 48000 }, '采样率'],
    [{ audioChannels: 2 }, '声道'],
    [{ hasVideo: false, videoCodec: null }, '视频'],
    [{ hasAudio: false, audioCodec: null }, '音轨'],
  ]
  for (const [patch, keyword] of mismatches) {
    const result = validateCompositionOutput(output(patch), [clip(), clip()])
    assert.equal(result.ok, false, JSON.stringify(patch))
    assert.ok(
      !result.ok && result.reason.includes(keyword),
      `${JSON.stringify(patch)} → ${!result.ok ? result.reason : ''}`,
    )
  }
}

export function assertReplacedHistory(): void {
  const seg0 = source(0, 'jmv_a', 1)
  const seg1Old = source(1, 'jmv_b', 1)
  const seg1New = source(1, 'jmv_c', 2)
  const r1 = record('jmc_1', 1, [seg0, seg1Old])
  const r2 = record('jmc_2', 2, [seg0, seg1New])
  const afterOld = classifyCompositions(
    [r1, r2],
    [
      { index: 0, versionId: 'jmv_a', versionNumber: 1 },
      { index: 1, versionId: 'jmv_b', versionNumber: 1 },
    ],
  )
  assert.equal(afterOld.currentCompositionId, r1.id)
  assert.deepEqual(
    afterOld.items.map((item) => [item.compositionId, item.isCurrent, item.historicalReason]),
    [
      ['jmc_2', false, 'segment_changed'],
      ['jmc_1', true, null],
    ],
  )
  assert.deepEqual(afterOld.items[0]?.staleSegments, [
    {
      index: 1,
      composedVersionId: 'jmv_c',
      composedVersionNumber: 2,
      activeVersionId: 'jmv_b',
      activeVersionNumber: 1,
    },
  ])
  const afterNew = classifyCompositions(
    [r1, r2],
    [
      { index: 0, versionId: 'jmv_a', versionNumber: 1 },
      { index: 1, versionId: 'jmv_c', versionNumber: 2 },
    ],
  )
  assert.equal(afterNew.currentCompositionId, r2.id)
  assert.deepEqual(
    afterNew.items.map((item) => [item.compositionId, item.isCurrent, item.historicalReason]),
    [
      ['jmc_2', true, null],
      ['jmc_1', false, 'segment_changed'],
    ],
  )
  assert.equal(afterNew.items[1]?.staleSegments[0]?.composedVersionId, 'jmv_b')
  assert.equal(afterNew.items[1]?.staleSegments[0]?.activeVersionId, 'jmv_c')
}

export function assertSupersededHistory(): void {
  const seg0 = source(0, 'jmv_a', 1)
  const seg1Old = source(1, 'jmv_b', 1)
  const seg1New = source(1, 'jmv_c', 2)
  const r1 = record('jmc_1', 1, [seg0, seg1Old])
  const r2 = record('jmc_2', 2, [seg0, seg1New])
  const r3 = record('jmc_3', 3, [seg0, seg1Old])
  const superseded = classifyCompositions(
    [r3, r1, r2],
    [
      { index: 0, versionId: 'jmv_a', versionNumber: 1 },
      { index: 1, versionId: 'jmv_b', versionNumber: 1 },
    ],
  )
  assert.equal(superseded.currentCompositionId, r3.id)
  assert.deepEqual(
    superseded.items.map((item) => [item.compositionId, item.isCurrent, item.historicalReason]),
    [
      ['jmc_3', true, null],
      ['jmc_2', false, 'segment_changed'],
      ['jmc_1', false, 'superseded'],
    ],
  )
  const missingActive = classifyCompositions(
    [r1, r2],
    [
      { index: 0, versionId: 'jmv_x', versionNumber: 3 },
      { index: 1, versionId: null, versionNumber: null },
    ],
  )
  assert.equal(missingActive.currentCompositionId, null)
  assert.deepEqual(missingActive.items[0]?.staleSegments, [
    {
      index: 0,
      composedVersionId: 'jmv_a',
      composedVersionNumber: 1,
      activeVersionId: 'jmv_x',
      activeVersionNumber: 3,
    },
    {
      index: 1,
      composedVersionId: 'jmv_c',
      composedVersionNumber: 2,
      activeVersionId: null,
      activeVersionNumber: null,
    },
  ])
}

type CompositionView = ReturnType<typeof compositionView>

function assertCurrentOutput(current: CompositionView): void {
  assert.equal(current.output.fileName, '即梦成片-jmt_task-v2.mp4')
  assert.equal(current.output.contentType, 'video/mp4')
  assert.equal(current.output.sha256, 'b'.repeat(64))
  assert.equal(current.output.versionId, 'av_out_2')
  assert.equal(current.output.durationSeconds, 8)
  assert.equal(current.output.width, 720)
  assert.equal(current.output.height, 1280)
  assert.equal(current.output.fps, 24)
  assert.equal(current.output.frameCount, 192)
  assert.equal(current.output.videoCodec, 'h264')
  assert.equal(current.output.pixelFormat, 'yuv420p')
  assert.equal(current.output.audioCodec, 'aac')
  assert.equal(current.output.audioChannels, 1)
  assert.equal(current.output.audioSampleRate, 44100)
}

function assertCurrentMetadata(current: CompositionView): void {
  assert.deepEqual(current.asset, {
    assetId: 'ast_jmc_2',
    linkId: 'alv_jmc_2',
    name: '即梦成片 v2',
    category: 'video',
    purpose: 'output',
  })
  assert.deepEqual(current.archive, {
    archiveId: 'arc_jmc_2',
    itemId: 'dit_jmc_2',
    archiveKey: 'jm-final-jmc_2',
    archiveDate: '2026-12-25',
    status: 'complete',
    manifestSha256: 'c'.repeat(64),
  })
  assert.deepEqual(current.license, {
    provider: 'jimeng',
    officialWatermarkFree: true,
    watermarkErase: false,
    confirmedAt: '2026-12-25T01:02:03.000Z',
  })
  assert.equal(current.createdAt, '2026-12-25T01:02:03.000Z')
}

export function assertCurrentCompositionView(): void {
  const seg0 = source(0, 'jmv_a', 1)
  const seg1Old = source(1, 'jmv_b', 1)
  const seg1New = source(1, 'jmv_c', 2)
  const r1 = record('jmc_1', 1, [seg0, seg1Old])
  const r2 = record('jmc_2', 2, [seg0, seg1New])
  const classified = classifyCompositions(
    [r1, r2],
    [
      { index: 0, versionId: 'jmv_a', versionNumber: 1 },
      { index: 1, versionId: 'jmv_c', versionNumber: 2 },
    ],
  )
  const current = compositionView(r2, classified.items[0]!)
  assert.equal(current.compositionId, 'jmc_2')
  assert.equal(current.status, 'current')
  assert.equal(current.statusLabel, '当前成片')
  assert.equal(current.isCurrent, true)
  assert.equal(current.historicalReason, null)
  assert.equal(current.historicalReasonLabel, null)
  assert.deepEqual(current.staleSegments, [])
  assert.deepEqual(
    current.sourceSegments.map((entry) => [entry.index, entry.versionId, entry.versionNumber]),
    [
      [0, 'jmv_a', 1],
      [1, 'jmv_c', 2],
    ],
  )
  assertCurrentOutput(current)
  assertCurrentMetadata(current)
}

export function assertHistoricalView(): void {
  const seg0 = source(0, 'jmv_a', 1)
  const seg1Old = source(1, 'jmv_b', 1)
  const seg1New = source(1, 'jmv_c', 2)
  const r1 = record('jmc_1', 1, [seg0, seg1Old])
  const r2 = record('jmc_2', 2, [seg0, seg1New])
  const classified = classifyCompositions(
    [r1, r2],
    [
      { index: 0, versionId: 'jmv_a', versionNumber: 1 },
      { index: 1, versionId: 'jmv_c', versionNumber: 2 },
    ],
  )
  const current = compositionView(r2, classified.items[0]!)
  const historical = compositionView(r1, classified.items[1]!)
  assert.equal(historical.status, 'historical')
  assert.equal(historical.statusLabel, '历史版本')
  assert.equal(historical.isCurrent, false)
  assert.equal(historical.historicalReason, 'segment_changed')
  assert.equal(historical.historicalReasonLabel, '片段已更换')
  assert.equal(historical.staleSegments.length, 1)
  const serialized = JSON.stringify([current, historical])
  for (const hidden of [
    'ownerNamespace',
    'workspaceId',
    'projectId',
    'createdByUserId',
    'holderId',
    'platformVersionId',
  ]) {
    assert.ok(!serialized.includes(hidden), `成片视图不得包含 ${hidden}`)
  }
  assert.ok(!serialized.includes('ws_scope'))
  assert.ok(!serialized.includes('ns_scope'))
  assert.ok(!serialized.includes('user_scope'))
}

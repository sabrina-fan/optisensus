import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parsePauseTrimAnalysis,
  pauseCutReasonLabel,
  pauseCutStatusLabel,
  pauseIntervalLabel,
  pauseOptionsLabel,
  pauseTrimDraftFromSnapshot,
  pauseTrimRequestOf,
  pauseTrimSummaryLabel,
  savePayloadOf,
  subtitlePositionText,
} from '../lib/editor-model.ts'
import type {
  EditorDraft,
  EditorPauseTrimAnalysisView,
  EditorPauseTrimEvidence,
  EditorPauseTrimSummary,
  EditorRevisionDetail,
  EditorSnapshot,
} from '../lib/editor-types.ts'

const asset = {
  assetId: 'ast_1',
  versionId: 'av_1',
  name: '源视频',
  kind: 'video' as const,
  contentType: 'video/mp4',
  fileName: 'source.mp4',
  sha256: 'a'.repeat(64),
  byteSize: 100,
}

const evidence: EditorPauseTrimEvidence = {
  schemaVersion: '1',
  timeBase: 'milliseconds',
  audio: { original: { durationMs: 6000 }, normalized: { durationMs: 6000 } },
  silence: {
    noiseDb: -45,
    minDurationMs: 620,
    intervals: [{ beginMs: 1500, endMs: 4000 }],
    totalMs: 2500,
  },
  voice: {
    source: 'cloud',
    intervals: [
      { beginMs: 0, endMs: 1560 },
      { beginMs: 3940, endMs: 5500 },
    ],
    totalMs: 3120,
  },
  localVoice: {
    intervals: [
      { beginMs: 0, endMs: 1560 },
      { beginMs: 3940, endMs: 5500 },
    ],
    totalMs: 3120,
  },
  voiceComparison: { overlapMs: 3120, cloudVoiceMs: 3120, localVoiceMs: 3120, consistent: true },
  review: { required: false, reasons: [] },
}

const analysis: EditorPauseTrimAnalysisView = {
  analysisId: 'pta_test_1',
  sourceAssetId: 'ast_1',
  sourceVersionId: 'av_1',
  sourceDurationMs: 6000,
  speechAnalysisId: 'spa_test_1',
  options: { noiseDb: -45, minDurationMs: 620 },
  evidence,
  cutPoints: [
    {
      id: 'ptc_1_1700_3800',
      silenceStartMs: 1500,
      silenceEndMs: 4000,
      cutStartMs: 1700,
      cutEndMs: 3800,
      fromFrame: 51,
      toFrame: 114,
      status: 'pending',
      reasons: [],
    },
    {
      id: 'ptc_2_200_1800',
      silenceStartMs: 0,
      silenceEndMs: 2000,
      cutStartMs: 200,
      cutEndMs: 1800,
      fromFrame: 6,
      toFrame: 54,
      status: 'uncertain',
      reasons: ['analysis_review_required', 'no_voice_evidence'],
    },
  ],
  createdAt: '2026-12-24T00:00:00.000Z',
}

const snapshot: EditorSnapshot = {
  formatVersion: 1,
  source: { nodeId: 'video-main', asset, width: 1080, height: 1920, fps: 30, frameCount: 180 },
  audio: {
    trackId: 'audio-original',
    source: 'original',
    assetId: 'ast_1',
    versionId: 'av_1',
    fileName: 'source.mp4',
    preserved: true,
  },
  replacements: [],
  subtitles: [{ id: 'sub_intro', fromFrame: 130, toFrame: 160, text: '修订字幕' }],
  pauseTrim: { enabled: false, appliedCutIds: [], cuts: [] },
}

const summary: EditorPauseTrimSummary = {
  enabled: true,
  analysisId: 'pta_test_1',
  appliedCutCount: 1,
  removedFrames: 63,
  sourceFrameCount: 180,
  outputFrameCount: 117,
  sourceDurationSeconds: 6,
  outputDurationSeconds: 3.9,
  cuts: [
    {
      id: 'ptc_1_1700_3800',
      silenceStartMs: 1500,
      silenceEndMs: 4000,
      cutStartMs: 1700,
      cutEndMs: 3800,
      fromFrame: 51,
      toFrame: 114,
      outputFromFrame: 51,
      outputToFrame: 51,
      removedFrames: 63,
    },
  ],
}

const draft: EditorDraft = {
  replacements: [],
  subtitles: [{ key: 'sub_intro', id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场' }],
}

test('停顿分析响应解析校验状态、证据与剪辑点', () => {
  assert.deepEqual(parsePauseTrimAnalysis({ status: 'ok', analysis }), analysis)
  assert.throws(() => parsePauseTrimAnalysis({ status: 'ok' }), /停顿分析响应异常/u)
  assert.throws(
    () => parsePauseTrimAnalysis({ status: 'ok', analysis: { ...analysis, analysisId: '' } }),
    /停顿分析响应异常/u,
  )
  assert.throws(
    () => parsePauseTrimAnalysis({ status: 'ok', analysis: { ...analysis, options: { noiseDb: 'x' } } }),
    /停顿分析响应异常/u,
  )
  assert.throws(
    () =>
      parsePauseTrimAnalysis({
        status: 'ok',
        analysis: { ...analysis, cutPoints: [{ id: 'ptc_bad' }] },
      }),
    /停顿分析响应异常/u,
  )
  assert.throws(
    () =>
      parsePauseTrimAnalysis({
        status: 'ok',
        analysis: { ...analysis, cutPoints: [{ ...analysis.cutPoints[0], status: 'ok' }] },
      }),
    /停顿分析响应异常/u,
  )
})

test('停顿选项、状态、原因与区间标签可读', () => {
  assert.equal(pauseOptionsLabel(analysis.options), '静音阈值 -45dB · 最短静音 620ms · 两端各留白 200ms')
  assert.equal(pauseCutStatusLabel('pending'), '待确认')
  assert.equal(pauseCutStatusLabel('uncertain'), '不确定（不会应用）')
  assert.equal(pauseCutReasonLabel('analysis_review_required'), '分析结果需人工复核')
  assert.equal(pauseCutReasonLabel('no_voice_evidence'), '缺少人声证据')
  assert.equal(pauseCutReasonLabel('voice_overlap'), '剪辑点与人声重叠')
  assert.equal(pauseCutReasonLabel('local_voice_overlap'), '剪辑点与本地人声重叠')
  assert.equal(pauseCutReasonLabel('voice_evidence_mismatch'), '云端与本地人声证据不一致')
  assert.equal(pauseCutReasonLabel('duration_mismatch'), '源时长与音频时长不一致')
  assert.equal(pauseCutReasonLabel('edge_pause'), '停顿贴近片头或片尾')
  assert.equal(pauseCutReasonLabel('too_close_to_previous'), '与前一切点间隔过近')
  assert.equal(pauseCutReasonLabel('custom_reason'), 'custom_reason')
  assert.equal(pauseIntervalLabel({ beginMs: 0, endMs: 1560 }), '0s–1.56s')
  assert.equal(pauseIntervalLabel({ beginMs: 1500, endMs: 4000 }), '1.5s–4s')
})

test('停顿剪辑摘要文案区分关闭、待确认与已缩短', () => {
  assert.equal(
    pauseTrimSummaryLabel({ ...summary, enabled: false, appliedCutCount: 0, removedFrames: 0, cuts: [] }),
    '停顿剪辑关闭 · 保留全片与全部原音轨',
  )
  assert.equal(
    pauseTrimSummaryLabel({ ...summary, appliedCutCount: 0, removedFrames: 0, cuts: [] }),
    '停顿剪辑开启 · 待确认剪辑点 · 保留全片 180 帧',
  )
  assert.equal(
    pauseTrimSummaryLabel(summary),
    '停顿剪辑开启 · 已确认 1 处 · 缩短 63 帧 · 输出 117 帧（3.9s）',
  )
})

test('字幕输出位置优先展示映射帧，未缩短时展示源帧', () => {
  assert.equal(
    subtitlePositionText({
      fromFrame: 130,
      toFrame: 160,
      startSeconds: 4.333333,
      endSeconds: 5.333333,
      outputFromFrame: 67,
      outputToFrame: 97,
      outputStartSeconds: 2.233333,
      outputEndSeconds: 3.233333,
      text: '修订字幕',
    }),
    '输出 67–97 帧（2.233s–3.233s） · 源 130–160 帧',
  )
  assert.equal(
    subtitlePositionText({
      fromFrame: 130,
      toFrame: 160,
      startSeconds: 4.333333,
      endSeconds: 5.333333,
      text: '修订字幕',
    }),
    '130–160 帧（4.333s–5.333s）',
  )
})

const enabledSnapshot: EditorSnapshot = {
  ...snapshot,
  pauseTrim: {
    enabled: true,
    analysisId: 'pta_test_1',
    appliedCutIds: ['ptc_1_1700_3800'],
    cuts: [
      {
        id: 'ptc_1_1700_3800',
        silenceStartMs: 1500,
        silenceEndMs: 4000,
        cutStartMs: 1700,
        cutEndMs: 3800,
        fromFrame: 51,
        toFrame: 114,
      },
    ],
  },
}

test('草稿恢复与请求：默认关闭不附加 pauseTrim，开启携带分析编号与确认剪辑点', () => {
  assert.deepEqual(pauseTrimDraftFromSnapshot(snapshot), {
    enabled: false,
    confirmedCutPointIds: [],
    touched: false,
  })
  assert.deepEqual(pauseTrimDraftFromSnapshot(null), {
    enabled: false,
    confirmedCutPointIds: [],
    touched: false,
  })
  assert.deepEqual(pauseTrimDraftFromSnapshot(enabledSnapshot), {
    enabled: true,
    analysisId: 'pta_test_1',
    confirmedCutPointIds: ['ptc_1_1700_3800'],
    touched: true,
  })
  assert.equal(pauseTrimRequestOf({ enabled: false, confirmedCutPointIds: [], touched: false }), undefined)
  assert.deepEqual(pauseTrimRequestOf({ enabled: false, confirmedCutPointIds: [], touched: true }), {
    enabled: false,
  })
  assert.deepEqual(
    pauseTrimRequestOf({
      enabled: true,
      analysisId: 'pta_test_1',
      confirmedCutPointIds: ['ptc_1_1700_3800'],
      touched: true,
    }),
    { enabled: true, analysisId: 'pta_test_1', confirmedCutPointIds: ['ptc_1_1700_3800'] },
  )
  assert.deepEqual(
    pauseTrimRequestOf({ enabled: true, analysisId: 'pta_test_1', confirmedCutPointIds: [], touched: true }),
    { enabled: true, analysisId: 'pta_test_1', confirmedCutPointIds: [] },
  )
})

test('保存载荷：默认关闭保持原载荷，开启携带 pauseTrim', () => {
  assert.deepEqual(savePayloadOf(1, draft), {
    expectedRevision: 1,
    replacements: [],
    subtitles: [{ id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场' }],
  })
  assert.deepEqual(
    savePayloadOf(3, draft, {
      enabled: true,
      analysisId: 'pta_test_1',
      confirmedCutPointIds: ['ptc_1_1700_3800'],
    }),
    {
      expectedRevision: 3,
      replacements: [],
      subtitles: [{ id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场' }],
      pauseTrim: { enabled: true, analysisId: 'pta_test_1', confirmedCutPointIds: ['ptc_1_1700_3800'] },
    },
  )
  const detail = {
    revision: 3,
    summary: { ...summary, pauseTrim: summary },
    snapshot: enabledSnapshot,
    preview: { pauseTrim: summary },
  } as unknown as EditorRevisionDetail
  assert.equal(detail.preview.pauseTrim?.outputFrameCount, 117)
})

test('CY-001 仅 FFmpeg 静音专用版本允许缺少人声，回读不伪造对照', () => {
  const local = {
    engine: 'ffmpeg',
    schemaVersion: 'ffmpeg.silence.v1',
    timeBase: 'milliseconds',
    audio: { original: { durationMs: 6000 } },
    silence: evidence.silence,
    review: { required: false, reasons: [] },
  }
  const parse = (value: unknown) =>
    parsePauseTrimAnalysis({
      status: 'ok',
      analysis: { ...analysis, speechAnalysisId: 'ffmpeg:' + analysis.analysisId, evidence: value },
    })
  assert.deepEqual(parse(local).evidence, local)
  for (const bad of [
    { ...local, engine: 'cloud' },
    { ...local, schemaVersion: '1' },
    { ...local, silence: {} },
    { ...local, voiceComparison: { consistent: true } },
    { ...evidence, voice: undefined },
    { ...evidence, localVoice: undefined },
    { ...evidence, voiceComparison: undefined },
  ])
    assert.throws(() => parse(bad), /停顿分析响应异常/u)
})

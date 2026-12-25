import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutPointsFromEvidence } from '../src/editor/pause-cuts.ts'
import { pauseTrimStateOf } from '../src/editor/pause-state.ts'
import { offPauseTrim, outputTimelineOf } from '../src/editor/pause-timeline.ts'
import { buildRevisionSnapshot, editorPreview, revisionSummary } from '../src/editor/timeline.ts'
import {
  analysisRecord,
  expectEditorError,
  gridAssets,
  initialSnapshot,
  reviewEvidence,
  sourceFrames,
  speechEvidence,
} from './support/editor-pause-domain-fixtures.mts'

test('默认关闭保留全片，静音证据按 200ms 留白与首尾保护生成待确认剪辑点', () => {
  const snapshot = initialSnapshot()
  assert.deepEqual(snapshot.pauseTrim, offPauseTrim())
  assert.equal(pauseTrimStateOf({ snapshot, request: undefined }), undefined)
  const cutPoints = cutPointsFromEvidence(speechEvidence(), sourceFrames())
  assert.deepEqual(cutPoints, [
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
  ])
  const summary = revisionSummary(snapshot, {
    revision: 0,
    createdAt: '2026-12-24T00:00:00.000Z',
    createdByUserId: 'user-1',
  })
  assert.equal(summary.description, '初版时间线 · 保留原音轨')
  assert.equal(summary.frameCount, 180)
  assert.equal(summary.durationSeconds, 6)
  assert.deepEqual(summary.pauseTrim, {
    enabled: false,
    appliedCutCount: 0,
    removedFrames: 0,
    sourceFrameCount: 180,
    outputFrameCount: 180,
    sourceDurationSeconds: 6,
    outputDurationSeconds: 6,
    cuts: [],
  })
  const preview = editorPreview(snapshot, 0)
  assert.equal(preview.frameCount, 180)
  assert.equal(preview.durationSeconds, 6)
  assert.deepEqual(outputTimelineOf(snapshot).keepSegments, [{ fromFrame: 0, toFrame: 180 }])
})

test('复核要求与无人声证据的静音标记不确定', () => {
  const reviewCuts = cutPointsFromEvidence(reviewEvidence(), sourceFrames())
  assert.equal(reviewCuts.length, 1)
  assert.equal(reviewCuts[0]?.id, 'ptc_1_1700_3800')
  assert.equal(reviewCuts[0]?.status, 'uncertain')
  assert.ok(reviewCuts[0]?.reasons.includes('analysis_review_required'))
  assert.ok(reviewCuts[0]?.reasons.includes('no_voice_evidence'))
})

test('时长不符、人声重叠与证据不一致的静音标记不确定', () => {
  const mismatched = speechEvidence({
    audio: {
      original: { formatName: 'wav', sampleRate: 44100, channels: 2, durationMs: 2000 },
      normalized: { sampleRate: 16000, channels: 1, durationMs: 2000 },
    },
  })
  const mismatchCuts = cutPointsFromEvidence(mismatched, sourceFrames())
  assert.equal(mismatchCuts[0]?.status, 'uncertain')
  assert.ok(mismatchCuts[0]?.reasons.includes('duration_mismatch'))

  const overlap = speechEvidence({
    voice: {
      source: 'model',
      intervals: [
        { beginMs: 0, endMs: 1560 },
        { beginMs: 2000, endMs: 2500 },
        { beginMs: 3940, endMs: 5500 },
      ],
      totalMs: 3620,
    },
    localVoice: {
      intervals: [
        { beginMs: 0, endMs: 1560 },
        { beginMs: 3000, endMs: 3200 },
        { beginMs: 3940, endMs: 5500 },
      ],
      totalMs: 3320,
    },
  })
  const overlapCuts = cutPointsFromEvidence(overlap, sourceFrames())
  assert.equal(overlapCuts[0]?.status, 'uncertain')
  assert.ok(overlapCuts[0]?.reasons.includes('voice_overlap'))
  assert.ok(overlapCuts[0]?.reasons.includes('local_voice_overlap'))

  const inconsistent = speechEvidence({
    voiceComparison: { overlapMs: 1000, cloudVoiceMs: 3120, localVoiceMs: 3000, consistent: false },
  })
  const inconsistentCuts = cutPointsFromEvidence(inconsistent, sourceFrames())
  assert.equal(inconsistentCuts[0]?.status, 'uncertain')
  assert.ok(inconsistentCuts[0]?.reasons.includes('voice_evidence_mismatch'))
})

test('首尾停顿标记不确定，过短静音不生成剪辑点', () => {
  const edges = speechEvidence({
    silence: {
      noiseDb: -45,
      minDurationMs: 620,
      intervals: [
        { beginMs: 0, endMs: 1200 },
        { beginMs: 5000, endMs: 6000 },
      ],
      totalMs: 2200,
    },
  })
  const edgeCuts = cutPointsFromEvidence(edges, sourceFrames())
  assert.equal(edgeCuts.length, 2)
  assert.ok(edgeCuts.every((cut) => cut.status === 'uncertain' && cut.reasons.includes('edge_pause')))

  const short = speechEvidence({
    silence: {
      noiseDb: -45,
      minDurationMs: 620,
      intervals: [{ beginMs: 1500, endMs: 1700 }],
      totalMs: 200,
    },
  })
  assert.deepEqual(cutPointsFromEvidence(short, sourceFrames()), [])
})

function validationBase() {
  return buildRevisionSnapshot(
    initialSnapshot(),
    {
      replacements: [],
      subtitles: [
        { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场口播' },
        { id: 'sub_outro', fromFrame: 130, toFrame: 160, text: '后段口播' },
      ],
    },
    gridAssets(),
  )
}

test('剪辑点确认拒绝未知点、重复点、缺失分析与源不一致', () => {
  const base = validationBase()
  const analysis = analysisRecord(speechEvidence())
  expectEditorError('EDITOR_PAUSE_TRIM_INVALID', () =>
    pauseTrimStateOf({ snapshot: base, request: { enabled: false, confirmedCutPointIds: [] } }),
  )
  expectEditorError('EDITOR_PAUSE_TRIM_NOT_FOUND', () =>
    pauseTrimStateOf({
      snapshot: base,
      analysis: null,
      request: { enabled: true, analysisId: analysis.id, confirmedCutPointIds: [] },
    }),
  )
  expectEditorError('EDITOR_PAUSE_TRIM_INVALID', () =>
    pauseTrimStateOf({
      snapshot: base,
      analysis,
      request: { enabled: true, analysisId: analysis.id, confirmedCutPointIds: ['ptc_missing'] },
    }),
  )
  expectEditorError('EDITOR_PAUSE_TRIM_INVALID', () =>
    pauseTrimStateOf({
      snapshot: base,
      analysis,
      request: {
        enabled: true,
        analysisId: analysis.id,
        confirmedCutPointIds: ['ptc_1_1700_3800', 'ptc_1_1700_3800'],
      },
    }),
  )
  expectEditorError('EDITOR_PAUSE_TRIM_INVALID', () =>
    pauseTrimStateOf({
      snapshot: base,
      analysis: { ...analysis, sourceVersionId: 'av_other' },
      request: {
        enabled: true,
        analysisId: analysis.id,
        confirmedCutPointIds: ['ptc_1_1700_3800'],
      },
    }),
  )
})

test('剪辑点确认拒绝不确定静音点', () => {
  const base = validationBase()
  const uncertainAnalysis = analysisRecord(reviewEvidence(), { id: 'pta_domain_review' })
  expectEditorError('EDITOR_PAUSE_TRIM_UNCERTAIN', () =>
    pauseTrimStateOf({
      snapshot: base,
      analysis: uncertainAnalysis,
      request: {
        enabled: true,
        analysisId: uncertainAnalysis.id,
        confirmedCutPointIds: [uncertainAnalysis.cutPoints[0]!.id],
      },
    }),
  )
})

test('剪辑点与字幕或替换素材重叠时拒绝', () => {
  const previous = initialSnapshot()
  const analysis = analysisRecord(speechEvidence())
  const subtitleOverlap = buildRevisionSnapshot(
    previous,
    {
      replacements: [],
      subtitles: [{ id: 'sub_cross', fromFrame: 40, toFrame: 70, text: '被剪辑点吞掉的字幕' }],
    },
    gridAssets(),
  )
  const overlapError = expectEditorError('EDITOR_PAUSE_TRIM_OVERLAP', () =>
    pauseTrimStateOf({
      snapshot: subtitleOverlap,
      analysis,
      request: {
        enabled: true,
        analysisId: analysis.id,
        confirmedCutPointIds: ['ptc_1_1700_3800'],
      },
    }),
  )
  assert.match(overlapError.message, /字幕|替换/u)
  const replacementOverlap = buildRevisionSnapshot(
    previous,
    {
      replacements: [{ fromFrame: 40, toFrame: 70, assetId: 'ast_grid', versionId: 'av_grid_1' }],
      subtitles: [],
    },
    gridAssets(),
  )
  expectEditorError('EDITOR_PAUSE_TRIM_OVERLAP', () =>
    pauseTrimStateOf({
      snapshot: replacementOverlap,
      analysis,
      request: {
        enabled: true,
        analysisId: analysis.id,
        confirmedCutPointIds: ['ptc_1_1700_3800'],
      },
    }),
  )
})

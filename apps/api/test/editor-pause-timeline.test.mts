import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pauseTrimStateOf } from '../src/editor/pause-state.ts'
import { offPauseTrim, outputTimelineOf, pauseTrimSummaryOf } from '../src/editor/pause-timeline.ts'
import { buildRevisionSnapshot, editorPreview, revisionSummary } from '../src/editor/timeline.ts'
import { buildRenderArgs } from '../src/editor-delivery/render-plan.ts'
import { buildSubtitleSrt } from '../src/editor-delivery/srt.ts'
import {
  analysisRecord,
  gridAssets,
  initialSnapshot,
  speechEvidence,
} from './support/editor-pause-domain-fixtures.mts'

function baseRevision() {
  return buildRevisionSnapshot(
    initialSnapshot(),
    {
      replacements: [{ fromFrame: 0, toFrame: 30, assetId: 'ast_grid', versionId: 'av_grid_1' }],
      subtitles: [
        { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '替换后的开场口播' },
        { id: 'sub_outro', fromFrame: 130, toFrame: 160, text: '后段口播' },
      ],
    },
    gridAssets(),
  )
}

function trimmedRevision() {
  const base = baseRevision()
  const analysis = analysisRecord(speechEvidence())
  const applied = pauseTrimStateOf({
    snapshot: base,
    analysis,
    request: {
      enabled: true,
      analysisId: analysis.id,
      confirmedCutPointIds: ['ptc_1_1700_3800'],
    },
  })
  return { base, analysis, applied, trimmed: { ...base, pauseTrim: applied ?? offPauseTrim() } }
}

test('开启但未确认剪辑点时保留全片并标记待确认', () => {
  const base = baseRevision()
  assert.deepEqual(base.pauseTrim, offPauseTrim())
  const analysis = analysisRecord(speechEvidence())
  const waiting = pauseTrimStateOf({
    snapshot: base,
    analysis,
    request: { enabled: true, analysisId: analysis.id, confirmedCutPointIds: [] },
  })
  assert.ok(waiting)
  assert.deepEqual(waiting, {
    enabled: true,
    analysisId: analysis.id,
    appliedCutIds: [],
    cuts: [],
  })
  const waitingSummary = revisionSummary(
    { ...base, pauseTrim: waiting },
    {
      revision: 1,
      createdAt: '2026-12-24T00:01:00.000Z',
      createdByUserId: 'user-1',
    },
  )
  assert.equal(waitingSummary.description, '替换首秒 · 停顿剪辑待确认 · 保留原音轨')
  assert.equal(waitingSummary.frameCount, 180)
})

test('确认静音剪辑点后输出时间线裁掉静音并映射帧', () => {
  const { analysis, applied, trimmed } = trimmedRevision()
  assert.ok(applied)
  assert.deepEqual(applied, {
    enabled: true,
    analysisId: analysis.id,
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
  })
  const timeline = outputTimelineOf(trimmed)
  assert.deepEqual(timeline.keepSegments, [
    { fromFrame: 0, toFrame: 51 },
    { fromFrame: 114, toFrame: 180 },
  ])
  assert.equal(timeline.removedFrames, 63)
  assert.equal(timeline.outputFrameCount, 117)
  assert.equal(timeline.outputDurationSeconds, 3.9)
  assert.equal(timeline.mapFrame(0), 0)
  assert.equal(timeline.mapFrame(51), 51)
  assert.equal(timeline.mapFrame(114), 51)
  assert.equal(timeline.mapFrame(130), 67)
  assert.equal(timeline.mapFrame(180), 117)
})

test('修订摘要展示缩短后的帧数、剪辑点与字幕映射位置', () => {
  const { trimmed } = trimmedRevision()
  const summary = revisionSummary(trimmed, {
    revision: 2,
    createdAt: '2026-12-24T00:02:00.000Z',
    createdByUserId: 'user-1',
  })
  assert.equal(summary.description, '替换首秒 · 缩短停顿 1 处 · 保留原音轨')
  assert.equal(summary.frameCount, 117)
  assert.equal(summary.durationSeconds, 3.9)
  const pause = summary.pauseTrim
  assert.ok(pause)
  assert.equal(pause.sourceFrameCount, 180)
  assert.equal(pause.outputFrameCount, 117)
  assert.equal(pause.removedFrames, 63)
  assert.deepEqual(pause.cuts[0], {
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
  })
  const [intro, outro] = summary.subtitles
  assert.ok(intro && outro)
  assert.equal(intro.outputFromFrame, 0)
  assert.equal(intro.outputToFrame, 30)
  assert.equal(outro.outputFromFrame, 67)
  assert.equal(outro.outputToFrame, 97)
  assert.equal(outro.outputStartSeconds, 2.233333)
  assert.equal(outro.outputEndSeconds, 3.233333)
})

test('预览展示缩短后的帧数、剪辑点与字幕映射位置', () => {
  const { trimmed } = trimmedRevision()
  const preview = editorPreview(trimmed, 2)
  assert.equal(preview.frameCount, 117)
  assert.equal(preview.durationSeconds, 3.9)
  const pause = preview.pauseTrim
  assert.ok(pause)
  assert.equal(pause.outputFrameCount, 117)
  const outro = preview.subtitles[1]
  assert.ok(outro)
  assert.equal(outro.fromFrame, 130)
  assert.equal(outro.outputFromFrame, 67)
  assert.equal(outro.outputToFrame, 97)
  assert.deepEqual(
    preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['replacement', 0, 30],
      ['source', 30, 180],
    ],
  )
})

test('SRT 使用映射后的输出时间，关闭开关后恢复完整全片', () => {
  const { base, trimmed } = trimmedRevision()
  const srt = buildSubtitleSrt(trimmed).toString('utf8')
  assert.ok(srt.includes('1\n00:00:00,000 --> 00:00:01,000\n替换后的开场口播'))
  assert.ok(srt.includes('2\n00:00:02,233 --> 00:00:03,233\n后段口播'))
  const disabled = pauseTrimStateOf({ snapshot: trimmed, request: { enabled: false } })
  assert.deepEqual(disabled, offPauseTrim())
  const restored = { ...base, pauseTrim: disabled }
  assert.equal(outputTimelineOf(restored).outputFrameCount, 180)
  const restoredSummary = revisionSummary(restored, {
    revision: 3,
    createdAt: '2026-12-24T00:03:00.000Z',
    createdByUserId: 'user-1',
  })
  assert.equal(restoredSummary.description, '替换首秒 · 保留原音轨')
  assert.equal(restoredSummary.frameCount, 180)
  assert.equal(restoredSummary.durationSeconds, 6)
  assert.equal(restoredSummary.subtitles[1]?.outputFromFrame, undefined)
  assert.equal(pauseTrimSummaryOf(restored).outputFrameCount, 180)
})

test('停顿剪辑渲染计划裁掉源视频与音轨、重映射替换与字幕并缩短成片帧数', () => {
  const base = buildRevisionSnapshot(
    initialSnapshot(),
    {
      replacements: [{ fromFrame: 120, toFrame: 150, assetId: 'ast_grid', versionId: 'av_grid_1' }],
      subtitles: [
        { id: 'sub_intro', fromFrame: 0, toFrame: 30, text: '开场口播' },
        { id: 'sub_outro', fromFrame: 130, toFrame: 160, text: '后段口播' },
      ],
    },
    gridAssets(),
  )
  const analysis = analysisRecord(speechEvidence())
  const pauseTrim = pauseTrimStateOf({
    snapshot: base,
    analysis,
    request: {
      enabled: true,
      analysisId: analysis.id,
      confirmedCutPointIds: ['ptc_1_1700_3800'],
    },
  })
  const snapshot = { ...base, pauseTrim: pauseTrim ?? offPauseTrim() }
  const args = buildRenderArgs({
    snapshot,
    sourcePath: '/tmp/source.mp4',
    replacementPaths: ['/tmp/replacement.png'],
    hasAudio: true,
    outputPath: '/tmp/out.mp4',
  })
  const filter = args[args.indexOf('-filter_complex') + 1] ?? ''
  assert.match(filter, /\[0:v\]trim=start_frame=0:end_frame=51/u)
  assert.match(filter, /\[0:v\]trim=start_frame=114:end_frame=180/u)
  assert.match(filter, /concat=n=2:v=1:a=0\[base\]/u)
  assert.match(filter, /overlay=0:0:enable='gte\(t,1\.900000\)\*lt\(t,2\.900000\)'/u)
  assert.match(filter, /\[0:a\][^;]*atrim=start=0\.000000:end=1\.700000/u)
  assert.match(filter, /\[0:a\][^;]*atrim=start=3\.800000:end=6\.000000/u)
  assert.equal(args[args.indexOf('-frames:v') + 1], '117')
  assert.equal(args[args.lastIndexOf('-t') + 1], '3.900000')
  const untouched = buildRenderArgs({
    snapshot: base,
    sourcePath: '/tmp/source.mp4',
    replacementPaths: ['/tmp/replacement.png'],
    hasAudio: true,
    outputPath: '/tmp/out.mp4',
  })
  assert.equal(untouched[untouched.indexOf('-frames:v') + 1], '180')
  assert.ok(!(untouched[untouched.indexOf('-filter_complex') + 1] ?? '').includes('concat='))
})

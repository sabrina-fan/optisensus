import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  editorDetailOf,
  editorStateOf,
  requestEditor,
  saveEditorRevision,
  type EditorDetailView,
  type EditorStateView,
} from './editor-http-flow.mts'
import { REVISED_SUBTITLES, type PauseAnalysisView, type PauseSeed } from './editor-pause-http-setup.mts'

function replacementOf(seed: PauseSeed) {
  return {
    fromFrame: 0,
    toFrame: 30,
    assetId: seed.image.asset.id,
    versionId: seed.image.version.versionId,
  }
}

function activeOf(state: EditorStateView): EditorDetailView {
  assert.ok(state.active)
  return state.active
}

async function saveWaitingRevision(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
): Promise<void> {
  const waiting = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 1,
    replacements: [replacementOf(seed)],
    subtitles: REVISED_SUBTITLES,
    pauseTrim: { enabled: true, analysisId: analysis.analysisId, confirmedCutPointIds: [] },
  })
  const waitingState = editorStateOf(waiting, 201)
  assert.equal(waitingState.currentRevision, 2)
  const active = activeOf(waitingState)
  assert.equal(active.summary.description, '替换首秒 · 停顿剪辑待确认 · 保留原音轨')
  assert.equal(active.summary.frameCount, 180)
  const pause = active.summary.pauseTrim
  assert.ok(pause)
  assert.equal(pause.enabled, true)
  assert.equal(pause.appliedCutCount, 0)
  assert.equal(pause.outputFrameCount, 180)
  const snapshotPause = active.snapshot.pauseTrim
  assert.ok(snapshotPause)
  assert.deepEqual(snapshotPause.cuts, [])
}

function assertTrimmedSummaryFields(summary: EditorDetailView['summary']): void {
  assert.equal(summary.description, '替换首秒 · 缩短停顿 1 处 · 保留原音轨')
  assert.equal(summary.frameCount, 117)
  assert.equal(summary.durationSeconds, 3.9)
  assert.equal(summary.audio.preserved, true)
  const pause = summary.pauseTrim
  assert.ok(pause)
  assert.equal(pause.enabled, true)
  assert.equal(pause.appliedCutCount, 1)
  assert.equal(pause.removedFrames, 63)
  assert.equal(pause.sourceFrameCount, 180)
  assert.equal(pause.outputFrameCount, 117)
  assert.equal(pause.sourceDurationSeconds, 6)
  assert.equal(pause.outputDurationSeconds, 3.9)
  assert.deepEqual(pause.cuts, [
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
  ])
}

function assertTrimmedSummarySubtitles(
  summary: EditorDetailView['summary'],
  analysis: PauseAnalysisView,
): void {
  const [intro, outro] = summary.subtitles
  assert.ok(intro && outro)
  assert.equal(intro.outputFromFrame, 0)
  assert.equal(intro.outputToFrame, 30)
  assert.equal(outro.fromFrame, 130)
  assert.equal(outro.toFrame, 160)
  assert.equal(outro.outputFromFrame, 67)
  assert.equal(outro.outputToFrame, 97)
  assert.equal(outro.outputStartSeconds, 2.233333)
  assert.equal(outro.outputEndSeconds, 3.233333)
  assert.equal(analysis.cutPoints[0]?.id, 'ptc_1_1700_3800')
}

function assertTrimmedSnapshotAndPreview(active: EditorDetailView, analysis: PauseAnalysisView): void {
  assert.deepEqual(active.snapshot.pauseTrim, {
    enabled: true,
    analysisId: analysis.analysisId,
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
  const preview = active.preview
  const previewPause = preview.pauseTrim
  assert.ok(previewPause)
  assert.equal(preview.frameCount, 117)
  assert.equal(preview.durationSeconds, 3.9)
  assert.equal(previewPause.outputFrameCount, 117)
  const outro = preview.subtitles[1]
  assert.ok(outro)
  assert.equal(outro.outputFromFrame, 67)
  assert.deepEqual(
    preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [
      ['replacement', 0, 30],
      ['source', 30, 180],
    ],
  )
}

async function saveTrimmedRevision(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
): Promise<void> {
  const trimmed = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 2,
    replacements: [replacementOf(seed)],
    subtitles: REVISED_SUBTITLES,
    pauseTrim: {
      enabled: true,
      analysisId: analysis.analysisId,
      confirmedCutPointIds: ['ptc_1_1700_3800'],
    },
  })
  const trimmedState = editorStateOf(trimmed, 201)
  assert.equal(trimmedState.currentRevision, 3)
  const active = activeOf(trimmedState)
  assertTrimmedSummaryFields(active.summary)
  assertTrimmedSummarySubtitles(active.summary, analysis)
  assertTrimmedSnapshotAndPreview(active, analysis)
}

async function saveDisabledRevision(ctx: FlowContext, seed: PauseSeed): Promise<void> {
  const disabled = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 3,
    replacements: [replacementOf(seed)],
    subtitles: REVISED_SUBTITLES,
    pauseTrim: { enabled: false },
  })
  const disabledState = editorStateOf(disabled, 201)
  assert.equal(disabledState.currentRevision, 4)
  const active = activeOf(disabledState)
  assert.equal(active.summary.description, '替换首秒 · 保留原音轨')
  assert.equal(active.summary.frameCount, 180)
  assert.equal(active.summary.durationSeconds, 6)
  const pause = active.summary.pauseTrim
  assert.ok(pause)
  assert.equal(pause.enabled, false)
  assert.equal(pause.outputFrameCount, 180)
  const outro = active.summary.subtitles[1]
  assert.ok(outro)
  assert.equal(outro.outputFromFrame, undefined)
  assert.deepEqual(active.snapshot.pauseTrim, {
    enabled: false,
    appliedCutIds: [],
    cuts: [],
  })
}

export async function savePauseRevisions(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
): Promise<void> {
  await saveWaitingRevision(ctx, seed, analysis)
  await saveTrimmedRevision(ctx, seed, analysis)
  await saveDisabledRevision(ctx, seed)
}

export async function assertHistoricalRevisionsReadable(ctx: FlowContext, seed: PauseSeed): Promise<void> {
  const initial = editorDetailOf(
    await requestEditor(ctx, seed.target.group, seed.target.project.id, '/revisions/0'),
  )
  assert.equal(initial.revision, 0)
  assert.equal(initial.summary.description, '初版时间线 · 保留原音轨')
  assert.equal(initial.summary.frameCount, 180)
  assert.equal(initial.preview.frameCount, 180)
  assert.equal(initial.snapshot.pauseTrim?.enabled, false)
  const firstSecond = editorDetailOf(
    await requestEditor(ctx, seed.target.group, seed.target.project.id, '/revisions/1'),
  )
  assert.equal(firstSecond.summary.description, '替换首秒 · 保留原音轨')
  assert.equal(firstSecond.summary.frameCount, 180)
  assert.equal(firstSecond.preview.frameCount, 180)
  const waiting = editorDetailOf(
    await requestEditor(ctx, seed.target.group, seed.target.project.id, '/revisions/2'),
  )
  assert.equal(waiting.summary.description, '替换首秒 · 停顿剪辑待确认 · 保留原音轨')
  assert.equal(waiting.summary.frameCount, 180)
  const trimmed = editorDetailOf(
    await requestEditor(ctx, seed.target.group, seed.target.project.id, '/revisions/3'),
  )
  assert.equal(trimmed.summary.description, '替换首秒 · 缩短停顿 1 处 · 保留原音轨')
  assert.equal(trimmed.summary.frameCount, 117)
  assert.equal(trimmed.preview.subtitles[1]?.outputFromFrame, 67)
  assert.equal(trimmed.snapshot.pauseTrim?.cuts.length, 1)
  const state = editorStateOf(await requestEditor(ctx, seed.target.group, seed.target.project.id, ''), 200)
  assert.equal(state.currentRevision, 4)
  assert.equal(state.revisions.length, 5)
  assert.deepEqual(
    state.revisions.map((revision) => revision.revision),
    [4, 3, 2, 1, 0],
  )
}

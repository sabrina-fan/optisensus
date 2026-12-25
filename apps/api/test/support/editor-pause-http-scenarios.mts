import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { editorStateOf, requestEditor, saveEditorRevision } from './editor-http-flow.mts'
import { errorOf } from './editor-delivery-fixtures.mts'
import {
  analysisOf,
  createMainAnalysis,
  INITIAL_SUBTITLES,
  seedSource,
  type PauseAnalysisView,
  type PauseCutPointView,
  type PauseSeed,
} from './editor-pause-http-setup.mts'
import {
  assertAnalysisInputGuards,
  assertOverlapAndStaleRejections,
  assertPauseAccessBoundaries,
  saveFirstSecondRevision,
} from './editor-pause-http-guards.mts'
import { assertHistoricalRevisionsReadable, savePauseRevisions } from './editor-pause-http-revisions.mts'
import {
  assertLatestExportAndGuards,
  exportAndVerifyInitial,
  exportAndVerifyTrimmed,
} from './editor-pause-http-exports.mts'

export async function runPauseTrimApiScenario(ctx: FlowContext, env: ApiHttpTestEnvironment): Promise<void> {
  const seed = await seedSource(ctx, 'epausemain')
  const analysis = await createMainAnalysis(ctx, env, seed)
  await assertAnalysisInputGuards(ctx, seed, analysis)
  await assertPauseAccessBoundaries(ctx, seed, analysis.analysisId)
  await saveFirstSecondRevision(ctx, seed)
  await assertOverlapAndStaleRejections(ctx, seed, analysis)
  await savePauseRevisions(ctx, seed, analysis)
  await assertHistoricalRevisionsReadable(ctx, seed)
  await exportAndVerifyInitial(ctx, seed)
  await exportAndVerifyTrimmed(ctx, seed)
  await assertLatestExportAndGuards(ctx, seed)
}

function assertUncertainCutPoint(analysis: PauseAnalysisView): PauseCutPointView {
  assert.equal(analysis.cutPoints.length, 1)
  const cutPoint = analysis.cutPoints[0]!
  assert.equal(cutPoint.id, 'ptc_1_200_1800')
  assert.equal(cutPoint.fromFrame, 6)
  assert.equal(cutPoint.toFrame, 54)
  assert.equal(cutPoint.status, 'uncertain')
  for (const reason of ['analysis_review_required', 'no_voice_evidence', 'duration_mismatch', 'edge_pause']) {
    assert.ok(cutPoint.reasons.includes(reason), `应包含不确定原因 ${reason}`)
  }
  return cutPoint
}

async function assertUncertainRejected(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
  cutPoint: PauseCutPointView,
  expectedRevision: number,
): Promise<void> {
  const rejected = await saveEditorRevision(ctx, seed.target, {
    expectedRevision,
    replacements: [],
    subtitles: INITIAL_SUBTITLES,
    pauseTrim: {
      enabled: true,
      analysisId: analysis.analysisId,
      confirmedCutPointIds: [cutPoint.id],
    },
  })
  await errorOf(rejected, { status: 422, code: 'EDITOR_PAUSE_TRIM_UNCERTAIN' })
}

async function saveUncertainWaitingRevision(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
): Promise<void> {
  const waiting = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 0,
    replacements: [],
    subtitles: INITIAL_SUBTITLES,
    pauseTrim: {
      enabled: true,
      analysisId: analysis.analysisId,
      confirmedCutPointIds: [],
    },
  })
  const waitingState = editorStateOf(waiting, 201)
  assert.equal(waitingState.currentRevision, 1)
  assert.equal(waitingState.active?.summary.description, '时间线修订 · 停顿剪辑待确认 · 保留原音轨')
  assert.equal(waitingState.active?.summary.frameCount, 180)
  assert.equal(waitingState.active?.summary.pauseTrim?.appliedCutCount, 0)
  assert.equal(waitingState.active?.summary.pauseTrim?.outputFrameCount, 180)
  assert.deepEqual(waitingState.active?.snapshot.pauseTrim?.cuts, [])
}

export async function runUncertainPauseScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
): Promise<void> {
  const seed = await seedSource(ctx, 'epausereview')
  env.modelsSimulator?.setAnalysisOutcome('review')
  try {
    const analysis = analysisOf(
      await requestEditor(ctx, seed.target.group, seed.target.project.id, '/pause-trim/analyses', {
        method: 'POST',
        body: {},
      }),
      201,
    )
    const cutPoint = assertUncertainCutPoint(analysis)
    await assertUncertainRejected(ctx, seed, analysis, cutPoint, 0)
    const stillInitial = editorStateOf(
      await requestEditor(ctx, seed.target.group, seed.target.project.id, ''),
      200,
    )
    assert.equal(stillInitial.currentRevision, 0)
    await saveUncertainWaitingRevision(ctx, seed, analysis)
    await assertUncertainRejected(ctx, seed, analysis, cutPoint, 1)
    const finalState = editorStateOf(
      await requestEditor(ctx, seed.target.group, seed.target.project.id, ''),
      200,
    )
    assert.equal(finalState.currentRevision, 1)
    assert.equal(finalState.active?.summary.frameCount, 180)
  } finally {
    env.modelsSimulator?.setAnalysisOutcome(undefined)
  }
}

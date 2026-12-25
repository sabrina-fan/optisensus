import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createEditorGroup, editorStateOf, requestEditor, saveEditorRevision } from './editor-http-flow.mts'
import { errorOf } from './editor-delivery-fixtures.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import {
  analysisOf,
  INITIAL_SUBTITLES,
  REVISED_SUBTITLES,
  type PauseAnalysisView,
  type PauseSeed,
} from './editor-pause-http-setup.mts'

async function assertAnonymousAndViewerBoundaries(
  ctx: FlowContext,
  seed: PauseSeed,
  analysisId: string,
): Promise<void> {
  const path = `/pause-trim/analyses/${analysisId}`
  const anonymous = await requestEditor(ctx, seed.target.group, seed.target.project.id, path, {
    cookie: null,
  })
  assert.equal(anonymous.status, 401)
  await errorOf(anonymous, { status: 401, code: 'SESSION_REQUIRED' })

  const viewer = await createActiveAccount(ctx, 'epause-viewer@example.test', '停顿剪辑查看者')
  const invitationId = await inviteMember(
    ctx,
    seed.target.group.account.cookie,
    seed.target.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerRead = await requestEditor(ctx, seed.target.group, seed.target.project.id, path, {
    cookie: viewer.cookie,
  })
  assert.equal(analysisOf(viewerRead, 200).analysisId, analysisId)
  const viewerAnalyze = await requestEditor(
    ctx,
    seed.target.group,
    seed.target.project.id,
    '/pause-trim/analyses',
    { method: 'POST', cookie: viewer.cookie, body: {} },
  )
  await errorOf(viewerAnalyze, { status: 403, code: 'ROLE_FORBIDDEN' })
  const viewerSave = await requestEditor(ctx, seed.target.group, seed.target.project.id, '/revisions', {
    method: 'POST',
    cookie: viewer.cookie,
    body: {
      expectedRevision: 0,
      replacements: [],
      subtitles: INITIAL_SUBTITLES,
      pauseTrim: { enabled: true, analysisId, confirmedCutPointIds: ['ptc_1_1700_3800'] },
    },
  })
  await errorOf(viewerSave, { status: 403, code: 'ROLE_FORBIDDEN' })
}

async function assertCrossScopeBoundaries(
  ctx: FlowContext,
  seed: PauseSeed,
  analysisId: string,
): Promise<void> {
  const path = `/pause-trim/analyses/${analysisId}`
  const other = await createEditorGroup(ctx, 'epauseother')
  const otherGet = await requestEditor(ctx, other.group, other.project.id, path)
  await errorOf(otherGet, { status: 404, code: 'EDITOR_PAUSE_TRIM_NOT_FOUND' })
  const uninitialized = await requestEditor(ctx, other.group, other.project.id, '/pause-trim/analyses', {
    method: 'POST',
    body: {},
  })
  await errorOf(uninitialized, { status: 409, code: 'EDITOR_NOT_INITIALIZED' })

  const ic = await createEditorGroup(ctx, 'epauseic', 'ic')
  const icAnalyze = await requestEditor(ctx, ic.group, ic.project.id, '/pause-trim/analyses', {
    method: 'POST',
    body: {},
  })
  await errorOf(icAnalyze, { status: 403, code: 'EDITOR_WORKBENCH_FORBIDDEN' })
}

export async function assertPauseAccessBoundaries(
  ctx: FlowContext,
  seed: PauseSeed,
  analysisId: string,
): Promise<void> {
  await assertAnonymousAndViewerBoundaries(ctx, seed, analysisId)
  await assertCrossScopeBoundaries(ctx, seed, analysisId)
}

export async function assertAnalysisInputGuards(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
): Promise<void> {
  const base = `/pause-trim/analyses`
  const invalidId = await requestEditor(ctx, seed.target.group, seed.target.project.id, `${base}/bad-id`)
  await errorOf(invalidId, { status: 400, code: 'EDITOR_PAUSE_TRIM_INVALID' })
  const extraBody = await requestEditor(ctx, seed.target.group, seed.target.project.id, base, {
    method: 'POST',
    body: { noiseDb: -60 },
  })
  await errorOf(extraBody, { status: 400, code: 'EDITOR_INVALID_INPUT' })
  const tamperedBody = await requestEditor(ctx, seed.target.group, seed.target.project.id, base, {
    method: 'POST',
    body: { workspaceId: 'ws_tamper' },
  })
  await errorOf(tamperedBody, { status: 400, code: 'EDITOR_INVALID_INPUT' })
  const missingAnalysis = await requestEditor(
    ctx,
    seed.target.group,
    seed.target.project.id,
    `/pause-trim/analyses/pta_00000000-0000-0000-0000-000000000000`,
  )
  await errorOf(missingAnalysis, { status: 404, code: 'EDITOR_PAUSE_TRIM_NOT_FOUND' })
  assert.equal(analysis.cutPoints.length, 1)
}

export async function saveFirstSecondRevision(ctx: FlowContext, seed: PauseSeed): Promise<void> {
  const saved = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 0,
    replacements: [
      {
        fromFrame: 0,
        toFrame: 30,
        assetId: seed.image.asset.id,
        versionId: seed.image.version.versionId,
      },
    ],
    subtitles: REVISED_SUBTITLES,
    pauseTrim: { enabled: false },
  })
  const state = editorStateOf(saved, 201)
  assert.equal(state.currentRevision, 1)
  assert.equal(state.active?.summary.description, '替换首秒 · 保留原音轨')
  assert.equal(state.active?.summary.frameCount, 180)
  assert.equal(state.active?.summary.durationSeconds, 6)
  assert.equal(state.active?.summary.pauseTrim?.enabled, false)
  assert.equal(state.active?.summary.pauseTrim?.outputFrameCount, 180)
  assert.equal(state.active?.snapshot.audio.preserved, true)
  assert.equal(state.active?.snapshot.audio.trackId, 'audio-original')
  assert.equal(state.revisions.length, 2)
}

type ConflictCase = {
  body: {
    replacements: unknown[]
    subtitles: unknown[]
    pauseTrim: unknown
  }
  code: string
  status: number
}

function overlapConflictCases(seed: PauseSeed, analysis: PauseAnalysisView): ConflictCase[] {
  const replacement = {
    fromFrame: 0,
    toFrame: 30,
    assetId: seed.image.asset.id,
    versionId: seed.image.version.versionId,
  }
  const pauseTrim = {
    enabled: true,
    analysisId: analysis.analysisId,
    confirmedCutPointIds: ['ptc_1_1700_3800'],
  }
  return [
    {
      body: {
        replacements: [replacement],
        subtitles: [{ id: 'sub_cross', fromFrame: 40, toFrame: 70, text: '跨停顿字幕' }],
        pauseTrim,
      },
      code: 'EDITOR_PAUSE_TRIM_OVERLAP',
      status: 422,
    },
    {
      body: {
        replacements: [
          {
            fromFrame: 40,
            toFrame: 70,
            assetId: seed.image.asset.id,
            versionId: seed.image.version.versionId,
          },
        ],
        subtitles: [],
        pauseTrim,
      },
      code: 'EDITOR_PAUSE_TRIM_OVERLAP',
      status: 422,
    },
  ]
}

function invalidConflictCases(seed: PauseSeed, analysis: PauseAnalysisView): ConflictCase[] {
  const replacement = {
    fromFrame: 0,
    toFrame: 30,
    assetId: seed.image.asset.id,
    versionId: seed.image.version.versionId,
  }
  return [
    {
      body: {
        replacements: [replacement],
        subtitles: REVISED_SUBTITLES,
        pauseTrim: { enabled: true, analysisId: analysis.analysisId, confirmedCutPointIds: ['ptc_missing'] },
      },
      code: 'EDITOR_PAUSE_TRIM_INVALID',
      status: 400,
    },
    {
      body: {
        replacements: [replacement],
        subtitles: REVISED_SUBTITLES,
        pauseTrim: {
          enabled: true,
          analysisId: 'pta_00000000-0000-0000-0000-000000000000',
          confirmedCutPointIds: [],
        },
      },
      code: 'EDITOR_PAUSE_TRIM_NOT_FOUND',
      status: 404,
    },
    {
      body: {
        replacements: [replacement],
        subtitles: REVISED_SUBTITLES,
        pauseTrim: { enabled: false, confirmedCutPointIds: [] },
      },
      code: 'EDITOR_PAUSE_TRIM_INVALID',
      status: 400,
    },
  ]
}

function conflictCases(seed: PauseSeed, analysis: PauseAnalysisView): ConflictCase[] {
  return [...overlapConflictCases(seed, analysis), ...invalidConflictCases(seed, analysis)]
}

async function assertPauseConflictCases(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
): Promise<void> {
  for (const conflict of conflictCases(seed, analysis)) {
    const response = await requestEditor(ctx, seed.target.group, seed.target.project.id, '/revisions', {
      method: 'POST',
      body: {
        expectedRevision: 1,
        replacements: conflict.body.replacements,
        subtitles: conflict.body.subtitles,
        pauseTrim: conflict.body.pauseTrim,
      },
    })
    await errorOf(response, { status: conflict.status, code: conflict.code })
  }
}

export async function assertOverlapAndStaleRejections(
  ctx: FlowContext,
  seed: PauseSeed,
  analysis: PauseAnalysisView,
): Promise<void> {
  const replacement = {
    fromFrame: 0,
    toFrame: 30,
    assetId: seed.image.asset.id,
    versionId: seed.image.version.versionId,
  }
  const overlappingReplacement = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 1,
    replacements: [
      replacement,
      {
        fromFrame: 20,
        toFrame: 45,
        assetId: seed.image.asset.id,
        versionId: seed.image.version.versionId,
      },
    ],
    subtitles: REVISED_SUBTITLES,
    pauseTrim: { enabled: false },
  })
  await errorOf(overlappingReplacement, { status: 400, code: 'EDITOR_REPLACEMENT_OVERLAP' })

  const stale = await saveEditorRevision(ctx, seed.target, {
    expectedRevision: 0,
    replacements: [],
    subtitles: INITIAL_SUBTITLES,
    pauseTrim: { enabled: false },
  })
  await errorOf(stale, { status: 409, code: 'EDITOR_REVISION_STALE' })

  await assertPauseConflictCases(ctx, seed, analysis)
  const malformed = await requestEditor(ctx, seed.target.group, seed.target.project.id, '/revisions', {
    method: 'POST',
    body: {
      expectedRevision: 1,
      replacements: [replacement],
      subtitles: REVISED_SUBTITLES,
      pauseTrim: { enabled: 'yes' },
    },
  })
  await errorOf(malformed, { status: 400, code: 'EDITOR_INVALID_INPUT' })
  const state = editorStateOf(await requestEditor(ctx, seed.target.group, seed.target.project.id, ''), 200)
  assert.equal(state.currentRevision, 1)
  assert.equal(state.revisions.length, 2)
}

import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  assertSoundError,
  createSoundFixture,
  createSoundTarget,
  createSoundViewer,
  exportSoundRevision,
  requestSound,
  saveSoundRevision,
  soundContextOf,
  soundExportOf,
  soundStateOf,
} from './sound-http-flow.mts'
import { editorPathOf } from './sound-http-flow.mts'

async function assertNoEditorInit(ctx: ReturnType<typeof soundContextOf>): Promise<void> {
  const target = await createSoundTarget(ctx, 'soundnoinit')
  const state = soundStateOf(await requestSound(ctx, target.group, target.project.id, ''))
  assert.equal(state.initialized, false)
  assert.equal(state.editor.initialized, false)
  assert.equal(state.editor.revision, null)
  assert.equal(state.plan, null)
  assert.equal(state.active, null)
  const denied = await saveSoundRevision(ctx, target, {
    expectedRevision: 0,
    editorRevision: 0,
    profile: 'natural',
  })
  assertSoundError(denied, 409, 'SOUND_EDITOR_NOT_INITIALIZED')
}

async function assertSaveValidation(
  ctx: ReturnType<typeof soundContextOf>,
  target: Awaited<ReturnType<typeof createSoundFixture>>['target'],
): Promise<void> {
  soundStateOf(
    await saveSoundRevision(ctx, target, { expectedRevision: 0, editorRevision: 0, profile: 'natural' }),
    201,
  )
  assertSoundError(
    await saveSoundRevision(ctx, target, { expectedRevision: 0, editorRevision: 0, profile: 'natural' }),
    409,
    'SOUND_REVISION_STALE',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/revisions', {
      method: 'POST',
      body: {
        expectedRevision: 1,
        editorRevision: 0,
        profile: 'natural',
        workspaceId: 'other',
      },
    }),
    400,
    'SOUND_INVALID_INPUT',
  )
  assertSoundError(
    await saveSoundRevision(ctx, target, { expectedRevision: 1, editorRevision: 9, profile: 'natural' }),
    409,
    'SOUND_EDITOR_STALE',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/revisions', {
      method: 'POST',
      body: { expectedRevision: 1, editorRevision: 0, profile: 'loud' },
    }),
    400,
    'SOUND_INVALID_INPUT',
  )
  assertSoundError(
    await saveSoundRevision(ctx, target, {
      expectedRevision: 1,
      editorRevision: 0,
      profile: 'natural',
      mutedShots: [0, 0],
    }),
    400,
    'SOUND_INVALID_INPUT',
  )
  assertSoundError(
    await saveSoundRevision(ctx, target, {
      expectedRevision: 1,
      editorRevision: 0,
      profile: 'natural',
      mutedShots: [2],
    }),
    400,
    'SOUND_INVALID_INPUT',
  )
}

async function assertLookupValidation(
  ctx: ReturnType<typeof soundContextOf>,
  target: Awaited<ReturnType<typeof createSoundFixture>>['target'],
): Promise<void> {
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/revisions/-1'),
    400,
    'SOUND_INVALID_INPUT',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/revisions/99'),
    404,
    'SOUND_REVISION_NOT_FOUND',
  )
  assertSoundError(await exportSoundRevision(ctx, target, 99), 404, 'SOUND_REVISION_NOT_FOUND')
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/revisions/1/exports', {
      method: 'POST',
      body: { unexpected: true },
    }),
    400,
    'SOUND_INVALID_INPUT',
  )
}

async function assertStaleAndInvalidRequests(
  ctx: ReturnType<typeof soundContextOf>,
  fixture: Awaited<ReturnType<typeof createSoundFixture>>,
): Promise<void> {
  const { target } = fixture
  await assertSaveValidation(ctx, target)
  await assertLookupValidation(ctx, target)
}

async function assertViewerAccess(
  ctx: ReturnType<typeof soundContextOf>,
  target: Awaited<ReturnType<typeof createSoundFixture>>['target'],
  exported: ReturnType<typeof soundExportOf>,
): Promise<void> {
  const viewer = await createSoundViewer(ctx, target)
  const viewerState = await requestSound(ctx, target.group, target.project.id, '', { cookie: viewer })
  assert.equal(viewerState.status, 200)
  const viewerRevision = await requestSound(ctx, target.group, target.project.id, '/revisions/1', {
    cookie: viewer,
  })
  assert.equal(viewerRevision.status, 200)
  const viewerExport = await requestSound(ctx, target.group, target.project.id, `/exports/${exported.id}`, {
    cookie: viewer,
  })
  assert.equal(viewerExport.status, 200)
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/revisions', {
      method: 'POST',
      cookie: viewer,
      body: { expectedRevision: 1, editorRevision: 0, profile: 'soft' },
    }),
    403,
    'ROLE_FORBIDDEN',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/revisions/1/exports', {
      method: 'POST',
      cookie: viewer,
      body: {},
    }),
    403,
    'ROLE_FORBIDDEN',
  )
  const anonymous = await requestSound(ctx, target.group, target.project.id, '', { cookie: null })
  assert.equal(anonymous.status, 401)
  assertSoundError(anonymous, 401, 'SESSION_REQUIRED')
}

async function assertIsolation(
  ctx: ReturnType<typeof soundContextOf>,
  target: Awaited<ReturnType<typeof createSoundFixture>>['target'],
  exported: ReturnType<typeof soundExportOf>,
): Promise<void> {
  const other = await createSoundTarget(ctx, 'soundother')
  const foreign = await requestSound(ctx, other.group, target.project.id, '')
  assert.equal(foreign.status, 403)
  assert.ok(
    ['PROJECT_FORBIDDEN', 'WORKBENCH_FORBIDDEN'].includes((foreign.body as { code?: string }).code ?? ''),
  )
  const otherProject = await createNamedProject(ctx, target.group, '隔离音效工程')
  const isolated = soundStateOf(await requestSound(ctx, target.group, otherProject.id, ''))
  assert.equal(isolated.initialized, false)
  assert.deepEqual(isolated.revisions, [])
  assertSoundError(
    await requestSound(ctx, target.group, otherProject.id, `/exports/${exported.id}`),
    404,
    'SOUND_EXPORT_NOT_FOUND',
  )
  assertSoundError(
    await requestSound(
      ctx,
      target.group,
      otherProject.id,
      `/compare?left=${exported.id}&right=${exported.id}`,
    ),
    404,
    'SOUND_EXPORT_NOT_FOUND',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/compare'),
    400,
    'SOUND_INVALID_INPUT',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/compare?left=sne_missing&right=sne_other'),
    404,
    'SOUND_EXPORT_NOT_FOUND',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/exports/sne_missing'),
    404,
    'SOUND_EXPORT_NOT_FOUND',
  )
  assertSoundError(
    await requestSound(ctx, target.group, target.project.id, '/exports/sne_missing/verify', {
      method: 'POST',
    }),
    404,
    'SOUND_EXPORT_NOT_FOUND',
  )
}

async function assertWorkbenchGate(
  ctx: ReturnType<typeof soundContextOf>,
  env: ApiHttpTestEnvironment,
): Promise<void> {
  const ic = await createSoundTarget(ctx, 'soundic', 'ic')
  const forbidden = await requestSound(ctx, ic.group, ic.project.id, '')
  assertSoundError(forbidden, 403, 'SOUND_WORKBENCH_FORBIDDEN')
  assert.equal((forbidden.body as { message?: string }).message, '动作音效与配乐仅属于 CY 工作台')
  assert.ok(env.platform.requests.length > 0)
}

async function assertViewerAndIsolation(
  ctx: ReturnType<typeof soundContextOf>,
  fixture: Awaited<ReturnType<typeof createSoundFixture>>,
  env: ApiHttpTestEnvironment,
): Promise<void> {
  const { target } = fixture
  const exported = soundExportOf(await exportSoundRevision(ctx, target, 1))
  await assertViewerAccess(ctx, target, exported)
  await assertIsolation(ctx, target, exported)
  await assertWorkbenchGate(ctx, env)
}

async function assertConcurrencyAndEditorUpdate(ctx: ReturnType<typeof soundContextOf>): Promise<void> {
  const fixture = await createSoundFixture(ctx, 'soundrace')
  const { target } = fixture
  const responses = await Promise.all([
    saveSoundRevision(ctx, target, { expectedRevision: 0, editorRevision: 0, profile: 'natural' }),
    saveSoundRevision(ctx, target, { expectedRevision: 0, editorRevision: 0, profile: 'soft' }),
  ])
  const statuses = responses.map((response) => response.status).sort((a, b) => a - b)
  assert.deepEqual(statuses, [201, 409])
  const loser = responses.find((response) => response.status === 409)
  assert.ok(loser)
  assertSoundError(loser, 409, 'SOUND_REVISION_STALE')
  const winner = soundStateOf(
    responses.find((response) => response.status === 201)!,
    201,
  )
  assert.equal(winner.currentRevision, 1)
  assert.equal(winner.revisions.length, 1)
  const editorUpdate = await ctx.client.request(editorPathOf(target.group, target.project.id, '/revisions'), {
    method: 'POST',
    cookie: target.group.account.cookie,
    body: {
      expectedRevision: 0,
      replacements: [],
      subtitles: [{ fromFrame: 0, toFrame: 60, text: '更新字幕' }],
    },
  })
  assert.equal(editorUpdate.status, 201, `更新工程失败: ${editorUpdate.text}`)
  assertSoundError(
    await saveSoundRevision(ctx, target, { expectedRevision: 1, editorRevision: 0, profile: 'natural' }),
    409,
    'SOUND_EDITOR_STALE',
  )
  const rebound = soundStateOf(
    await saveSoundRevision(ctx, target, { expectedRevision: 1, editorRevision: 1, profile: 'off' }),
    201,
  )
  assert.equal(rebound.currentRevision, 2)
  assert.equal(rebound.active?.editorRevision, 1)
  assert.equal(rebound.active?.snapshot.profile, 'off')
  assert.equal(rebound.planEditorRevision, 1)
  const oldExport = soundExportOf(await exportSoundRevision(ctx, target, 1))
  assert.equal(oldExport.revision, 1)
  assert.equal(oldExport.result.verification.ok, true)
}

export async function runSoundBoundariesScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const ctx = soundContextOf(env)
  await assertNoEditorInit(ctx)
  const fixture = await createSoundFixture(ctx, 'soundbounds')
  await assertStaleAndInvalidRequests(ctx, fixture)
  await assertViewerAndIsolation(ctx, fixture, env)
  await assertConcurrencyAndEditorUpdate(ctx)
}

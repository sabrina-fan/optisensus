import assert from 'node:assert/strict'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import {
  createEditorGroup,
  editorDetailOf,
  editorStateOf,
  errorCodeOf,
  requestEditor,
  saveEditorRevision,
  uploadEditorImage,
} from './editor-http-flow.mts'
import {
  replacementOf,
  type EditorScenarioSetup,
  type UploadedEditorImage,
} from './editor-http-scenario-shared.mts'

async function assertStaleRejection(
  setup: EditorScenarioSetup,
  extra: UploadedEditorImage,
  snapshots: string,
): Promise<void> {
  const { ctx, target } = setup
  const stale = await saveEditorRevision(ctx, target, {
    expectedRevision: 0,
    replacements: [replacementOf(extra, 30, 60)],
    subtitles: [],
  })
  assert.equal(stale.status, 409)
  assert.equal(errorCodeOf(stale), 'EDITOR_REVISION_STALE')
  assert.match(JSON.stringify(stale.body), /请重新打开后修改/u)
  const unchanged = editorStateOf(await requestEditor(ctx, target.group, target.project.id, ''), 200)
  assert.equal(unchanged.currentRevision, 1)
  assert.equal(unchanged.revisions.length, 2)
  assert.deepEqual(unchanged.active?.snapshot, JSON.parse(snapshots).latest)
}

async function assertConcurrentWinners(
  setup: EditorScenarioSetup,
  extra: UploadedEditorImage,
): Promise<void> {
  const { ctx, target, image } = setup
  const responses = await Promise.all([
    saveEditorRevision(ctx, target, {
      expectedRevision: 1,
      replacements: [replacementOf(extra, 30, 45)],
      subtitles: [],
    }),
    saveEditorRevision(ctx, target, {
      expectedRevision: 1,
      replacements: [replacementOf(image, 45, 60)],
      subtitles: [],
    }),
  ])
  const statuses = responses.map((response) => response.status).sort((a, b) => a - b)
  assert.deepEqual(statuses, [201, 409])
  const winner = responses.find((response) => response.status === 201)
  const loser = responses.find((response) => response.status === 409)
  assert.ok(winner)
  assert.ok(loser)
  assert.equal(errorCodeOf(loser), 'EDITOR_REVISION_STALE')
  const winnerState = editorStateOf(winner, 201)
  assert.equal(winnerState.currentRevision, 2)
  assert.equal(winnerState.revisions.length, 3)
  const saved = winnerState.active
  assert.ok(saved)
  assert.equal(saved.summary.replacementCount, 1)
  assert.equal(saved.summary.subtitles.length, 0)
  assert.equal(saved.snapshot.replacements.length, 1)
  assert.notEqual(saved.snapshot.replacements[0]?.fromFrame, 0)
  assert.deepEqual(
    saved.preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    saved.snapshot.replacements[0]?.fromFrame === 30
      ? [
          ['source', 0, 30],
          ['replacement', 30, 45],
          ['source', 45, 60],
        ]
      : [
          ['source', 0, 45],
          ['replacement', 45, 60],
        ],
  )
}

async function assertHistoricalSnapshotPreserved(
  setup: EditorScenarioSetup,
  snapshots: string,
): Promise<void> {
  const { ctx, target } = setup
  const historical = editorDetailOf(await requestEditor(ctx, target.group, target.project.id, '/revisions/1'))
  assert.equal(historical.revision, 1)
  assert.equal(historical.summary.description, '替换首秒 · 保留原音轨')
  assert.equal(historical.snapshot.replacements[0]?.fromFrame, 0)
  assert.equal(historical.snapshot.replacements[0]?.toFrame, 30)
  assert.equal(historical.snapshot.subtitles.length, 2)
  assert.deepEqual(
    editorDetailOf(await requestEditor(ctx, target.group, target.project.id, '/revisions/0')).snapshot,
    JSON.parse(snapshots).initial,
  )
  assert.deepEqual(historical.snapshot, JSON.parse(snapshots).latest)
}

async function assertNextRevisionAndRevisionErrors(setup: EditorScenarioSetup): Promise<void> {
  const { ctx, target } = setup
  const next = await saveEditorRevision(ctx, target, {
    expectedRevision: 2,
    replacements: [],
    subtitles: [{ fromFrame: 0, toFrame: 60, text: '保留全片' }],
  })
  const nextState = editorStateOf(next, 201)
  assert.equal(nextState.currentRevision, 3)
  assert.equal(nextState.revisions.length, 4)
  assert.equal(nextState.active?.summary.description, '时间线修订 · 保留原音轨')
  assert.equal(nextState.active?.summary.replacementCount, 0)
  assert.deepEqual(
    nextState.active?.preview.segments.map((segment) => [segment.kind, segment.fromFrame, segment.toFrame]),
    [['source', 0, 60]],
  )
  const stillHistorical = editorDetailOf(
    await requestEditor(ctx, target.group, target.project.id, '/revisions/2'),
  )
  assert.equal(stillHistorical.summary.replacementCount, 1)
  assert.equal(stillHistorical.revision, 2)
  assert.equal(
    editorDetailOf(await requestEditor(ctx, target.group, target.project.id, '/revisions/1')).revision,
    1,
  )
  const missing = await requestEditor(ctx, target.group, target.project.id, '/revisions/99')
  assert.equal(missing.status, 404)
  assert.equal(errorCodeOf(missing), 'EDITOR_REVISION_NOT_FOUND')
  const invalid = await requestEditor(ctx, target.group, target.project.id, '/revisions/abc')
  assert.equal(invalid.status, 400)
  assert.equal(errorCodeOf(invalid), 'EDITOR_INVALID_INPUT')
}

export async function assertStaleAndConcurrency(
  setup: EditorScenarioSetup,
  snapshots: string,
): Promise<void> {
  const extra = await uploadEditorImage(setup.ctx, setup.target, 22, '第二张替换图')
  await assertStaleRejection(setup, extra, snapshots)
  await assertConcurrentWinners(setup, extra)
  await assertHistoricalSnapshotPreserved(setup, snapshots)
  await assertNextRevisionAndRevisionErrors(setup)
}

export async function assertAccessBoundaries(setup: EditorScenarioSetup): Promise<void> {
  const { ctx, target } = setup
  const anonymous = await requestEditor(ctx, target.group, target.project.id, '', { cookie: null })
  assert.equal(anonymous.status, 401)
  assert.equal(errorCodeOf(anonymous), 'SESSION_REQUIRED')
  const other = await createEditorGroup(ctx, 'edother')
  const foreign = await requestEditor(ctx, other.group, target.project.id, '')
  assert.equal(foreign.status, 403)
  assert.ok(['PROJECT_FORBIDDEN', 'WORKBENCH_FORBIDDEN'].includes(errorCodeOf(foreign)))
  assert.ok(!foreign.text.includes(target.group.namespace))
  const ic = await createEditorGroup(ctx, 'edic', 'ic')
  const forbiddenWorkbench = await requestEditor(ctx, ic.group, ic.project.id, '')
  assert.equal(forbiddenWorkbench.status, 403)
  assert.equal(errorCodeOf(forbiddenWorkbench), 'EDITOR_WORKBENCH_FORBIDDEN')
  const viewer = await createActiveAccount(ctx, 'edviewer@example.test', '剪辑查看者')
  const invitationId = await inviteMember(
    ctx,
    target.group.account.cookie,
    target.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const read = await requestEditor(ctx, target.group, target.project.id, '', { cookie: viewer.cookie })
  const state = editorStateOf(read, 200)
  assert.equal(state.currentRevision, 3)
  assert.equal(state.revisions.length, 4)
  const detail = editorDetailOf(
    await requestEditor(ctx, target.group, target.project.id, '/revisions/0', {
      cookie: viewer.cookie,
    }),
  )
  assert.equal(detail.revision, 0)
  const deniedSave = await requestEditor(ctx, target.group, target.project.id, '/revisions', {
    method: 'POST',
    cookie: viewer.cookie,
    body: { expectedRevision: 3, replacements: [], subtitles: [] },
  })
  assert.equal(deniedSave.status, 403)
  assert.equal(errorCodeOf(deniedSave), 'ROLE_FORBIDDEN')
  const afterDenied = editorStateOf(await requestEditor(ctx, target.group, target.project.id, ''), 200)
  assert.equal(afterDenied.currentRevision, 3)
  assert.equal(afterDenied.revisions.length, 4)
}

import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  createManuscriptTarget,
  manuscriptAnalysisOf,
  manuscriptDetailOf,
  manuscriptErrorCode,
  manuscriptStateOf,
  requestManuscript,
  uploadManuscriptImage,
  type ManuscriptTarget,
} from './manuscript-http-flow.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import {
  BASE_CUES,
  SCRIPT_TEXT,
  TIMELINE,
  insertionOf,
  payloadOf,
} from './manuscript-http-scenario-fixtures.mts'

async function assertConcurrentInit(ctx: FlowContext): Promise<void> {
  const target = await createManuscriptTarget(ctx, 'msrace')
  const bars = await uploadManuscriptImage(ctx, target, 33, '插图 race')
  const responses = await Promise.all([
    requestManuscript(ctx, target.group, target.project.id, '/init', {
      method: 'POST',
      body: payloadOf({ insertions: [insertionOf(bars, 1)] }),
    }),
    requestManuscript(ctx, target.group, target.project.id, '/init', {
      method: 'POST',
      body: payloadOf(),
    }),
  ])
  const statuses = responses.map((response) => response.status).sort((a, b) => a - b)
  assert.deepEqual(statuses, [201, 409])
  const loser = responses.find((response) => response.status === 409)
  assert.ok(loser)
  assert.equal(manuscriptErrorCode(loser), 'MANUSCRIPT_ALREADY_INITIALIZED')
  const state = manuscriptStateOf(await requestManuscript(ctx, target.group, target.project.id, ''), 200)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.revisions.length, 1)
}

async function assertWorkbenchBoundaries(ctx: FlowContext, target: ManuscriptTarget): Promise<void> {
  const { group, project } = target
  const anonymous = await requestManuscript(ctx, group, project.id, '', { cookie: null })
  assert.equal(anonymous.status, 401)
  assert.equal(manuscriptErrorCode(anonymous), 'SESSION_REQUIRED')
  const other = await createManuscriptTarget(ctx, 'msother')
  const foreign = await requestManuscript(ctx, other.group, project.id, '')
  assert.equal(foreign.status, 403)
  assert.ok(['PROJECT_FORBIDDEN', 'WORKBENCH_FORBIDDEN'].includes(manuscriptErrorCode(foreign)))
  assert.ok(!foreign.text.includes(group.namespace))
  const ic = await createManuscriptTarget(ctx, 'msic', 'ic')
  const forbiddenWorkbench = await requestManuscript(ctx, ic.group, ic.project.id, '')
  assert.equal(forbiddenWorkbench.status, 403)
  assert.equal(manuscriptErrorCode(forbiddenWorkbench), 'MANUSCRIPT_WORKBENCH_FORBIDDEN')
}

async function assertViewerReadOnly(ctx: FlowContext, target: ManuscriptTarget): Promise<void> {
  const { group, project } = target
  const viewer = await createActiveAccount(ctx, 'msviewer@example.test', '原稿查看者')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const state = manuscriptStateOf(
    await requestManuscript(ctx, group, project.id, '', { cookie: viewer.cookie }),
    200,
  )
  assert.equal(state.currentRevision, 3)
  assert.equal(state.revisions.length, 4)
  const detail = manuscriptDetailOf(
    await requestManuscript(ctx, group, project.id, '/revisions/0', { cookie: viewer.cookie }),
  )
  assert.equal(detail.revision, 0)
  const analysis = manuscriptAnalysisOf(
    await requestManuscript(ctx, group, project.id, '/analyze', {
      method: 'POST',
      cookie: viewer.cookie,
      body: { text: SCRIPT_TEXT, timeline: TIMELINE, recognizedCues: BASE_CUES },
    }),
  )
  assert.equal(analysis.mode, 'aligned')
  const deniedInit = await requestManuscript(ctx, group, project.id, '/init', {
    method: 'POST',
    cookie: viewer.cookie,
    body: payloadOf(),
  })
  assert.equal(deniedInit.status, 403)
  assert.equal(manuscriptErrorCode(deniedInit), 'ROLE_FORBIDDEN')
  const deniedSave = await requestManuscript(ctx, group, project.id, '/revisions', {
    method: 'POST',
    cookie: viewer.cookie,
    body: { ...payloadOf(), expectedRevision: 3 },
  })
  assert.equal(deniedSave.status, 403)
  assert.equal(manuscriptErrorCode(deniedSave), 'ROLE_FORBIDDEN')
  const afterDenied = manuscriptStateOf(await requestManuscript(ctx, group, project.id, ''), 200)
  assert.equal(afterDenied.currentRevision, 3)
  assert.equal(afterDenied.revisions.length, 4)
}

export async function assertManuscriptAccessScenarios(
  ctx: FlowContext,
  target: ManuscriptTarget,
): Promise<void> {
  await assertConcurrentInit(ctx)
  await assertWorkbenchBoundaries(ctx, target)
  await assertViewerReadOnly(ctx, target)
}

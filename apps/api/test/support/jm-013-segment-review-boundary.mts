import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { jmSend } from './jm-http-flow.mts'
import {
  LINE,
  REVIEW_BODY,
  assertJmError,
  assertJmSafe,
  ctxRequest,
  gateSegment,
  readSegmentState,
  resetReviewScenarios,
  reviewSegment,
  reviewsPath,
  segmentPath,
  setReviewScenarios,
  setupSegmentBase,
  startSegmentUpload,
  uploadSegment,
  wavBytes,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import { reviewedOf, segmentOf } from './jm-013-segment-review-core.mts'

const INVALID_REVIEW_BODIES = [
  { body: {}, status: 409, code: 'JM_MODEL_REQUIRED' },
  { body: { modelProfileKey: 'missing-speech' }, status: 404, code: 'JM_MODEL_NOT_FOUND' },
  { body: { modelProfileKey: 'speech-draft' }, status: 404, code: 'JM_MODEL_NOT_FOUND' },
  { body: { modelProfileKey: 'speech-revoked' }, status: 403, code: 'JM_AUTHORIZATION_REVOKED' },
  { body: { modelProfileKey: 'speech-disabled' }, status: 403, code: 'JM_MODEL_DISABLED' },
  { body: { modelProfileKey: 'speech-expired' }, status: 403, code: 'JM_AUTHORIZATION_EXPIRED' },
  {
    body: { modelProfileKey: 'speech-primary', modelParameters: { unknown: 1 } },
    status: 400,
    code: 'JM_MODEL_PARAMETERS_INVALID',
  },
  {
    body: { modelProfileKey: 'speech-primary', modelParameters: [] },
    status: 400,
    code: 'JM_MODEL_PARAMETERS_INVALID',
  },
  {
    body: { ...REVIEW_BODY, analysisProfileKey: 'speech-analysis-missing' },
    status: 404,
    code: 'JM_MODEL_NOT_FOUND',
  },
  {
    body: { ...REVIEW_BODY, analysisProfileKey: '../bad key' },
    status: 400,
    code: 'JM_REVIEW_OPTIONS_INVALID',
  },
  {
    body: { ...REVIEW_BODY, analysisProfileKey: 'speech-analysis-revoked' },
    status: 403,
    code: 'JM_AUTHORIZATION_REVOKED',
  },
  {
    body: { ...REVIEW_BODY, analysisProfileKey: 'speech-analysis-disabled' },
    status: 403,
    code: 'JM_MODEL_DISABLED',
  },
  {
    body: { ...REVIEW_BODY, analysisProfileKey: 'speech-analysis-expired' },
    status: 403,
    code: 'JM_AUTHORIZATION_EXPIRED',
  },
  {
    body: { ...REVIEW_BODY, ownerNamespace: 'ns_forged' },
    status: 400,
    code: 'INVALID_JM_INPUT',
  },
  {
    body: { ...REVIEW_BODY, noiseDb: -45, minDurationMs: 620 },
    status: 400,
    code: 'INVALID_JM_INPUT',
  },
  { body: [], status: 400, code: 'INVALID_JM_INPUT' },
  { body: 'review', status: 400, code: 'INVALID_JM_INPUT' },
] as const

function speechRequestCount(simulator: Mp005Simulator): number {
  return simulator.requests.filter((entry) => entry.path.startsWith('/v1/speech/')).length
}

async function assertInvalidUploadRequests(base: SegmentBase, uploads: string): Promise<void> {
  for (const [body, status, code] of [
    [{ fileName: '片段.txt', contentType: 'video/mp4', byteSize: 10 }, 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [{ fileName: '片段.mp4', contentType: 'audio/mpeg', byteSize: 10 }, 400, 'JM_UPLOAD_FORMAT_UNSUPPORTED'],
    [{ fileName: '片段.mp4', contentType: 'video/mp4', byteSize: 0 }, 400, 'INVALID_JM_INPUT'],
    [
      { fileName: '片段.mp4', contentType: 'video/mp4', byteSize: 2 * 1024 * 1024 * 1024 + 1 },
      413,
      'JM_UPLOAD_TOO_LARGE',
    ],
    [
      { fileName: '片段.mp4', contentType: 'video/mp4', byteSize: 10, workspaceId: 'ws-forged' },
      400,
      'INVALID_JM_INPUT',
    ],
  ] as const) {
    assertJmError(await ctxRequest(base, 'POST', uploads, body), base.group, status, code)
  }
}

async function assertPrerequisiteErrors(base: SegmentBase, root: string): Promise<void> {
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/abc/uploads`, {
      fileName: '片段.mp4',
      contentType: 'video/mp4',
      byteSize: 10,
    }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/9/uploads`, {
      fileName: '片段.mp4',
      contentType: 'video/mp4',
      byteSize: 10,
    }),
    base.group,
    404,
    'JM_SEGMENT_NOT_FOUND',
  )
  assertJmError(await reviewSegment(base, 9), base.group, 404, 'JM_SEGMENT_NOT_FOUND')
  assertJmError(await reviewSegment(base, 0), base.group, 404, 'JM_SEGMENT_VERSION_NOT_FOUND')
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/confirm`, { confirmed: true, versionId: 'jmv_missing' }),
    base.group,
    404,
    'JM_SEGMENT_VERSION_NOT_FOUND',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/read-grants`, { purpose: 'preview' }),
    base.group,
    404,
    'JM_SEGMENT_VERSION_NOT_FOUND',
  )
  assertJmError(await gateSegment(base), base.group, 409, 'JM_SEGMENT_REVIEW_REQUIRED')
  const noVideoState = await readSegmentState(base)
  const segment = segmentOf(noVideoState)
  assert.equal(noVideoState.ready, false)
  assert.equal(segment.state, 'unreviewed')
  assert.equal(segment.activeVersionId, null)
}

async function assertInvalidReviewRequests(base: SegmentBase, simulator: Mp005Simulator): Promise<void> {
  await uploadSegment(base, 0, wavBytes(180, 2.4))
  const speechBefore = speechRequestCount(simulator)
  for (const entry of INVALID_REVIEW_BODIES) {
    assertJmError(await reviewSegment(base, 0, entry.body), base.group, entry.status, entry.code)
  }
  assert.equal(speechRequestCount(simulator), speechBefore)
  const unchanged = await readSegmentState(base)
  const segment = segmentOf(unchanged)
  assert.equal(segment.state, 'unreviewed')
  assert.equal(segment.latestReview, null)
}

async function assertUploadCompletionBoundaries(base: SegmentBase, root: string): Promise<void> {
  const upload = await startSegmentUpload(base, 0, wavBytes(180, 2.4))
  const uploadId = upload.uploadId
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/uploads/${uploadId}/complete`, {}),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/uploads/${uploadId}/grant`, { extra: 1 }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/uploads/not-an-upload/grant`, {}),
    base.group,
    404,
    'JM_UPLOAD_NOT_FOUND',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/uploads/not-an-upload/complete`, {
      sha256: 'a'.repeat(64),
    }),
    base.group,
    404,
    'JM_UPLOAD_NOT_FOUND',
  )
}

async function assertConfirmAndRestoreBoundaries(
  base: SegmentBase,
  root: string,
  simulator: Mp005Simulator,
): Promise<void> {
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  const { versionId } = reviewedOf(await reviewSegment(base, 0), 'passed').review
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/confirm`, { confirmed: false, versionId }),
    base.group,
    400,
    'JM_REVIEW_CONFIRM_REQUIRED',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/confirm`, {}),
    base.group,
    400,
    'JM_REVIEW_CONFIRM_REQUIRED',
  )
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/confirm`, { confirmed: true, versionId, actorId: 'u' }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  for (const body of [{}, { versionId: 'bad/key' }, { versionId: 'jmv_missing', extra: 1 }]) {
    assertJmError(
      await ctxRequest(base, 'POST', `${root}/0/restore`, body),
      base.group,
      400,
      'INVALID_JM_INPUT',
    )
  }
  assertJmError(
    await ctxRequest(base, 'POST', `${root}/0/restore`, { versionId: 'jmv_missing' }),
    base.group,
    404,
    'JM_SEGMENT_VERSION_NOT_FOUND',
  )
}

export async function runUploadAndOptionBoundaries(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-options', {
    segments: [{ text: LINE }],
  })
  const root = segmentPath(base.group, base.project.id, base.task.id)
  await assertInvalidUploadRequests(base, `${root}/0/uploads`)
  await assertPrerequisiteErrors(base, root)
  await assertInvalidReviewRequests(base, simulator)
  await assertUploadCompletionBoundaries(base, root)
  await assertConfirmAndRestoreBoundaries(base, root, simulator)
  resetReviewScenarios(simulator)
}

async function assertCrossProjectBoundaries(ctx: PermissionContext, base: SegmentBase): Promise<void> {
  const otherProject = await createNamedProject(ctx, base.group, '片段隔离项目')
  assertJmError(
    await ctxRequest(
      { ...base, project: otherProject },
      'GET',
      reviewsPath(base.group, otherProject.id, base.task.id),
    ),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  const foreign = await setupSegmentBase(ctx, base.platform, base.simulator, 'jm-segment-foreign', {
    segments: [{ text: LINE }],
  })
  assertJmError(
    await ctxRequest(
      { ...base, group: foreign.group },
      'GET',
      reviewsPath(foreign.group, base.project.id, base.task.id),
    ),
    foreign.group,
    403,
    'PROJECT_FORBIDDEN',
  )
  const icGroup = await createSyntheticGroup(ctx, 'jm-segment-ic', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, '片段 IC 项目')
  assertJmError(
    await jmSend(ctx, icGroup, 'GET', reviewsPath(icGroup, icProject.id, 'jmt_any')),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
}

async function createViewerAccount(ctx: PermissionContext, base: SegmentBase) {
  const viewer = await createActiveAccount(ctx, 'jm-segment-viewer@example.test', '片段只读成员')
  const invitationId = await inviteMember(
    ctx,
    base.group.account.cookie,
    base.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  return viewer
}

type ViewerAccount = Awaited<ReturnType<typeof createViewerAccount>>

async function viewerRequest(
  base: SegmentBase,
  viewer: ViewerAccount,
  request: { method: 'GET' | 'POST'; path: string; body?: unknown },
) {
  const response = await base.ctx.client.request(request.path, {
    method: request.method,
    cookie: viewer.cookie,
    ...(request.body === undefined ? {} : { body: request.body }),
  })
  assertJmSafe(response, base.group, [viewer.userId, viewer.email])
  return response
}

async function assertViewerReadOnly(
  base: SegmentBase,
  viewer: ViewerAccount,
  versionId: string,
): Promise<void> {
  const root = segmentPath(base.group, base.project.id, base.task.id)
  const viewerRead = await viewerRequest(base, viewer, {
    method: 'GET',
    path: reviewsPath(base.group, base.project.id, base.task.id),
  })
  assert.equal(viewerRead.status, 200, viewerRead.text)
  assert.equal((viewerRead.body as { status?: string }).status, 'ok')
  const viewerTask = await viewerRequest(base, viewer, {
    method: 'GET',
    path: `/v1/workbench/workspaces/${base.group.workspaceId}/workbenches/${base.group.workbench}/projects/${base.project.id}/jm/tasks/${base.task.id}`,
  })
  assert.equal(viewerTask.status, 200)
  const simulator = base.simulator
  const platform = base.platform
  const speechBefore = speechRequestCount(simulator)
  const holdsBefore = platform.holdEvents.length
  for (const [path, body] of [
    [`${root}/0/uploads`, { fileName: '片段.mp4', contentType: 'video/mp4', byteSize: 12 }],
    [`${root}/0/uploads/upl_any/grant`, {}],
    [`${root}/0/uploads/upl_any/complete`, { sha256: 'a'.repeat(64) }],
    [`${root}/0/review`, REVIEW_BODY],
    [`${root}/0/confirm`, { confirmed: true, versionId }],
    [`${root}/0/restore`, { versionId }],
  ] as const) {
    assertJmError(
      await viewerRequest(base, viewer, { method: 'POST', path, body }),
      base.group,
      403,
      'ROLE_FORBIDDEN',
    )
  }
  assert.equal(speechRequestCount(simulator), speechBefore)
  assert.equal(platform.holdEvents.length, holdsBefore)
  const viewerState = await readSegmentState(base)
  assert.equal(segmentOf(viewerState).state, 'unreviewed')
  const viewerGrant = await viewerRequest(base, viewer, {
    method: 'POST',
    path: `${root}/0/read-grants`,
    body: { purpose: 'preview' },
  })
  assert.equal(viewerGrant.status, 200, viewerGrant.text)
}

export async function runAccessScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-segment-access', {
    segments: [{ text: LINE }],
  })
  setReviewScenarios(simulator, LINE, { durationMs: 2400 })
  await uploadSegment(base, 0, wavBytes(180, 2.4))
  const versionId = segmentOf(await readSegmentState(base)).activeVersionId
  assert.ok(versionId)
  await assertCrossProjectBoundaries(ctx, base)
  const viewer = await createViewerAccount(ctx, base)
  await assertViewerReadOnly(base, viewer, versionId)
  resetReviewScenarios(simulator)
}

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
import { getTask, jmSend, taskOf } from './jm-http-flow.mts'
import {
  LINE,
  assertJmError,
  assertJmSafe,
  ctxRequest,
  fetchGrant,
  resetReviewScenarios,
  setupSegmentBase,
  type SegmentBase,
} from './jm-013-segment-review-fixtures.mts'
import {
  assertCompositionOutput,
  assertPolicy,
  assertStoredOutputFile,
} from './jm-014-composition-asserts.mts'
import {
  composeFinal,
  composeFinalOk,
  finalCompositionsPath,
  issueFinalGrant,
  paidModelCalls,
  parseFinalState,
  platformUploadCreates,
  readFinalState,
  taskVersionOf,
  uploadReviewedClip,
} from './jm-014-composition-fixtures.mts'
import { sha256Of, syntheticClip } from './jm-014-composition-media.mts'

async function createViewerAccount(ctx: PermissionContext, base: SegmentBase) {
  const viewer = await createActiveAccount(ctx, 'jm-final-viewer@example.test', '成片只读成员')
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
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
) {
  const response = await base.ctx.client.request(path, {
    method,
    cookie: viewer.cookie,
    ...(body === undefined ? {} : { body }),
  })
  assertJmSafe(response, base.group, [viewer.userId, viewer.email])
  return response
}

async function assertViewerReadOnly(
  base: SegmentBase,
  platform: AssetsPlatformStub,
  compositionId: string,
  expectedSha: string,
): Promise<void> {
  const viewer = await createViewerAccount(base.ctx, base)
  const statePath = finalCompositionsPath(base.group, base.project.id, base.task.id)
  const read = await viewerRequest(base, viewer, 'GET', statePath)
  assert.equal(read.status, 200, `只读成员读取成片状态异常: ${read.text}`)
  const state = parseFinalState(read.body)
  assertPolicy(state)
  assert.equal(state.compositions.length, 1)
  assert.equal(state.currentCompositionId, compositionId)
  const uploadsBefore = platformUploadCreates(platform)
  const version = await taskVersionOf(base)
  const denied = await viewerRequest(base, viewer, 'POST', statePath, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertJmError(denied, base.group, 403, 'ROLE_FORBIDDEN')
  const preserved = await viewerRequest(base, viewer, 'POST', statePath, {
    expectedVersion: version,
    licenseAuthorized: false,
    watermarkMode: 'preserve',
    materialAuthorized: true,
    watermarkErase: false,
  })
  assertJmError(preserved, base.group, 403, 'ROLE_FORBIDDEN')
  assert.equal(platformUploadCreates(platform), uploadsBefore)
  const grant = await viewerRequest(base, viewer, 'POST', `${statePath}/${compositionId}/read-grants`, {
    purpose: 'preview',
  })
  assert.equal(grant.status, 200, `只读成员预览授权异常: ${grant.text}`)
  const parsed = grant.body as { grant?: Parameters<typeof fetchGrant>[0] }
  assert.ok(parsed.grant)
  assert.equal(parsed.grant.purpose, 'preview')
  const fetched = await fetchGrant(parsed.grant)
  assert.equal(fetched.status, 200)
  assert.equal(sha256Of(fetched.bytes), expectedSha)
  const after = await readFinalState(base)
  assert.equal(after.compositions.length, 1)
  assert.equal(after.ready, true)
}

async function assertCrossScopeBoundaries(
  ctx: PermissionContext,
  base: SegmentBase,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  const otherProject = await createNamedProject(ctx, base.group, '成片隔离项目')
  assertJmError(
    await ctxRequest(
      { ...base, project: otherProject },
      'GET',
      finalCompositionsPath(base.group, otherProject.id, base.task.id),
    ),
    base.group,
    404,
    'JM_TASK_NOT_FOUND',
  )
  const foreign = await setupSegmentBase(ctx, platform, simulator, 'jm-final-foreign', {
    segments: [{ text: LINE }],
  })
  assertJmError(
    await ctxRequest(
      { ...base, group: foreign.group },
      'GET',
      finalCompositionsPath(foreign.group, base.project.id, base.task.id),
    ),
    foreign.group,
    403,
    'PROJECT_FORBIDDEN',
  )
  const icGroup = await createSyntheticGroup(ctx, 'jm-final-ic', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, '成片 IC 项目')
  assertJmError(
    await jmSend(ctx, icGroup, 'GET', finalCompositionsPath(icGroup, icProject.id, 'jmt_any')),
    icGroup,
    403,
    'JM_WORKBENCH_FORBIDDEN',
  )
}

export async function runAccessScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  simulator: Mp005Simulator,
): Promise<void> {
  resetReviewScenarios(simulator)
  const base = await setupSegmentBase(ctx, platform, simulator, 'jm-final-access', {
    segments: [{ text: LINE }],
  })
  const red4 = syntheticClip({ color: 'red', seconds: 4 })
  await uploadReviewedClip(base, 0, red4, '首段4秒红.mp4')
  const version = await taskVersionOf(base)
  const first = await composeFinalOk(base, {
    expectedVersion: version,
    licenseAuthorized: true,
    watermarkErase: false,
  })
  assertCompositionOutput(first.composition, {
    taskId: base.task.id,
    versionNumber: 1,
    durationSeconds: 4,
    frameCount: 96,
    durations: [4],
    versionNumbers: [1],
  })
  await assertStoredOutputFile(base, first.composition, {
    durationSeconds: 4,
    colors: [{ atSeconds: 0.5, color: 'red' }],
  })
  const grant = await issueFinalGrant(base, first.composition.compositionId, 'preview')
  assert.equal(grant.purpose, 'preview')
  await assertViewerReadOnly(base, platform, first.composition.compositionId, first.composition.output.sha256)
  await assertCrossScopeBoundaries(ctx, base, platform, simulator)
  const task = taskOf(await getTask(ctx, base.group, base.project.id, base.task.id), 200)
  assert.equal(task.spent, 0)
  assert.equal(paidModelCalls(base), 0)
  const uploadsBefore = platformUploadCreates(platform)
  assertJmError(
    await composeFinal(base, {
      expectedVersion: await taskVersionOf(base),
      licenseAuthorized: false,
    }),
    base.group,
    403,
    'JM_WATERMARK_LICENSE_REQUIRED',
  )
  assert.equal(platformUploadCreates(platform), uploadsBefore)
}

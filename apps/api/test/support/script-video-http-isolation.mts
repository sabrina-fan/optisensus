import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import {
  addScriptVideoMember,
  bodyOf,
  errorOf,
  SCRIPTS_TWO,
  scriptVideoRequest,
  twoRowSettings,
  type ExampleDetail,
  type ScriptDetail,
  type ScriptVideoTarget,
} from './script-video-http-flow.mts'

async function assertMemberReadOnly(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  memberCookie: string,
): Promise<void> {
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', `/${copyId}`, undefined, memberCookie),
    404,
    'SCRIPT_VIDEO_COPY_NOT_FOUND',
  )
  errorOf(
    await scriptVideoRequest(
      ctx,
      target,
      'PATCH',
      `/${copyId}`,
      { expectedVersion: 2, name: '越权改名' },
      memberCookie,
    ),
    404,
    'SCRIPT_VIDEO_COPY_NOT_FOUND',
  )
  const memberList = bodyOf<{ copies: unknown[] }>(
    await scriptVideoRequest(ctx, target, 'GET', '', undefined, memberCookie),
    200,
  )
  assert.equal(memberList.copies.length, 0)
}

async function createMemberCopy(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  memberCookie: string,
): Promise<ScriptDetail> {
  const memberCopy = bodyOf<ScriptDetail>(
    await scriptVideoRequest(
      ctx,
      target,
      'POST',
      '',
      { requestKey: 'copy-member-1', name: '成员自己的副本', sourceExampleId: 'pet-four-scripts' },
      memberCookie,
    ),
    201,
  )
  const memberEdited = bodyOf<ScriptDetail>(
    await scriptVideoRequest(
      ctx,
      target,
      'PATCH',
      `/${memberCopy.copy.copyId}`,
      {
        expectedVersion: 1,
        scriptsText: '场景：成员独有\n竖屏 6 秒\n只有成员能看到的副本文案。',
        rowSettings: [{ ratio: '9:16', seconds: 6 }],
      },
      memberCookie,
    ),
    200,
  )
  assert.equal(memberEdited.copy.latestVersion, 2)
  return memberCopy
}

async function assertOwnerIsolation(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
  memberCopy: ScriptDetail,
): Promise<void> {
  const ownerView = bodyOf<ScriptDetail>(await scriptVideoRequest(ctx, target, 'GET', `/${copyId}`), 200)
  assert.equal(ownerView.copy.name, '修改版')
  assert.equal(ownerView.copy.latestVersion, 2)
  assert.ok(ownerView.scriptsText.includes('场景：客厅遛狗'))
  errorOf(
    await scriptVideoRequest(ctx, target, 'GET', `/${memberCopy.copy.copyId}`),
    404,
    'SCRIPT_VIDEO_COPY_NOT_FOUND',
  )
  const ownerList = bodyOf<{ copies: { copyId: string }[] }>(
    await scriptVideoRequest(ctx, target, 'GET'),
    200,
  )
  assert.deepEqual(
    ownerList.copies.map((copy) => copy.copyId),
    [copyId],
  )
}

async function assertProjectScope(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  copyId: string,
): Promise<void> {
  const otherProject = await createNamedProject(ctx, target.group, '同一用户另一工程')
  const crossProject = { group: target.group, project: otherProject }
  errorOf(
    await scriptVideoRequest(ctx, crossProject, 'GET', `/${copyId}`),
    404,
    'SCRIPT_VIDEO_COPY_NOT_FOUND',
  )
  const crossList = bodyOf<{ copies: unknown[] }>(await scriptVideoRequest(ctx, crossProject, 'GET'), 200)
  assert.equal(crossList.copies.length, 0)
}

async function assertViewerPolicy(ctx: PermissionContext, target: ScriptVideoTarget): Promise<void> {
  const viewerCookie = await addScriptVideoMember(ctx, target, 'viewer', 'viewer')
  assert.equal(
    (await scriptVideoRequest(ctx, target, 'GET', '/examples', undefined, viewerCookie)).status,
    200,
  )
  assert.equal(
    (
      await scriptVideoRequest(
        ctx,
        target,
        'POST',
        '/preview',
        { scriptsText: SCRIPTS_TWO, rowSettings: twoRowSettings() },
        viewerCookie,
      )
    ).status,
    200,
  )
  assert.equal((await scriptVideoRequest(ctx, target, 'GET', '', undefined, viewerCookie)).status, 200)
  errorOf(
    await scriptVideoRequest(
      ctx,
      target,
      'POST',
      '',
      { requestKey: 'viewer-copy', name: '只读创建', scriptsText: SCRIPTS_TWO },
      viewerCookie,
    ),
    403,
    'ROLE_FORBIDDEN',
  )
}

async function assertCrossWorkbench(ctx: PermissionContext, target: ScriptVideoTarget): Promise<void> {
  const cyGroup = await createSyntheticGroup(ctx, 'sv-cy-cross', 'cy')
  const cyProject = await createNamedProject(ctx, cyGroup, '跨工作台脚本')
  errorOf(
    await scriptVideoRequest(
      ctx,
      { group: cyGroup, project: cyProject },
      'GET',
      '/examples',
      undefined,
      cyGroup.account.cookie,
      'cy',
    ),
    403,
    'SCRIPT_VIDEO_WORKBENCH_FORBIDDEN',
  )
  const example = bodyOf<{ example: ExampleDetail }>(
    await scriptVideoRequest(ctx, target, 'GET', '/examples/pet-four-scripts'),
    200,
  ).example
  assert.equal(example.preview.nodeCount, 12)
  assert.equal(example.preview.edgeCount, 8)
}

export async function assertIsolation(
  ctx: PermissionContext,
  target: ScriptVideoTarget,
  edited: ScriptDetail,
): Promise<void> {
  const memberCookie = await addScriptVideoMember(ctx, target, 'member', 'member')
  const copyId = edited.copy.copyId
  await assertMemberReadOnly(ctx, target, copyId, memberCookie)
  const memberCopy = await createMemberCopy(ctx, target, memberCookie)
  await assertOwnerIsolation(ctx, target, copyId, memberCopy)
  await assertProjectScope(ctx, target, copyId)
  await assertViewerPolicy(ctx, target)
  await assertCrossWorkbench(ctx, target)
}

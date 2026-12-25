import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { editRequest, type EditApprovalTarget } from './edit-approval-http-flow.mts'

export type RevTarget = EditApprovalTarget

export function revPath(
  group: { workspaceId: string; workbench: string },
  projectId: string,
  editId: string,
  suffix: string,
): string {
  return `/v1/workbench/workspaces/${group.workspaceId}/workbenches/${group.workbench}/projects/${projectId}/edits/${editId}${suffix}`
}

export function revReq(
  ctx: PermissionContext,
  target: {
    group: { workspaceId: string; workbench: string; account: { cookie: string } }
    project: { id: string }
  },
  editId: string,
  suffix: string,
  options: { method?: string; body?: unknown; cookie?: string | null } = {},
): Promise<ApiResponse> {
  const cookie = options.cookie === undefined ? target.group.account.cookie : options.cookie
  return ctx.client.request(revPath(target.group, target.project.id, editId, suffix), {
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(cookie === null ? {} : { cookie }),
    ...(options.body === undefined ? {} : { body: options.body }),
  })
}

export function seedPatchProfiles(simulator: Mp005Simulator, namespace: string): void {
  for (const [profileKey, modelId] of [
    ['recipe-patch-default', 'vendor-recipe-patch-v1'],
    ['recipe-patch-shell', 'vendor-recipe-patch-shell-v1'],
    ['recipe-patch-bad-op', 'vendor-recipe-patch-bad-op-v1'],
  ] as const) {
    seedLProfile(simulator, namespace, {
      profileKey,
      modelId,
      purpose: 'recipe.patch',
      parameters: {},
      capabilities: ['recipe.patch'],
    })
  }
}

export async function runAuthzIsolationChecks(
  ctx: PermissionContext,
  target: RevTarget,
  editId: string,
): Promise<void> {
  assert.equal((await revReq(ctx, target, editId, '/revisions', { cookie: null })).status, 401)
  const viewer = await createActiveAccount(ctx, 'cy007-viewer@example.test', 'CY-007 只读成员')
  const inviteId = await inviteMember(
    ctx,
    target.group.account.cookie,
    target.group.workspaceId,
    'cy007-viewer@example.test',
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, inviteId)
  assert.equal((await revReq(ctx, target, editId, '/revisions', { cookie: viewer.cookie })).status, 200)
  assert.equal(
    (
      await revReq(ctx, target, editId, '/revisions/undo', {
        method: 'POST',
        cookie: viewer.cookie,
        body: { expectedRevision: 4, expectedFlowVersion: 6, reason: '越权撤销' },
      })
    ).status,
    403,
  )
  const otherProject = await createNamedProject(ctx, target.group, '他项目')
  assert.equal(
    (await revReq(ctx, { group: target.group, project: otherProject }, editId, '/revisions')).status,
    404,
  )
  const icGroup = await createSyntheticGroup(ctx, 'cy007-ic', 'ic')
  const icProject = await createNamedProject(ctx, icGroup, '画布项目')
  assert.equal((await revReq(ctx, { group: icGroup, project: icProject }, editId, '/revisions')).status, 403)
  assert.equal((await editRequest(ctx, target, `/${editId}`)).status, 200)
}

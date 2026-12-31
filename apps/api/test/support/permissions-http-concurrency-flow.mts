import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import {
  assertRoleForbidden,
  assertWorkbenchForbidden,
  projectsPath,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'

type RoleState = {
  workbenches: {
    workbench: string
    entitlementId: string
    members: { userId: string; role: string }[]
  }[]
}

async function roleState(ctx: PermissionContext, cookie: string, workspaceId: string): Promise<RoleState> {
  const response = await ctx.client.request(`/v1/workspaces/${workspaceId}/roles`, { cookie })
  assert.equal(response.status, 200, response.text)
  return response.body as RoleState
}

function assign(
  ctx: PermissionContext,
  cookie: string,
  input: {
    workspaceId: string
    entitlementId: string
    userId: string
    role: 'admin' | 'member' | 'viewer' | null
  },
): Promise<ApiResponse> {
  return ctx.client.request(`/v1/workspaces/${input.workspaceId}/roles/assign`, {
    method: 'POST',
    cookie,
    body: { workbench: 'ic', entitlementId: input.entitlementId, userId: input.userId, role: input.role },
  })
}

type ChangeOrder = 'viewer-first' | 'revoke-first' | 'concurrent'

// 撤权回执中的旧角色标明两次写入的实际顺序，不能用 HTTP 返回先后判断。
function verifyReceipts(order: ChangeOrder, userId: string, viewer: ApiResponse, revoked: ApiResponse) {
  assert.equal(revoked.status, 200, revoked.text)
  const receipt = revoked.body as { before: string; role: string | null; targetUserId: string }
  assert.equal(receipt.targetUserId, userId)
  assert.equal(receipt.role, null)
  if (order === 'viewer-first') assert.equal(receipt.before, 'viewer')
  if (order === 'revoke-first') assert.equal(receipt.before, 'member')
  if (receipt.before === 'viewer') {
    assert.deepEqual([viewer.status, revoked.status], [200, 200])
    const update = viewer.body as { before: string; role: string; targetUserId: string }
    assert.equal(update.before, 'member')
    assert.equal(update.role, 'viewer')
    assert.equal(update.targetUserId, userId)
  } else {
    assert.equal(receipt.before, 'member')
    assertRoleForbidden(viewer)
  }
}

async function raceAssignments(
  change: (role: 'viewer' | null) => Promise<ApiResponse>,
  order: ChangeOrder,
): Promise<[ApiResponse, ApiResponse]> {
  if (order === 'viewer-first') return [await change('viewer'), await change(null)]
  if (order === 'revoke-first') {
    const revoked = await change(null)
    return [await change('viewer'), revoked]
  }
  return Promise.all([change('viewer'), change(null)])
}

export async function verifyConcurrentMembershipSafety(ctx: PermissionContext): Promise<void> {
  const ownerA = await createActiveAccount(ctx, 'perm-owner-a@example.test', '合成工作台管理员甲')
  const ownerB = await createActiveAccount(ctx, 'perm-owner-b@example.test', '合成并发成员乙')
  const workspaceId = await createWorkspace(ctx, '并发事务空间', ownerA.email)
  await grantEntitlement(ctx, ownerA.cookie, workspaceId, 'ic')
  const initial = await roleState(ctx, ownerA.cookie, workspaceId)
  const opening = initial.workbenches.find((entry) => entry.workbench === 'ic')
  assert.ok(opening)
  const target = (userId: string, role: 'viewer' | null) => ({
    workspaceId,
    entitlementId: opening.entitlementId,
    userId,
    role,
  })

  const change = (role: 'viewer' | null) => assign(ctx, ownerA.cookie, target(ownerB.userId, role))
  for (const order of ['viewer-first', 'revoke-first', 'concurrent'] as const) {
    await inviteMember(ctx, ownerA.cookie, workspaceId, ownerB.email, 'member')
    const [viewer, revoked] = await raceAssignments(change, order)
    verifyReceipts(order, ownerB.userId, viewer, revoked)
    const after = await roleState(ctx, ownerA.cookie, workspaceId)
    for (const entry of after.workbenches) {
      assert.equal(new Set(entry.members.map((member) => member.userId)).size, entry.members.length)
      assert.ok(!entry.members.some((member) => member.userId === ownerB.userId))
    }
    assertWorkbenchForbidden(
      await ctx.client.request(projectsPath(workspaceId, 'ic'), { cookie: ownerB.cookie }),
    )
  }

  const selfDemote = await Promise.all([
    assign(ctx, ownerA.cookie, target(ownerA.userId, 'viewer')),
    assign(ctx, ownerA.cookie, target(ownerA.userId, null)),
  ])
  for (const response of selfDemote) {
    assert.equal(response.status, 403)
    assert.equal((response.body as { code?: string }).code, 'ROLE_FORBIDDEN')
  }

  const legacyInvitations = await ctx.client.request('/v1/invitations', { cookie: ownerA.cookie })
  assert.equal(legacyInvitations.status, 404)
  const legacyMembers = await ctx.client.request(`/v1/workspaces/${workspaceId}/members/${ownerB.userId}`, {
    method: 'PATCH',
    cookie: ownerA.cookie,
    body: { role: 'member' },
  })
  assert.equal(legacyMembers.status, 404)
}

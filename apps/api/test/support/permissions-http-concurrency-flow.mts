import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import {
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

export async function verifyConcurrentMembershipSafety(ctx: PermissionContext): Promise<void> {
  const ownerA = await createActiveAccount(ctx, 'perm-owner-a@example.test', '合成工作台管理员甲')
  const ownerB = await createActiveAccount(ctx, 'perm-owner-b@example.test', '合成并发成员乙')
  const workspaceId = await createWorkspace(ctx, '并发事务空间', ownerA.email)
  await grantEntitlement(ctx, ownerA.cookie, workspaceId, 'ic')
  await inviteMember(ctx, ownerA.cookie, workspaceId, ownerB.email, 'member')
  const initial = await roleState(ctx, ownerA.cookie, workspaceId)
  const opening = initial.workbenches.find((entry) => entry.workbench === 'ic')
  assert.ok(opening)
  const target = (userId: string, role: 'viewer' | null) => ({
    workspaceId,
    entitlementId: opening.entitlementId,
    userId,
    role,
  })

  const results = await Promise.all([
    assign(ctx, ownerA.cookie, target(ownerB.userId, 'viewer')),
    assign(ctx, ownerA.cookie, target(ownerB.userId, null)),
  ])
  assert.deepEqual(
    results.map((response) => response.status),
    [200, 200],
  )
  const after = await roleState(ctx, ownerA.cookie, workspaceId)
  const targetMembers = after.workbenches
    .flatMap((entry) => entry.members)
    .filter((member) => member.userId === ownerB.userId)
  assert.ok(targetMembers.length <= 1)
  for (const entry of after.workbenches) {
    assert.equal(new Set(entry.members.map((member) => member.userId)).size, entry.members.length)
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

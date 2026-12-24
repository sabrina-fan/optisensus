import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'

type MemberView = { userId: string; role: string }

function roleChange(
  ctx: PermissionContext,
  cookie: string,
  workspaceId: string,
  targetUserId: string,
): Promise<ApiResponse> {
  return ctx.client.request(`/v1/workspaces/${workspaceId}/members/${targetUserId}`, {
    method: 'PATCH',
    cookie,
    body: { role: 'member' },
  })
}

async function verifyConcurrentOwnerDemotion(
  ctx: PermissionContext,
  workspaceId: string,
  ownerA: { cookie: string; userId: string },
  ownerB: { cookie: string; userId: string },
): Promise<string> {
  const results = await Promise.all([
    roleChange(ctx, ownerA.cookie, workspaceId, ownerB.userId),
    roleChange(ctx, ownerB.cookie, workspaceId, ownerA.userId),
  ])
  const statuses = results.map((response) => response.status).sort((left, right) => left - right)
  assert.deepEqual(statuses, [200, 403])
  const winnerCookie = results[0]!.status === 200 ? ownerA.cookie : ownerB.cookie
  const detail = await ctx.client.request(`/v1/workspaces/${workspaceId}`, {
    cookie: winnerCookie,
  })
  assert.equal(detail.status, 200)
  const members = (detail.body as { members: MemberView[] }).members
  assert.equal(members.filter((member) => member.role === 'owner').length, 1)
  return winnerCookie
}

async function verifyLastOwnerRemovalBlocked(
  ctx: PermissionContext,
  workspaceId: string,
  owner: { cookie: string; userId: string },
): Promise<void> {
  const demote = await roleChange(ctx, owner.cookie, workspaceId, owner.userId)
  assert.equal(demote.status, 409)
  assert.deepEqual(demote.body, {
    code: 'LAST_OWNER',
    message: '工作空间至少保留一名所有者',
  })
}

async function verifyConcurrentInvitationAcceptance(
  ctx: PermissionContext,
  workspaceId: string,
  ownerCookie: string,
): Promise<void> {
  const invitee = await createActiveAccount(ctx, 'perm-concurrent-invitee@example.test', '合成并发受邀成员')
  const invitationId = await inviteMember(ctx, ownerCookie, workspaceId, invitee.email, 'viewer')
  const results = await Promise.all([
    ctx.client.request(`/v1/invitations/${invitationId}/accept`, {
      method: 'POST',
      cookie: invitee.cookie,
    }),
    ctx.client.request(`/v1/invitations/${invitationId}/accept`, {
      method: 'POST',
      cookie: invitee.cookie,
    }),
  ])
  assert.deepEqual(
    results.map((response) => response.status).sort((left, right) => left - right),
    [200, 404],
  )
  const detail = await ctx.client.request(`/v1/workspaces/${workspaceId}`, {
    cookie: ownerCookie,
  })
  const members = (detail.body as { members: MemberView[] }).members
  assert.equal(members.filter((member) => member.userId === invitee.userId).length, 1)
}

export async function verifyConcurrentMembershipSafety(ctx: PermissionContext): Promise<void> {
  const ownerA = await createActiveAccount(ctx, 'perm-owner-a@example.test', '合成所有者甲')
  const ownerB = await createActiveAccount(ctx, 'perm-owner-b@example.test', '合成所有者乙')
  const workspaceName = '并发事务空间'
  const workspaceId = await createWorkspace(ctx, workspaceName, ownerA.email)
  const invitationId = await inviteMember(ctx, ownerA.cookie, workspaceId, ownerB.email, 'owner')
  await acceptInvitation(ctx, ownerB.cookie, invitationId)
  const winnerCookie = await verifyConcurrentOwnerDemotion(ctx, workspaceId, ownerA, ownerB)
  const winner = winnerCookie === ownerA.cookie ? ownerA : ownerB
  await verifyLastOwnerRemovalBlocked(ctx, workspaceId, winner)
  await verifyConcurrentInvitationAcceptance(ctx, workspaceId, winnerCookie)
}

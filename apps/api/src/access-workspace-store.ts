import type { BusinessModels } from '@optisensus/database'
import type { WorkspaceRole } from './access-policy.js'
import {
  membershipView,
  str,
  workspaceView,
  type MembershipRecord,
  type WorkspaceRecord,
  type WorkspaceSummary,
} from './access-records.js'

export async function workspacesForUser(
  businessClient: BusinessModels,
  userId: string,
): Promise<WorkspaceSummary[]> {
  const memberships = await businessClient.membership.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
  })
  if (memberships.length === 0) return []
  const ids = memberships.map((row) => str(row, 'workspaceId'))
  const workspaces = await businessClient.workspace.findMany({ where: { id: { in: ids } } })
  const names = new Map(workspaces.map((row) => [str(row, 'id'), str(row, 'name')]))
  const result: WorkspaceSummary[] = []
  for (const row of memberships) {
    const membership = membershipView(row)
    const name = names.get(membership.workspaceId)
    if (name !== undefined) {
      result.push({ id: membership.workspaceId, name, role: membership.role })
    }
  }
  return result
}

export async function workspaceById(
  businessClient: BusinessModels,
  workspaceId: string,
): Promise<WorkspaceRecord | null> {
  const row = await businessClient.workspace.findUnique({ where: { id: workspaceId } })
  return row ? workspaceView(row) : null
}

export async function membershipFor(
  businessClient: BusinessModels,
  workspaceId: string,
  userId: string,
): Promise<MembershipRecord | null> {
  const row = await businessClient.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  })
  return row ? membershipView(row) : null
}

export async function membershipsForWorkspace(
  businessClient: BusinessModels,
  workspaceId: string,
): Promise<MembershipRecord[]> {
  const rows = await businessClient.membership.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map(membershipView)
}

export async function createWorkspace(
  businessClient: BusinessModels,
  input: { id: string; name: string },
): Promise<WorkspaceRecord> {
  const row = await businessClient.workspace.create({ data: { id: input.id, name: input.name } })
  return workspaceView(row)
}

export async function createMembership(
  businessClient: BusinessModels,
  input: {
    id: string
    workspaceId: string
    userId: string
    role: WorkspaceRole
    grants?: import('./access-records.js').Grants
  },
): Promise<MembershipRecord> {
  const row = await businessClient.membership.create({
    data: {
      id: input.id,
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: input.role,
      ...(input.grants ? { workbenchRoles: input.grants } : {}),
    },
  })
  return membershipView(row)
}

export async function updateMembershipRole(
  businessClient: BusinessModels,
  workspaceId: string,
  userId: string,
  role: WorkspaceRole,
): Promise<MembershipRecord | null> {
  const updated = await businessClient.membership.updateMany({
    where: { workspaceId, userId },
    data: { role },
  })
  if (updated.count === 0) return null
  return membershipFor(businessClient, workspaceId, userId)
}

export async function deleteMembership(
  businessClient: BusinessModels,
  workspaceId: string,
  userId: string,
): Promise<boolean> {
  const result = await businessClient.membership.deleteMany({ where: { workspaceId, userId } })
  return result.count > 0
}

export async function updateWorkspaceName(
  businessClient: BusinessModels,
  workspaceId: string,
  name: string,
): Promise<WorkspaceRecord | null> {
  const updated = await businessClient.workspace.updateMany({
    where: { id: workspaceId },
    data: { name },
  })
  if (updated.count === 0) return null
  return workspaceById(businessClient, workspaceId)
}

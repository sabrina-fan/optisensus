import { CREATED_AT, INVITEE_EMAIL, UPDATED_AT } from './fixture-auth.mts'

type Row = Record<string, unknown>

export function assertLabel(label: string): void {
  if (!/^[a-z0-9]+$/.test(label)) throw new Error(`合成批次标签无效: ${label}`)
}

export function businessWorkspaceRows(
  label: string,
  workspaceName: string,
): { workspace: Row; membership: Row; invitation: Row } {
  const workspaceId = `workspace-${label}`
  const userId = `user-${label}`
  const workspace: Row = {
    id: workspaceId,
    name: workspaceName,
    scopedRoles: false,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const membership: Row = {
    id: `membership-${label}`,
    workspaceId,
    userId,
    role: 'owner',
    workbenchRoles: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const invitation: Row = {
    id: `business-invitation-${label}`,
    workspaceId,
    email: INVITEE_EMAIL,
    role: 'member',
    status: 'pending',
    invitedByUserId: userId,
    createdAt: CREATED_AT,
    acceptedAt: null,
    acceptedByUserId: null,
    revokedAt: null,
  }
  return { workspace, membership, invitation }
}

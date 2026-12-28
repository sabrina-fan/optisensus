import { CREATED_AT, UPDATED_AT } from './fixture-auth.mts'

type Row = Record<string, unknown>

export function assertLabel(label: string): void {
  if (!/^[a-z0-9]+$/.test(label)) throw new Error(`合成批次标签无效: ${label}`)
}

export function businessWorkspaceRows(
  label: string,
  workspaceName: string,
): { workspace: Row; membership: Row } {
  const workspaceId = `workspace-${label}`
  const userId = `user-${label}`
  const workspace: Row = {
    id: workspaceId,
    name: workspaceName,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  const membership: Row = {
    id: `membership-${label}`,
    workspaceId,
    userId,
    workbenchRoles: {
      [`entitlement-${label}-ic`]: 'admin',
      [`entitlement-${label}-cy`]: 'admin',
      [`entitlement-${label}-jm`]: 'admin',
    },
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
  }
  return { workspace, membership }
}

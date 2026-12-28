import {
  forOpening,
  type EntitlementRecord,
  type MembershipRecord,
  type ScopedMembership,
} from './access-records.js'
import { canWriteRole, WORKBENCH_LABELS } from './access-policy.js'
import type { AccessStore } from './access-store.js'
import type { IdentityService } from './identity.service.js'
import { AccessGuard } from './access-guard.js'

const workflowDefinitions = new Set([
  'create_workflow',
  'update_workflow',
  'list_workflows',
  'get_workflow',
  'list_workflow_samples',
])
const sharedWrites = new Set([
  'create_workflow',
  'update_workflow',
  'create_template',
  'update_template',
  'copy_template',
  'retire_template',
  'gallery_create_entry',
  'gallery_create_template',
  'gallery_update_template',
  'gallery_retire_template',
  'bind_image_workflow',
])

type Request = {
  action: string
  userId: string
  workspaceId: string
  cookieHeader: string | undefined
  platform: boolean
}

export async function scopeMember(
  identity: IdentityService,
  raw: MembershipRecord | null,
  opening: EntitlementRecord,
  request: Request,
): Promise<ScopedMembership | null> {
  const { action, workspaceId, userId, platform, cookieHeader } = request
  if (platform && workflowDefinitions.has(action)) {
    await identity.requirePlatformAdminSession(cookieHeader)
    return { id: 'platform', workspaceId, userId, grants: {}, role: 'admin' }
  }
  const member = forOpening(raw, opening)
  if (!member) return null
  if (sharedWrites.has(action))
    new AccessGuard().requireManager(member, action, { userId, workspaceId, workbench: opening.workbench })
  return member
}

export async function listAuthorizedWorkbenches(store: AccessStore, userId: string) {
  const memberships = await store.workspacesForUser(userId)
  const workspaces = []
  for (const summary of memberships) {
    const entitlements = await store.entitlementsForWorkspace(summary.id)
    const membership = await store.membershipFor(summary.id, userId)
    if (!membership) continue
    const workbenches = await listOpenings(store, membership, entitlements)
    if (!workbenches.length) continue
    workspaces.push({ id: summary.id, name: summary.name, workbenches })
  }
  return { status: 200, body: { status: 'ok', workspaces } }
}

async function listOpenings(
  store: AccessStore,
  membership: MembershipRecord,
  entitlements: EntitlementRecord[],
) {
  const workbenches = []
  for (const entitlement of entitlements) {
    const member = forOpening(membership, entitlement)
    if (!member) continue
    const canWrite = canWriteRole(member.role)
    const projects = await store.projectsFor(
      membership.workspaceId,
      entitlement.workbench,
      entitlement.ownerNamespace,
    )
    workbenches.push({
      workbench: entitlement.workbench,
      label: WORKBENCH_LABELS[entitlement.workbench],
      ...capabilities(member, entitlement),
      canWrite,
      projects: projects.map((project) => ({ ...project, canWrite })),
    })
  }
  return workbenches
}

export function capabilities(member: ScopedMembership, opening: EntitlementRecord) {
  return {
    role: member.role,
    entitlementId: opening.id,
    canConfigure: member.role === 'admin',
    canManageMembers: member.role === 'admin',
  }
}

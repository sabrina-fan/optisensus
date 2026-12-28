import { workspaceView } from './access-records.js'
import { icPromptOperations } from './ic-system-prompts.js'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  createEntitlement,
  deleteEntitlement,
  entitlementByNamespace,
  entitlementFor,
  entitlementsForWorkspace,
} from './access-entitlement-store.js'
import {
  createInvitation,
  invitationById,
  invitationOperations,
  markInvitationAccepted,
  pendingInvitation,
} from './access-invitation-store.js'
import { projectOperations, type ProjectRouteScope, type ProjectSummary } from './access-project-store.js'
import type { WorkbenchKind, WorkspaceRole } from './access-policy.js'
import {
  createMembership,
  createWorkspace,
  deleteMembership,
  membershipFor,
  membershipsForWorkspace,
  updateMembershipRole,
  updateWorkspaceName,
  workspaceById,
  workspacesForUser,
} from './access-workspace-store.js'
import type {
  AcceptInvitationResult,
  EntitlementRecord,
  InvitationRecord,
  MembershipRecord,
  WorkspaceRecord,
  WorkspaceSummary,
} from './access-records.js'

export type { EntitlementRecord, MembershipRecord, ProjectSummary, WorkspaceRecord }

export type WorkspaceTransaction = {
  setGrants(workspaceId: string, userId: string, grants: import('./access-records.js').Grants): Promise<void>
  activateRoles(workspaceId: string): Promise<void>
  pendingIds(workspaceId: string): Promise<string[]>
  workspaceById(workspaceId: string): Promise<WorkspaceRecord | null>
  membershipFor(workspaceId: string, userId: string): Promise<MembershipRecord | null>
  membershipsForWorkspace(workspaceId: string): Promise<MembershipRecord[]>
  entitlementsForWorkspace(workspaceId: string): Promise<EntitlementRecord[]>
  entitlementFor(workspaceId: string, workbench: string): Promise<EntitlementRecord | null>
  createMembership(input: {
    id: string
    workspaceId: string
    userId: string
    role: WorkspaceRole
    grants?: import('./access-records.js').Grants
  }): Promise<MembershipRecord>
  updateMembershipRole(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<MembershipRecord | null>
  deleteMembership(workspaceId: string, userId: string): Promise<boolean>
  updateWorkspaceName(workspaceId: string, name: string): Promise<WorkspaceRecord | null>
  createEntitlement(input: {
    id: string
    workspaceId: string
    ownerNamespace: string
    workbench: WorkbenchKind
  }): Promise<EntitlementRecord>
  deleteEntitlement(workspaceId: string, workbench: string): Promise<boolean>
  invitationById(invitationId: string): Promise<InvitationRecord | null>
  pendingInvitation(workspaceId: string, email: string): Promise<InvitationRecord | null>
  createInvitation(input: {
    id: string
    workspaceId: string
    email: string
    role: WorkspaceRole
    invitedByUserId: string
  }): Promise<InvitationRecord>
  markInvitationAccepted(invitationId: string, acceptedByUserId: string): Promise<boolean>
}

type WorkspaceTransactionResult<T> = { locked: true; value: T } | { locked: false }

export type AccessStore = WorkspaceTransaction & {
  createScopedWorkspace(id: string, name: string): Promise<void>
  roleSpaces(): Promise<WorkspaceRecord[]>
  icSystemPrompts: ReturnType<typeof icPromptOperations>
  workspacesForUser(userId: string): Promise<WorkspaceSummary[]>
  entitlementByNamespace(ownerNamespace: string): Promise<EntitlementRecord | null>
  createWorkspaceWithOwner(input: {
    workspace: { id: string; name: string }
    membership: { id: string; workspaceId: string; userId: string; role: WorkspaceRole }
  }): Promise<{ workspace: WorkspaceRecord; membership: MembershipRecord }>
  pendingInvitationsForEmail(email: string): Promise<InvitationRecord[]>
  acceptPendingInvitation(input: {
    invitationId: string
    userId: string
    normalizedEmail: string
    membershipId: string
  }): Promise<AcceptInvitationResult>
  runWorkspaceTransaction<T>(
    workspaceId: string,
    action: (transactionClient: WorkspaceTransaction) => Promise<T>,
  ): Promise<WorkspaceTransactionResult<T>>
  projectsFor(workspaceId: string, workbench: string, ownerNamespace: string): Promise<ProjectSummary[]>
  projectFor(
    workspaceId: string,
    workbench: string,
    ownerNamespace: string,
    projectId: string,
  ): Promise<ProjectSummary | null>
  projectRouteScope(
    workspaceId: string,
    workbench: string,
    projectId: string,
  ): Promise<ProjectRouteScope | null>
  createProject(input: {
    id: string
    workspaceId: string
    workbench: string
    ownerNamespace: string
    name: string
  }): Promise<ProjectSummary>
  updateProjectName(
    workspaceId: string,
    workbench: string,
    ownerNamespace: string,
    projectId: string,
    name: string,
  ): Promise<ProjectSummary | null>
  deleteProject(
    workspaceId: string,
    workbench: string,
    ownerNamespace: string,
    projectId: string,
  ): Promise<boolean>
  modelSelectionsFor(workspaceId: string, ownerNamespace: string): Promise<Record<string, unknown>[]>
  upsertModelSelection(input: {
    id: string
    workspaceId: string
    ownerNamespace: string
    workbench: string
    purpose: string
    profileKey: string
    defaultParametersJson: string
    updatedByUserId: string
    now: Date
  }): Promise<Record<string, unknown>>
  deleteModelSelection(workspaceId: string, ownerNamespace: string, purpose: string): Promise<number>
  disconnect(): Promise<void>
}

function workspaceTransaction(businessClient: BusinessModels): WorkspaceTransaction {
  return {
    async setGrants(workspaceId, userId, grants) {
      await businessClient.membership.update({
        where: { workspaceId_userId: { workspaceId, userId } },
        data: { role: 'viewer', workbenchRoles: grants },
      })
    },
    async activateRoles(workspaceId) {
      await businessClient.workspace.update({ where: { id: workspaceId }, data: { scopedRoles: true } })
      await businessClient.invitation.updateMany({
        where: { workspaceId, status: 'pending' },
        data: { status: 'revoked', revokedAt: new Date() },
      })
    },
    async pendingIds(workspaceId) {
      const rows = await businessClient.invitation.findMany({
        where: { workspaceId, status: 'pending' },
        orderBy: { id: 'asc' },
      })
      return rows.map((row) => String(row.id))
    },
    workspaceById: (workspaceId) => workspaceById(businessClient, workspaceId),
    membershipFor: (workspaceId, userId) => membershipFor(businessClient, workspaceId, userId),
    membershipsForWorkspace: (workspaceId) => membershipsForWorkspace(businessClient, workspaceId),
    entitlementsForWorkspace: (workspaceId) => entitlementsForWorkspace(businessClient, workspaceId),
    entitlementFor: (workspaceId, workbench) => entitlementFor(businessClient, workspaceId, workbench),
    createMembership: (input) => createMembership(businessClient, input),
    updateMembershipRole: (workspaceId, userId, role) =>
      updateMembershipRole(businessClient, workspaceId, userId, role),
    deleteMembership: (workspaceId, userId) => deleteMembership(businessClient, workspaceId, userId),
    updateWorkspaceName: (workspaceId, name) => updateWorkspaceName(businessClient, workspaceId, name),
    createEntitlement: (input) => createEntitlement(businessClient, input),
    deleteEntitlement: (workspaceId, workbench) => deleteEntitlement(businessClient, workspaceId, workbench),
    invitationById: (invitationId) => invitationById(businessClient, invitationId),
    pendingInvitation: (workspaceId, email) => pendingInvitation(businessClient, workspaceId, email),
    createInvitation: (input) => createInvitation(businessClient, input),
    markInvitationAccepted: (invitationId, acceptedByUserId) =>
      markInvitationAccepted(businessClient, invitationId, acceptedByUserId),
  }
}

function workspaceOperations(businessClient: ConnectedBusinessClient) {
  return {
    workspacesForUser: (userId: string) => workspacesForUser(businessClient, userId),
    ...workspaceTransaction(businessClient),
    async createWorkspaceWithOwner(input: {
      workspace: { id: string; name: string }
      membership: { id: string; workspaceId: string; userId: string; role: WorkspaceRole }
    }) {
      return businessClient.$transaction(async (transactionClient) => {
        const workspace = await createWorkspace(transactionClient, input.workspace)
        const membership = await createMembership(transactionClient, input.membership)
        return { workspace, membership }
      })
    },
    runWorkspaceTransaction: async <T>(
      workspaceId: string,
      action: (transactionClient: WorkspaceTransaction) => Promise<T>,
    ): Promise<WorkspaceTransactionResult<T>> =>
      businessClient.$transaction(async (transactionClient) => {
        const locked = await transactionClient.workspace.updateMany({
          where: { id: workspaceId },
          data: { updatedAt: new Date() },
        })
        if (locked.count === 0) return { locked: false as const }
        return {
          locked: true as const,
          value: await action(workspaceTransaction(transactionClient)),
        }
      }),
  }
}

function entitlementOperations(businessClient: ConnectedBusinessClient) {
  return {
    entitlementsForWorkspace: (workspaceId: string) => entitlementsForWorkspace(businessClient, workspaceId),
    entitlementFor: (workspaceId: string, workbench: string) =>
      entitlementFor(businessClient, workspaceId, workbench),
    entitlementByNamespace: (ownerNamespace: string) =>
      entitlementByNamespace(businessClient, ownerNamespace),
    createEntitlement: (input: {
      id: string
      workspaceId: string
      ownerNamespace: string
      workbench: WorkbenchKind
    }) => createEntitlement(businessClient, input),
    deleteEntitlement: (workspaceId: string, workbench: string) =>
      deleteEntitlement(businessClient, workspaceId, workbench),
  }
}

function modelSelectionOperations(businessClient: ConnectedBusinessClient) {
  return {
    modelSelectionsFor: (workspaceId: string, ownerNamespace: string) =>
      businessClient.workbenchModelSelection.findMany({
        where: { workspaceId, ownerNamespace },
        orderBy: { purpose: 'asc' },
      }),
    async upsertModelSelection(input: {
      id: string
      workspaceId: string
      ownerNamespace: string
      workbench: string
      purpose: string
      profileKey: string
      defaultParametersJson: string
      updatedByUserId: string
      now: Date
    }) {
      const existing = await businessClient.workbenchModelSelection.findFirst({
        where: {
          workspaceId: input.workspaceId,
          ownerNamespace: input.ownerNamespace,
          purpose: input.purpose,
        },
      })
      if (existing) {
        return businessClient.workbenchModelSelection.update({
          where: { id: String(existing.id) },
          data: {
            profileKey: input.profileKey,
            defaultParametersJson: input.defaultParametersJson,
            updatedByUserId: input.updatedByUserId,
            updatedAt: input.now,
          },
        })
      }
      return businessClient.workbenchModelSelection.create({
        data: {
          id: input.id,
          workspaceId: input.workspaceId,
          ownerNamespace: input.ownerNamespace,
          workbench: input.workbench,
          purpose: input.purpose,
          profileKey: input.profileKey,
          defaultParametersJson: input.defaultParametersJson,
          updatedByUserId: input.updatedByUserId,
          createdAt: input.now,
          updatedAt: input.now,
        },
      })
    },
    async deleteModelSelection(workspaceId: string, ownerNamespace: string, purpose: string) {
      const result = await businessClient.workbenchModelSelection.deleteMany({
        where: { workspaceId, ownerNamespace, purpose },
      })
      return result.count
    },
  }
}

export async function connectAccessStore(identityUrl: string, projectUrl: string): Promise<AccessStore> {
  const identityClient = await connectGeneratedClient('business', identityUrl)
  let projectClient: ConnectedBusinessClient
  try {
    projectClient = await connectGeneratedClient('business', projectUrl)
  } catch (error) {
    await identityClient.$disconnect().catch(() => undefined)
    throw error
  }
  return {
    ...workspaceOperations(identityClient),
    async createScopedWorkspace(id, name) {
      await identityClient.workspace.create({ data: { id, name, scopedRoles: true } })
    },
    async roleSpaces() {
      return (await identityClient.workspace.findMany({ orderBy: { id: 'asc' } })).map(workspaceView)
    },
    ...entitlementOperations(identityClient),
    ...invitationOperations(identityClient),
    ...projectOperations(projectClient),
    ...modelSelectionOperations(identityClient),
    icSystemPrompts: icPromptOperations(identityClient),
    async disconnect() {
      await Promise.all([
        identityClient.$disconnect().catch(() => undefined),
        projectClient.$disconnect().catch(() => undefined),
      ])
    },
  }
}

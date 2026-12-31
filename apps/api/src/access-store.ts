import { batchReads } from './access-read-batch.js'
import { entitlementView, membershipView, workspaceView } from './access-records.js'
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
import { projectOperations, type ProjectRouteScope, type ProjectSummary } from './access-project-store.js'
import type { Grants } from './access-records.js'
import type { WorkbenchKind as PolicyWorkbenchKind } from './access-policy.js'
import {
  createMembership,
  deleteMembership,
  membershipFor,
  membershipsForWorkspace,
  setMembershipGrants,
  updateWorkspaceName,
  workspaceById,
  workspacesForUser,
} from './access-workspace-store.js'
import type {
  EntitlementRecord,
  MembershipRecord,
  WorkspaceRecord,
  WorkspaceSummary,
} from './access-records.js'

export type { EntitlementRecord, MembershipRecord, ProjectSummary, WorkspaceRecord }

export type WorkspaceTransaction = {
  setGrants(workspaceId: string, userId: string, grants: Grants): Promise<MembershipRecord | null>
  workspaceById(workspaceId: string): Promise<WorkspaceRecord | null>
  membershipFor(workspaceId: string, userId: string): Promise<MembershipRecord | null>
  membershipsForWorkspace(workspaceId: string): Promise<MembershipRecord[]>
  entitlementsForWorkspace(workspaceId: string): Promise<EntitlementRecord[]>
  entitlementFor(workspaceId: string, workbench: string): Promise<EntitlementRecord | null>
  createMembership(input: {
    id: string
    workspaceId: string
    userId: string
    grants: Grants
  }): Promise<MembershipRecord>
  deleteMembership(workspaceId: string, userId: string): Promise<boolean>
  updateWorkspaceName(workspaceId: string, name: string): Promise<WorkspaceRecord | null>
  createEntitlement(input: {
    id: string
    workspaceId: string
    ownerNamespace: string
    workbench: PolicyWorkbenchKind
  }): Promise<EntitlementRecord>
  deleteEntitlement(workspaceId: string, workbench: string): Promise<boolean>
}

type WorkspaceTransactionResult<T> = { locked: true; value: T } | { locked: false }

export type AccessStore = WorkspaceTransaction & {
  createScopedWorkspace(id: string, name: string): Promise<void>
  roleSpaces(): Promise<WorkspaceRecord[]>
  icSystemPrompts: ReturnType<typeof icPromptOperations>
  workspacesForUser(userId: string): Promise<WorkspaceSummary[]>
  entitlementByNamespace(ownerNamespace: string): Promise<EntitlementRecord | null>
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
    setGrants: (workspaceId, userId, grants) =>
      setMembershipGrants(businessClient, workspaceId, userId, grants),
    workspaceById: (workspaceId) => workspaceById(businessClient, workspaceId),
    membershipFor: (workspaceId, userId) => membershipFor(businessClient, workspaceId, userId),
    membershipsForWorkspace: (workspaceId) => membershipsForWorkspace(businessClient, workspaceId),
    entitlementsForWorkspace: (workspaceId) => entitlementsForWorkspace(businessClient, workspaceId),
    entitlementFor: (workspaceId, workbench) => entitlementFor(businessClient, workspaceId, workbench),
    createMembership: (input) => createMembership(businessClient, input),
    deleteMembership: (workspaceId, userId) => deleteMembership(businessClient, workspaceId, userId),
    updateWorkspaceName: (workspaceId, name) => updateWorkspaceName(businessClient, workspaceId, name),
    createEntitlement: (input) => createEntitlement(businessClient, input),
    deleteEntitlement: (workspaceId, workbench) => deleteEntitlement(businessClient, workspaceId, workbench),
  }
}

function scopeReaders(client: ConnectedBusinessClient) {
  const spaces = batchReads(['id'], (filters) =>
    client.workspace.findMany({ where: { id: { in: filters.map((f) => f.id) } } }),
  )
  const openings = batchReads(['workspaceId', 'workbench'], (filters) =>
    client.workbenchEntitlement.findMany({ where: { OR: filters } }),
  )
  const members = batchReads(['workspaceId', 'userId'], (filters) =>
    client.membership.findMany({ where: { OR: filters } }),
  )
  return {
    async workspaceById(id: string) {
      const [row] = await spaces({ id })
      return row ? workspaceView(row) : null
    },
    async entitlementFor(workspaceId: string, workbench: string) {
      const [row] = await openings({ workspaceId, workbench })
      return row ? entitlementView(row) : null
    },
    async membershipFor(workspaceId: string, userId: string) {
      const [row] = await members({ workspaceId, userId })
      return row ? membershipView(row) : null
    },
  }
}

function workspaceOperations(businessClient: ConnectedBusinessClient) {
  return {
    workspacesForUser: (userId: string) => workspacesForUser(businessClient, userId),
    ...workspaceTransaction(businessClient),
    // 只有事务外的读取可以跨请求合并。事务内继续使用当前事务的客户端。
    ...scopeReaders(businessClient),
    entitlementByNamespace: (ownerNamespace: string) =>
      entitlementByNamespace(businessClient, ownerNamespace),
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
      await identityClient.workspace.create({ data: { id, name } })
    },
    async roleSpaces() {
      return (await identityClient.workspace.findMany({ orderBy: { id: 'asc' } })).map(workspaceView)
    },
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

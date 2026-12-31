import { batchReads } from './access-read-batch.js'
import type { ConnectedBusinessClient } from '@optisensus/database'
import { projectView } from './access-policy.js'

export type ProjectSummary = { id: string; name: string; version: number; updatedAt: string }
export type ProjectRouteScope = { id: string; ownerNamespace: string }

type CreateProjectInput = {
  id: string
  workspaceId: string
  workbench: string
  ownerNamespace: string
  name: string
}

function projectReadOperations(businessClient: ConnectedBusinessClient) {
  const lists = batchReads(['workspaceId', 'workbench', 'ownerNamespace'], (filters) =>
    businessClient.project.findMany({
      where: { OR: filters },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  )
  const details = batchReads(['workspaceId', 'workbench', 'ownerNamespace', 'id'], (filters) =>
    businessClient.project.findMany({ where: { OR: filters } }),
  )
  return {
    async projectsFor(
      workspaceId: string,
      workbench: string,
      ownerNamespace: string,
    ): Promise<ProjectSummary[]> {
      const rows = await lists({ workspaceId, workbench, ownerNamespace })
      return rows.map(projectView)
    },
    async projectFor(
      workspaceId: string,
      workbench: string,
      ownerNamespace: string,
      id: string,
    ): Promise<ProjectSummary | null> {
      const [row] = await details({ workspaceId, workbench, ownerNamespace, id })
      return row ? projectView(row) : null
    },
    async projectRouteScope(
      workspaceId: string,
      workbench: string,
      projectId: string,
    ): Promise<ProjectRouteScope | null> {
      const row = await businessClient.project.findFirst({
        where: { id: projectId, workspaceId, workbench },
      })
      if (!row) return null
      const owner = (row as Record<string, unknown>).ownerNamespace
      return typeof owner === 'string' ? { id: projectView(row).id, ownerNamespace: owner } : null
    },
  }
}

function projectWriteOperations(businessClient: ConnectedBusinessClient) {
  return {
    async createProject(input: CreateProjectInput): Promise<ProjectSummary> {
      const row = await businessClient.project.create({
        data: {
          id: input.id,
          workspaceId: input.workspaceId,
          workbench: input.workbench,
          ownerNamespace: input.ownerNamespace,
          name: input.name,
          version: 1,
        },
      })
      return projectView(row)
    },
    async updateProjectName(
      workspaceId: string,
      workbench: string,
      ownerNamespace: string,
      projectId: string,
      name: string,
    ): Promise<ProjectSummary | null> {
      // 同一行的后续改名不能改变本次响应。
      try {
        const row = await businessClient.project.update({
          where: { id: projectId, workspaceId, workbench, ownerNamespace },
          data: { name, version: { increment: 1 } },
        })
        return projectView(row)
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'P2025') return null
        throw error
      }
    },
    async deleteProject(
      workspaceId: string,
      workbench: string,
      ownerNamespace: string,
      projectId: string,
    ): Promise<boolean> {
      const deleted = await businessClient.project.deleteMany({
        where: { id: projectId, workspaceId, workbench, ownerNamespace },
      })
      return deleted.count > 0
    },
  }
}

export function projectOperations(businessClient: ConnectedBusinessClient) {
  return { ...projectReadOperations(businessClient), ...projectWriteOperations(businessClient) }
}

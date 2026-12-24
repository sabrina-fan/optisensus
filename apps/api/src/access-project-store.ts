import type { ConnectedBusinessClient } from '@optisensus/database'
import { projectView } from './access-policy.js'

export type ProjectSummary = { id: string; name: string; updatedAt: string }

export function projectOperations(businessClient: ConnectedBusinessClient) {
  return {
    async projectsFor(workspaceId: string, ownerNamespace: string): Promise<ProjectSummary[]> {
      const rows = await businessClient.project.findMany({
        where: { workspaceId, ownerNamespace },
        orderBy: { createdAt: 'asc' },
      })
      return rows.map(projectView)
    },
    async projectFor(
      workspaceId: string,
      ownerNamespace: string,
      projectId: string,
    ): Promise<ProjectSummary | null> {
      const row = await businessClient.project.findFirst({
        where: { id: projectId, workspaceId, ownerNamespace },
      })
      return row ? projectView(row) : null
    },
    async createProject(input: {
      id: string
      workspaceId: string
      ownerNamespace: string
      name: string
    }): Promise<ProjectSummary> {
      const row = await businessClient.project.create({
        data: {
          id: input.id,
          workspaceId: input.workspaceId,
          ownerNamespace: input.ownerNamespace,
          name: input.name,
        },
      })
      return projectView(row)
    },
    async updateProjectName(
      workspaceId: string,
      ownerNamespace: string,
      projectId: string,
      name: string,
    ): Promise<ProjectSummary | null> {
      const updated = await businessClient.project.updateMany({
        where: { id: projectId, workspaceId, ownerNamespace },
        data: { name },
      })
      if (updated.count === 0) return null
      const row = await businessClient.project.findFirst({
        where: { id: projectId, workspaceId, ownerNamespace },
      })
      return row ? projectView(row) : null
    },
  }
}

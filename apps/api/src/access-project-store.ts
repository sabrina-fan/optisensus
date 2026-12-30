import type { ConnectedBusinessClient } from '@optisensus/database'
import { accessFail, projectView } from './access-policy.js'

export type ProjectSummary = { id: string; name: string; version: number; updatedAt: string }
export type ProjectRouteScope = { id: string; ownerNamespace: string }

export type CreateProjectInput = {
  intent?: { id: string; nameHash: string }
  id: string
  workspaceId: string
  workbench: string
  ownerNamespace: string
  name: string
}

function projectReadOperations(businessClient: ConnectedBusinessClient) {
  return {
    async projectsFor(
      workspaceId: string,
      workbench: string,
      ownerNamespace: string,
    ): Promise<ProjectSummary[]> {
      const rows = await businessClient.project.findMany({
        where: { workspaceId, workbench, ownerNamespace },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(projectView)
    },
    async projectFor(
      workspaceId: string,
      workbench: string,
      ownerNamespace: string,
      projectId: string,
    ): Promise<ProjectSummary | null> {
      const row = await businessClient.project.findFirst({
        where: { id: projectId, workspaceId, workbench, ownerNamespace },
      })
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
      const { intent, id, workspaceId, workbench, ownerNamespace, name } = input
      const scope = { workspaceId, workbench, ownerNamespace }
      const data = { id, ...scope, name, version: 1 }
      if (!intent) return projectView(await businessClient.project.create({ data }))
      return businessClient.$transaction(async (tx) => {
        // 仅串行同一作用域下的同键请求。意图独立保留，项目删除后也不能重新创建。
        await tx.$queryRaw`VALUES (pg_advisory_xact_lock(hashtextextended(${intent.id}, 901))::text)`
        const prior = await tx.projectCreateIntent.findUnique({ where: { id: intent.id } })
        if (!prior) {
          const project = await tx.project.create({ data })
          await tx.projectCreateIntent.create({ data: { ...intent, projectId: id } })
          return projectView(project)
        }
        if (prior.nameHash !== intent.nameHash) {
          accessFail(
            'PROJECT_CREATE_CONFLICT',
            '该创建请求已用于其他项目名称',
            409,
            'project_create_conflict',
          )
        }
        const current = await tx.project.findFirst({ where: { ...scope, id: prior.projectId } })
        if (!current) {
          accessFail('PROJECT_CREATE_DELETED', '该创建请求对应的项目已删除', 409, 'project_create_deleted')
        }
        return projectView(current)
      })
    },
    async updateProjectName(
      workspaceId: string,
      workbench: string,
      ownerNamespace: string,
      projectId: string,
      name: string,
    ): Promise<ProjectSummary | null> {
      const updated = await businessClient.project.updateMany({
        where: { id: projectId, workspaceId, workbench, ownerNamespace },
        data: { name, version: { increment: 1 } },
      })
      if (updated.count === 0) return null
      const row = await businessClient.project.findFirst({
        where: { id: projectId, workspaceId, workbench, ownerNamespace },
      })
      return row ? projectView(row) : null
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

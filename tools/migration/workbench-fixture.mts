import { useCompiledApi } from './adapter.mts'
import type { WorkbenchKind, WorkbenchRole, AccessResult } from '../../apps/api/src/access-policy.ts'
import type { AccessDatabaseService } from '../../apps/api/src/access-database.service.ts'
import type { IdentityService } from '../../apps/api/src/identity.service.ts'

useCompiledApi()
const { WorkbenchAccessService } = await import('../../apps/api/src/workbench-access.service.ts')
const { projectOperations } = await import('../../apps/api/src/access-project-store.ts')
const { AccessError } = await import('../../apps/api/src/access-policy.ts')

// 标准输出留给 runAdapter，结构化日志照常输出到 stderr。
console.log = console.error
export type Bench = WorkbenchKind
export const namespaces = { ic: 'ns7', cy: 'ns2', jm: 'ns9' }
type Row = Record<string, unknown>
export function table(rows: Row[]) {
  const select = (where: Row) =>
    rows.filter((row) => Object.entries(where).every(([key, value]) => row[key] === value))
  return {
    findFirst: ({ where }: { where: Row }) => select(where)[0] ?? null,
    create: ({ data }: { data: Row }) => {
      rows.push(data)
      return data
    },
    updateMany: ({ where, data }: { where: Row; data: Row }) => {
      const matches = select(where)
      for (const row of matches)
        for (const [key, value] of Object.entries(data)) {
          row[key] =
            typeof value === 'object' && value !== null && 'increment' in value
              ? Number(row[key]) + Number(value.increment)
              : value
        }
      return { count: matches.length }
    },
  }
}
export function access(role: WorkbenchRole, rows: Row[] = [], extra: Row = {}) {
  const grants: Record<string, WorkbenchRole> = {
    ent_ns7: role,
    ent_ns2: role,
    ent_ns9: role,
  }
  const membership = { id: 'mem_test', workspaceId: 'ws', userId: 'tester', role, grants }
  const store = {
    ...projectOperations({ project: table(rows) } as unknown as Parameters<typeof projectOperations>[0]),
    membershipFor: (workspaceId: string) => {
      if (workspaceId === 'ws') return membership
      // SH-001 在另一空间也有同台权限，必须由项目归属检查拒绝跨空间项目号。
      if (workspaceId === 'ws2')
        return { id: 'mem_other', workspaceId, userId: 'tester', grants: { ent_ns8: membership.role } }
      return null
    },
    workspaceById: (id: string) => ({ id }),
    entitlementFor: (workspaceId: string, workbench: Bench) => ({
      id: 'ent_' + (workspaceId === 'ws' ? namespaces[workbench] : 'ns8'),
      workspaceId,
      workbench,
      ownerNamespace: workspaceId === 'ws' ? namespaces[workbench] : 'ns8',
    }),
    ...extra,
  }
  const identity = {
    requireWorkbenchSession: () => ({ user: { id: 'tester' } }),
  } as unknown as IdentityService
  const database = { store: () => store } as unknown as AccessDatabaseService
  return { service: new WorkbenchAccessService(identity, database), identity, database, membership }
}
export async function statusOf(action: Promise<AccessResult>, codes: string[]) {
  try {
    return (await action).status
  } catch (error) {
    if (error instanceof AccessError && codes.includes(error.code)) return error.status
    throw error
  }
}

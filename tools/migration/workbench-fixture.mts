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
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key !== 'OR') return row[key] === value
    return Array.isArray(value) && value.some((filter: Row) => matches(row, filter))
  })
}

function applyChanges(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    row[key] =
      typeof value === 'object' && value !== null && 'increment' in value
        ? Number(row[key]) + Number(value.increment)
        : value
  }
}

type Order = Record<string, 'asc' | 'desc'>
function compareRows(a: Row, b: Row, orderBy: Order[]) {
  for (const order of orderBy) {
    for (const [key, direction] of Object.entries(order)) {
      const left = a[key]
      const right = b[key]
      const x = left instanceof Date ? left.toISOString() : String(left)
      const y = right instanceof Date ? right.toISOString() : String(right)
      if (x !== y) return (x < y ? -1 : 1) * (direction === 'asc' ? 1 : -1)
    }
  }
  return 0
}

export function table(rows: Row[]) {
  const select = (where: Row) => rows.filter((row) => matches(row, where))
  return {
    findFirst: ({ where }: { where: Row }) => structuredClone(select(where)[0] ?? null),
    findMany: ({ where, orderBy = [] }: { where: Row; orderBy?: Order[] }) =>
      structuredClone(select(where).sort((a, b) => compareRows(a, b, orderBy))),
    create: ({ data }: { data: Row }) => {
      const row = structuredClone(data)
      rows.push(row)
      return structuredClone(row)
    },
    update: ({ where, data }: { where: Row; data: Row }) => {
      const row = select(where)[0]
      if (!row) throw Object.assign(new Error('未找到更新目标'), { code: 'P2025' })
      applyChanges(row, data)
      return structuredClone(row)
    },
    updateMany: ({ where, data }: { where: Row; data: Row }) => {
      const selected = select(where)
      for (const row of selected) applyChanges(row, data)
      return { count: selected.length }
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

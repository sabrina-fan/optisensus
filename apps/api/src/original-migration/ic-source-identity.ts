import {
  type Table,
  type SourceTable,
  type RowGroup,
  ownerColumns,
  tables,
  inspectTable,
  registeredIds,
  selectedRows,
} from './ic-source-identity-rows.ts'
import type { DatabaseSync } from 'node:sqlite'
import type { AccessStore } from '../access-store.ts'
import { forOpening } from '../access-records.ts'
import type { AdapterContext, AdapterResult } from './adapter-types.ts'
import { fileOf } from './adapter-types.ts'
import { preservedResult } from './adapter-util.ts'
import { ownerNamespaceFor } from './types.ts'
import { digestJson } from './util.ts'

export type IcSourceBinding = {
  readonly sourceDigest: string
  readonly ownerDigest: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly userId: string
}
export type IcSourcePolicy = {
  readonly bindings: readonly IcSourceBinding[]
  readonly access: Pick<AccessStore, 'membershipFor' | 'entitlementFor'>
}

export function icOwnerDigest(sourceDigest: string, sourceOwnerId: string) {
  return digestJson(['ic-owner-v1', sourceDigest, sourceOwnerId])
}

function sourceTables(db: DatabaseSync) {
  const names = new Set<string>()
  const known = new Set<string>([...tables, 'users'])
  for (const row of db.prepare('PRAGMA table_list').all()) {
    const name = String(row.name).toLowerCase()
    if (row.schema !== 'main' || !known.has(name)) continue
    if (row.type !== 'table') throw new Error('UNSAFE_SCHEMA')
    names.add(name)
  }
  return names
}
function inventory(db: DatabaseSync) {
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
  const names = sourceTables(db)
  const sources = tables.filter((name) => names.has(name)).map((name) => inspectTable(db, name))
  const registered = names.has('users') ? registeredIds(db) : null
  const ids = new Set(registered)
  for (const table of sources) for (const group of table.groups) if (group.id !== null) ids.add(group.id)
  return { sources, ids, registered, ownerCount: registered?.size ?? ids.size }
}
type Inventory = ReturnType<typeof inventory>

function destination(context: AdapterContext) {
  const { workspaceId, userId } = context.scope
  return { workspaceId, userId, ownerNamespace: ownerNamespaceFor(context.scope, 'ic') }
}
async function writable(policy: IcSourcePolicy, context: AdapterContext) {
  const { workspaceId, userId, ownerNamespace } = destination(context)
  const grant = await policy.access.entitlementFor(workspaceId, 'ic')
  if (
    !grant ||
    grant.workspaceId !== workspaceId ||
    grant.ownerNamespace !== ownerNamespace ||
    grant.workbench !== 'ic'
  )
    return false
  const member = forOpening(await policy.access.membershipFor(workspaceId, userId), grant)
  return (
    member !== null &&
    member.workspaceId === workspaceId &&
    member.userId === userId &&
    (member.role === 'member' || member.role === 'admin')
  )
}

type Choice = { id: string; bindingKey: string } | { reason: string }
function explicitOwner(context: AdapterContext, policy: IcSourcePolicy, info: Inventory): Choice {
  const file = fileOf(context.unit)
  const { workspaceId, userId, ownerNamespace } = destination(context)
  const bindings = policy.bindings.filter((b) => b.sourceDigest === file.digest)
  if (!bindings.length) return { reason: 'IC_OWNER_MAPPING_REQUIRED' }
  const matches = bindings.filter(
    (b) => b.workspaceId === workspaceId && b.ownerNamespace === ownerNamespace && b.userId === userId,
  )
  const selected = matches[0]
  if (!selected) return { reason: 'IC_OWNER_UNAUTHORIZED' }
  if (matches.length !== 1 || bindings.filter((b) => b.ownerDigest === selected.ownerDigest).length !== 1)
    return { reason: 'IC_OWNER_AMBIGUOUS' }
  const ids = info.ids.size ? [...info.ids] : ['']
  const id = ids.find((v) => icOwnerDigest(file.digest, v) === selected.ownerDigest)
  if (id === undefined || info.registered?.has(id) === false) return { reason: 'IC_OWNER_UNKNOWN' }
  return { id, bindingKey: digestJson([selected.ownerDigest, workspaceId, ownerNamespace, userId]) }
}

function legacyMatch(id: string, user: string, personal: boolean, legacy: boolean) {
  return !id || id === user || (legacy && !personal)
}
function legacyOwner(context: AdapterContext, info: Inventory, personal: boolean): Choice {
  const user = context.scope.userId
  const legacy = !info.registered && info.sources.every((t) => t.name === 'user_configs' || !t.owned)
  // 旧个人资产入口仅允许配置表中与已授权目标完全同号的记录。
  if (personal && legacy && info.ids.has(user)) return { id: user, bindingKey: '' }
  if (info.ids.size > 1) return { reason: 'IC_OWNER_MAPPING_REQUIRED' }
  const id = [...info.ids][0] ?? ''
  if (info.registered?.has(id) === false) return { reason: 'IC_OWNER_UNKNOWN' }
  if (!legacyMatch(id, user, personal, legacy)) return { reason: 'IC_OWNER_MAPPING_REQUIRED' }
  return { id, bindingKey: '' }
}

function rowReason(table: SourceTable, group: RowGroup, info: Inventory, id: string) {
  if (group.conflict) return 'IC_OWNER_CONFLICT'
  if (!table.owned) {
    if (info.ids.size > 1) return 'IC_OWNER_UNATTRIBUTED'
  } else {
    if (group.id === null) return 'IC_OWNER_UNRESOLVED'
    if (info.registered?.has(group.id) === false) return 'IC_OWNER_UNKNOWN'
    if (group.id !== id) return 'IC_OWNER_NOT_SELECTED'
  }
  if (table.name === 'user_configs' && group.rows.length !== 1) return 'IC_OWNER_CONFIG_AMBIGUOUS'
  return null
}

// 已筛选的行中若仍声明异户，保留整行。归属字段不进入业务载荷。
function sameOwner(row: Record<string, unknown>, id: string) {
  for (const field of ['project_data', 'data', 'asset_data']) {
    const value = row[field]
    if (typeof value !== 'string' && !(value instanceof Uint8Array)) continue
    const raw = typeof value === 'string' ? value : Buffer.from(value).toString('utf8')
    let conflict = false
    let changed = false
    try {
      const clean: unknown = JSON.parse(raw, (key, v: unknown) => {
        if (!ownerColumns.includes(key)) return v
        changed = true
        if (!id || !validOwner(v, id)) conflict = true
        return undefined
      })
      if (conflict) return false
      if (changed) row[field] = JSON.stringify(clean)
    } catch {
      // 无法解析的载荷由原有各域逻辑分别记录。
      return !conflict
    }
  }
  return true
}
function validOwner(value: unknown, id: string) {
  return value === id || (Number.isSafeInteger(value) && String(value) === id)
}
function selection(db: DatabaseSync, info: Inventory, choice: Extract<Choice, { id: string }>) {
  const reasons = new Set<string>(['IC_PASSWORD_RESET_PENDING', 'IC_REBIND_PENDING'])
  const counts: Record<string, number> = {
    ic_source_owners: info.ownerCount,
    ic_owner_mapped: 1,
    ic_rows_retained: 0,
  }
  function retain(reason: string, count: number) {
    reasons.add(reason)
    counts.ic_rows_retained! += count
    const metric = reason.toLowerCase()
    counts[metric] = (counts[metric] ?? 0) + count
  }
  const allowed = new Map<Table, string[]>()
  for (const table of info.sources) {
    for (const group of table.groups) {
      const reason = rowReason(table, group, info, choice.id)
      if (reason) retain(reason, group.rows.length)
      else allowed.set(table.name, group.rows)
    }
  }
  if (choice.bindingKey) reasons.add('IC_OWNER_LINK_' + choice.bindingKey.slice(0, 24))
  return {
    bindingKey: choice.bindingKey,
    counts,
    get reasons() {
      return [...reasons]
    },
    read(name: Table) {
      const rows = allowed.get(name)
      if (!rows) return []
      return selectedRows(db, name, rows).filter((row) => {
        if (sameOwner(row, choice.id)) return true
        retain('IC_OWNER_CONFLICT', 1)
        return false
      })
    },
  }
}
export type IcSelection = ReturnType<typeof selection>
export async function selectIcOwner(
  db: DatabaseSync,
  context: AdapterContext,
  policy: IcSourcePolicy | undefined,
  personal: boolean,
): Promise<{ selection: IcSelection } | { retained: AdapterResult }> {
  const todo = ['IC_PASSWORD_RESET_PENDING', 'IC_REBIND_PENDING']
  function retain(reason: string, metrics: Record<string, number> = {}) {
    return { retained: preservedResult({ unit: context.unit, reasonCodes: [reason, ...todo], metrics }) }
  }
  try {
    if (policy && !(await writable(policy, context))) return retain('IC_OWNER_UNAUTHORIZED')
    const info = inventory(db)
    const choice = policy ? explicitOwner(context, policy, info) : legacyOwner(context, info, personal)
    if ('reason' in choice)
      return retain(choice.reason, {
        ic_source_owners: info.ownerCount,
        ic_owner_mapped: 0,
        ic_rows_retained: info.sources.flatMap((t) => t.groups).reduce((n, g) => n + g.rows.length, 0),
      })
    const selected = selection(db, info, choice)
    return { selection: selected }
  } catch (error) {
    return retain(
      error instanceof Error && error.message === 'AMBIGUOUS_USERS'
        ? 'IC_OWNER_AMBIGUOUS'
        : 'IC_OWNER_UNVERIFIED',
    )
  }
}

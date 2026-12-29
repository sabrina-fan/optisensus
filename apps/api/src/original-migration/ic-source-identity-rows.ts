import type { DatabaseSync } from 'node:sqlite'

// 固定投影，身份清点只读行号和归属列。禁止把来源提供的标识符拼进 SQL。
const queries = {
  canvas_projects: {
    schema: 'PRAGMA table_xinfo([canvas_projects])',
    rows: 'SELECT rowid AS rid FROM [canvas_projects] ORDER BY id',
    user_id: 'SELECT rowid AS rid, [user_id] AS who FROM [canvas_projects] ORDER BY id',
    owner_user_id: 'SELECT rowid AS rid, [owner_user_id] AS who FROM [canvas_projects] ORDER BY id',
    owner_id: 'SELECT rowid AS rid, [owner_id] AS who FROM [canvas_projects] ORDER BY id',
    userId: 'SELECT rowid AS rid, [userId] AS who FROM [canvas_projects] ORDER BY id',
    ownerUserId: 'SELECT rowid AS rid, [ownerUserId] AS who FROM [canvas_projects] ORDER BY id',
    ownerId: 'SELECT rowid AS rid, [ownerId] AS who FROM [canvas_projects] ORDER BY id',
    content:
      'SELECT id, project_data, created_at, updated_at, deleted_at FROM [canvas_projects] WHERE rowid = ?',
  },
  creative_workflows: {
    schema: 'PRAGMA table_xinfo([creative_workflows])',
    rows: 'SELECT rowid AS rid FROM [creative_workflows] ORDER BY id',
    user_id: 'SELECT rowid AS rid, [user_id] AS who FROM [creative_workflows] ORDER BY id',
    owner_user_id: 'SELECT rowid AS rid, [owner_user_id] AS who FROM [creative_workflows] ORDER BY id',
    owner_id: 'SELECT rowid AS rid, [owner_id] AS who FROM [creative_workflows] ORDER BY id',
    userId: 'SELECT rowid AS rid, [userId] AS who FROM [creative_workflows] ORDER BY id',
    ownerUserId: 'SELECT rowid AS rid, [ownerUserId] AS who FROM [creative_workflows] ORDER BY id',
    ownerId: 'SELECT rowid AS rid, [ownerId] AS who FROM [creative_workflows] ORDER BY id',
    content:
      'SELECT id, name, category, description, data, created_at, updated_at FROM [creative_workflows] WHERE rowid = ?',
  },
  prompts: {
    schema: 'PRAGMA table_xinfo([prompts])',
    rows: 'SELECT rowid AS rid FROM [prompts] ORDER BY id',
    user_id: 'SELECT rowid AS rid, [user_id] AS who FROM [prompts] ORDER BY id',
    owner_user_id: 'SELECT rowid AS rid, [owner_user_id] AS who FROM [prompts] ORDER BY id',
    owner_id: 'SELECT rowid AS rid, [owner_id] AS who FROM [prompts] ORDER BY id',
    userId: 'SELECT rowid AS rid, [userId] AS who FROM [prompts] ORDER BY id',
    ownerUserId: 'SELECT rowid AS rid, [ownerUserId] AS who FROM [prompts] ORDER BY id',
    ownerId: 'SELECT rowid AS rid, [ownerId] AS who FROM [prompts] ORDER BY id',
    content:
      'SELECT id, title, cover_url, prompt, tags, category, created_at, updated_at FROM [prompts] WHERE rowid = ?',
  },
  user_configs: {
    schema: 'PRAGMA table_xinfo([user_configs])',
    rows: 'SELECT rowid AS rid FROM [user_configs]',
    user_id: 'SELECT rowid AS rid, [user_id] AS who FROM [user_configs]',
    owner_user_id: 'SELECT rowid AS rid, [owner_user_id] AS who FROM [user_configs]',
    owner_id: 'SELECT rowid AS rid, [owner_id] AS who FROM [user_configs]',
    userId: 'SELECT rowid AS rid, [userId] AS who FROM [user_configs]',
    ownerUserId: 'SELECT rowid AS rid, [ownerUserId] AS who FROM [user_configs]',
    ownerId: 'SELECT rowid AS rid, [ownerId] AS who FROM [user_configs]',
    content: 'SELECT asset_data FROM [user_configs] WHERE rowid = ?',
  },
}
export type Table = keyof typeof queries
export const tables = Object.keys(queries) as Table[]
const keys = ['user_id', 'owner_user_id', 'owner_id', 'userId', 'ownerUserId', 'ownerId'] as const
export const ownerColumns: readonly string[] = keys
export type RowGroup = { id: string | null; conflict: boolean; rows: string[] }
export type SourceTable = { name: Table; owned: boolean; groups: RowGroup[] }

function columnsOf(db: DatabaseSync, name: Table | 'users') {
  const columns = db.prepare(name === 'users' ? 'PRAGMA table_xinfo([users])' : queries[name].schema).all()
  if (columns.some((row) => row.hidden !== 0)) throw new Error('UNSAFE_SCHEMA')
  const fields = new Set(columns.map((row) => String(row.name).toLowerCase()))
  if (fields.has('rowid')) throw new Error('UNSAFE_SCHEMA')
  return fields
}

function ownerId(value: unknown) {
  if (typeof value === 'bigint') return String(value)
  return typeof value === 'string' && value.trim() && !value.includes('\0') ? value : null
}
export function registeredIds(db: DatabaseSync) {
  if (!columnsOf(db, 'users').has('id')) throw new Error('UNSAFE_SCHEMA')
  const registered = new Set<string>()
  const query = db.prepare('SELECT id FROM [users]')
  query.setReadBigInts(true)
  for (const row of query.iterate()) {
    const id = ownerId(row.id)
    if (id === null || registered.has(id)) throw new Error('AMBIGUOUS_USERS')
    registered.add(id)
  }
  return registered
}

// 逐列按 SQLite 内部行号对齐，在 JS 精确比较，避免 NOCASE 合并不同账号。
export function inspectTable(db: DatabaseSync, name: Table): SourceTable {
  const fields = columnsOf(db, name)
  const columns = keys.filter((key) => fields.has(key.toLowerCase()))
  const queriesForTable = queries[name]
  const statements = columns.length ? columns.map((key) => queriesForTable[key]) : [queriesForTable.rows]
  const owners = new Map<string, Set<string | null>>()
  for (const statement of statements) {
    const query = db.prepare(statement)
    query.setReadBigInts(true)
    for (const row of query.iterate()) {
      const key = String(row.rid)
      const ids = owners.get(key) ?? new Set<string | null>()
      ids.add(ownerId(row.who))
      owners.set(key, ids)
    }
  }
  const groups = new Map<string | null, RowGroup>()
  const conflicts: RowGroup = { id: null, conflict: true, rows: [] }
  for (const [key, ids] of owners) {
    if (ids.size !== 1) {
      conflicts.rows.push(key)
      continue
    }
    const id = ids.values().next().value ?? null
    const group = groups.get(id) ?? { id, conflict: false, rows: [] as string[] }
    group.rows.push(key)
    groups.set(id, group)
  }
  const result = [...groups.values()]
  if (conflicts.rows.length) result.push(conflicts)
  return { name, owned: columns.length > 0, groups: result }
}
export function selectedRows(db: DatabaseSync, name: Table, rows: string[]) {
  const query = db.prepare(queries[name].content)
  return rows.map((key) => {
    const row = query.get(BigInt(key))
    if (!row) throw new Error('MISSING_ROW')
    return row
  })
}

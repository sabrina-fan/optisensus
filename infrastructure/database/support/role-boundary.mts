import assert from 'node:assert/strict'
import { Client } from 'pg'
import {
  MIGRATOR_ROLES,
  RUNTIME_ROLE_NAMES,
  RUNTIME_ROLES,
  connectionUrl,
  tablesForRole,
  type Domain,
  type OwnedTable,
  type RolePasswords,
  type RuntimeRole,
  type SchemaName,
} from '../src/index.mts'
import { entriesForOtherRoles } from './readback.mts'

type PgError = Error & { code?: string }

function sqlErrorCode(error: unknown): string | undefined {
  return error instanceof Error ? (error as PgError).code : undefined
}

async function assertDenied(client: Client, sql: string): Promise<void> {
  try {
    await client.query(sql)
  } catch (error) {
    assert.equal(sqlErrorCode(error), '42501', `${sql} 应返回权限不足，实际 ${String(error)}`)
    return
  }
  assert.fail(`越权语句未被拒绝: ${sql}`)
}

function roleUrl(
  adminUrl: string,
  database: string,
  passwords: RolePasswords,
  username: keyof RolePasswords,
  schema: SchemaName,
): string {
  return connectionUrl(adminUrl, { username, password: passwords[username], database, schema })
}

async function connectClient(url: string): Promise<Client> {
  const client = new Client({ connectionString: url })
  await client.connect()
  return client
}

async function assertRoleAttributes(
  client: Client,
  expectedUser: string,
  ownsDomainTables: boolean,
): Promise<void> {
  const result = await client.query<{
    current_user: string
    rolsuper: boolean
    rolcreatedb: boolean
    rolcreaterole: boolean
    rolbypassrls: boolean
  }>(
    'SELECT current_user::text AS current_user, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user',
  )
  const row = result.rows[0]
  assert.ok(row, '找不到当前角色')
  assert.equal(row.current_user, expectedUser)
  assert.deepEqual(
    [row.rolsuper, row.rolcreatedb, row.rolcreaterole, row.rolbypassrls],
    [false, false, false, false],
    `${expectedUser} 不得具有越权属性`,
  )
  const owned = await client.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM pg_tables WHERE schemaname IN ('auth', 'business') AND tableowner = current_user",
  )
  const count = owned.rows[0]?.count ?? -1
  if (ownsDomainTables) {
    assert.ok(count > 0, `${expectedUser} 应拥有其迁移 schema 内的表`)
  } else {
    assert.equal(count, 0, `${expectedUser} 不得拥有业务或认证表`)
  }
}

function qualify(entry: OwnedTable): string {
  return `"${entry.schema}"."${entry.table}"`
}

function retainsRows(entry: OwnedTable) {
  return [
    'generation_history',
    'generation_history_events',
    'asset_catalog_entries',
    'asset_catalog_publications',
    'canvas_node_orders',
  ].includes(entry.table)
}

async function assertProtectedOperations(client: Client, entry: OwnedTable) {
  const table = qualify(entry)
  if (entry.table === 'generation_history_events')
    await assertDenied(client, `UPDATE ${table} SET "id"="id" WHERE false`)
  if (retainsRows(entry)) await assertDenied(client, `DELETE FROM ${table} WHERE false`)
}

async function assertOwnTableAccess(client: Client, role: RuntimeRole): Promise<void> {
  const entries = tablesForRole(role)
  const counts = new Map<string, number>()
  for (const entry of entries) {
    const table = qualify(entry)
    const before = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM ${table}`)
    const count = before.rows[0]?.count ?? 0
    assert.ok(count > 0, `${role} 应有本模块合成记录 ${table}`)
    counts.set(table, count)
    await assertProtectedOperations(client, entry)
  }
  await client.query('BEGIN')
  try {
    for (const entry of entries) {
      if (entry.table === 'generation_history_events') continue
      const table = qualify(entry)
      const updated = await client.query(`UPDATE ${table} SET "id" = "id"`)
      assert.equal(updated.rowCount, counts.get(table), `${role} 应能更新本模块表 ${table}`)
    }
    for (const entry of [...entries].reverse()) {
      if (retainsRows(entry)) continue
      const table = qualify(entry)
      const deleted = await client.query(`DELETE FROM ${table}`)
      assert.equal(deleted.rowCount, counts.get(table), `${role} 应能删除本模块表 ${table}`)
    }
  } finally {
    await client.query('ROLLBACK')
  }
  for (const entry of entries) {
    const table = qualify(entry)
    const restored = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM ${table}`)
    assert.equal(restored.rows[0]?.count, counts.get(table), `${role} 回滚后记录应恢复 ${table}`)
  }
}

async function assertForeignTableDenied(client: Client, entry: OwnedTable, role: RuntimeRole): Promise<void> {
  const table = qualify(entry)
  for (const sql of [
    `SELECT * FROM ${table} LIMIT 1`,
    `INSERT INTO ${table} ("id") VALUES ('probe-${role}')`,
    `UPDATE ${table} SET "id" = "id" WHERE false`,
    `DELETE FROM ${table} WHERE false`,
    `TRUNCATE TABLE ${table}`,
  ]) {
    await assertDenied(client, sql)
  }
}

async function assertForeignTablesDenied(client: Client, role: RuntimeRole): Promise<void> {
  for (const entry of entriesForOtherRoles(role)) await assertForeignTableDenied(client, entry, role)
  for (const schema of ['auth', 'business'] as const) {
    await assertDenied(client, `SELECT * FROM "${schema}"."_prisma_migrations" LIMIT 1`)
    await assertDenied(client, `DELETE FROM "${schema}"."_prisma_migrations" WHERE false`)
  }
}

async function assertDdlDenied(client: Client, role: RuntimeRole): Promise<void> {
  for (const schema of ['auth', 'business', 'public'] as const) {
    await assertDenied(client, `CREATE TABLE "${schema}"."probe_${role}" ("id" integer)`)
  }
  await assertDenied(client, `CREATE SCHEMA "probe_${role}"`)
  for (const migrator of Object.values(MIGRATOR_ROLES)) {
    await assertDenied(client, `SET ROLE "${migrator}"`)
  }
}

export async function assertRuntimeRoleBoundary(
  adminUrl: string,
  database: string,
  passwords: RolePasswords,
): Promise<void> {
  for (const role of RUNTIME_ROLE_NAMES) {
    const schema = role === 'auth_app' ? 'auth' : 'business'
    const client = await connectClient(roleUrl(adminUrl, database, passwords, role, schema))
    try {
      await assertRoleAttributes(client, role, false)
      await assertOwnTableAccess(client, role)
      await assertForeignTablesDenied(client, role)
      await assertDdlDenied(client, role)
    } finally {
      await client.end()
    }
  }
}

async function assertMigratorOwnDdl(client: Client, schema: Domain): Promise<void> {
  await client.query('BEGIN')
  try {
    await client.query(`CREATE TABLE "${schema}"."probe_migrator_ddl" ("id" integer)`)
    const created = await client.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'probe_migrator_ddl'",
      [schema],
    )
    assert.equal(created.rowCount, 1, `${schema} 迁移角色应能在自身 schema 建表`)
  } finally {
    await client.query('ROLLBACK')
  }
}

async function assertMigratorBoundary(
  domain: Domain,
  adminUrl: string,
  database: string,
  passwords: RolePasswords,
) {
  const role = MIGRATOR_ROLES[domain]
  const other: Domain = domain === 'auth' ? 'business' : 'auth'
  const otherTable = other === 'auth' ? '"auth"."user"' : '"business"."projects"'
  const client = await connectClient(roleUrl(adminUrl, database, passwords, role, domain))
  try {
    await assertRoleAttributes(client, role, true)
    await assertMigratorOwnDdl(client, domain)
    await assertDenied(client, `SELECT * FROM ${otherTable} LIMIT 1`)
    await assertDenied(client, `CREATE TABLE "${other}"."probe_${domain}_migrator" ("id" integer)`)
    await assertDenied(client, `CREATE TABLE "public"."probe_${domain}_migrator" ("id" integer)`)
    for (const runtime of Object.values(RUNTIME_ROLES)) {
      await assertDenied(client, `SET ROLE "${runtime}"`)
    }
  } finally {
    await client.end()
  }
}

export async function assertMigrationRoleBoundary(
  adminUrl: string,
  database: string,
  passwords: RolePasswords,
): Promise<void> {
  await assertMigratorBoundary('auth', adminUrl, database, passwords)
  await assertMigratorBoundary('business', adminUrl, database, passwords)
  const admin = await connectClient(
    connectionUrl(adminUrl, {
      username: 'postgres',
      password: new URL(adminUrl).password,
      database,
    }),
  )
  try {
    for (const domain of ['auth', 'business'] as const) {
      const result = await admin.query<{ tableowner: string }>(
        `SELECT tableowner FROM pg_tables WHERE schemaname = $1 AND tablename = '_prisma_migrations'`,
        [domain],
      )
      assert.equal(result.rows[0]?.tableowner, MIGRATOR_ROLES[domain], `${domain} 迁移记录应由迁移角色所有`)
    }
  } finally {
    await admin.end()
  }
}

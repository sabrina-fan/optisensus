import { Client, escapeIdentifier, escapeLiteral } from 'pg'
import { UnsafeTestSpaceError } from './errors.mts'
import { ROLE_NAMES, type RolePasswords } from './roles.mts'
import { databaseAdminUrl } from './urls.mts'

export const DATABASE_MARKER = 'optisensus:test-space'
export const TEST_DATABASE_PATTERN = /^optisensus_test_[a-z0-9_]+$/
const MAX_IDENTIFIER_LENGTH = 63

export function assertTestDatabaseName(database: string): void {
  if (database.length > MAX_IDENTIFIER_LENGTH || !TEST_DATABASE_PATTERN.test(database)) {
    throw new UnsafeTestSpaceError(
      `拒绝操作数据库 ${database}：测试库名须匹配 optisensus_test_[a-z0-9_]+ 且不超过 63 字符`,
    )
  }
}

export async function bootstrapClusterRoles(adminUrl: string, passwords: RolePasswords): Promise<void> {
  const admin = new Client({ connectionString: adminUrl })
  await admin.connect()
  try {
    const existing = await admin.query<{ rolname: string }>(
      'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])',
      [[...ROLE_NAMES]],
    )
    const present = new Set(existing.rows.map((row) => row.rolname))
    for (const role of ROLE_NAMES) {
      const attributes = `LOGIN PASSWORD ${escapeLiteral(passwords[role])} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT`
      const identifier = escapeIdentifier(role)
      if (present.has(role)) {
        await admin.query(`ALTER ROLE ${identifier} ${attributes}`)
      } else {
        await admin.query(`CREATE ROLE ${identifier} ${attributes}`)
      }
    }
  } finally {
    await admin.end()
  }
}

export async function createTestDatabase(adminUrl: string, database: string): Promise<void> {
  assertTestDatabaseName(database)
  const admin = new Client({ connectionString: adminUrl })
  await admin.connect()
  try {
    const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database])
    if ((existing.rowCount ?? 0) > 0) {
      throw new UnsafeTestSpaceError(`拒绝复用已存在的数据库 ${database}，须使用新的测试库名`)
    }
    await admin.query(`CREATE DATABASE ${escapeIdentifier(database)}`)
    await admin.query(
      `COMMENT ON DATABASE ${escapeIdentifier(database)} IS ${escapeLiteral(DATABASE_MARKER)}`,
    )
  } finally {
    await admin.end()
  }
}

export async function assertTestDatabaseMarker(adminUrl: string, database: string): Promise<void> {
  assertTestDatabaseName(database)
  const admin = new Client({ connectionString: adminUrl })
  await admin.connect()
  try {
    const result = await admin.query<{ marker: string | null }>(
      "SELECT shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname = $1",
      [database],
    )
    if (result.rows.length === 0) {
      throw new UnsafeTestSpaceError(`拒绝操作不存在的测试数据库 ${database}`)
    }
    const marker = result.rows[0]?.marker
    if (marker !== DATABASE_MARKER) {
      throw new UnsafeTestSpaceError(`拒绝操作数据库 ${database}：缺少测试库标记 ${DATABASE_MARKER}`)
    }
  } finally {
    await admin.end()
  }
}

export async function dropTestDatabase(adminUrl: string, database: string): Promise<void> {
  await assertTestDatabaseMarker(adminUrl, database)
  const admin = new Client({ connectionString: adminUrl })
  await admin.connect()
  try {
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
      [database],
    )
    await admin.query(`DROP DATABASE ${escapeIdentifier(database)}`)
  } finally {
    await admin.end()
  }
}

export async function createDomainSchemas(client: Client): Promise<void> {
  await client.query('CREATE SCHEMA "auth" AUTHORIZATION "auth_migrator"')
  await client.query('CREATE SCHEMA "business" AUTHORIZATION "business_migrator"')
  await client.query('GRANT USAGE ON SCHEMA "auth" TO "auth_app"')
  await client.query(
    'GRANT USAGE ON SCHEMA "business" TO "identity_app", "project_app", "assets_app", "templates_app", "canvas_app", "books_app", "imports_app", "delivery_app", "library_app", "gallery_app", "observability_app", "jm_app", "workflows_app"',
  )
}

export async function recreateDomainSchemas(client: Client): Promise<void> {
  await client.query('DROP SCHEMA "auth" CASCADE')
  await client.query('DROP SCHEMA "business" CASCADE')
  await createDomainSchemas(client)
}

export async function bootstrapDatabase(adminUrl: string, database: string): Promise<void> {
  const client = new Client({ connectionString: databaseAdminUrl(adminUrl, database) })
  await client.connect()
  try {
    const result = await client.query<{ name: string }>('SELECT current_database() AS name')
    const name = result.rows[0]?.name
    if (name === undefined) throw new Error('无法读取当前数据库名')
    const identifier = escapeIdentifier(name)
    const roles = ROLE_NAMES.map((role) => escapeIdentifier(role)).join(', ')
    await client.query(`REVOKE ALL ON DATABASE ${identifier} FROM PUBLIC`)
    await client.query(`GRANT CONNECT ON DATABASE ${identifier} TO ${roles}`)
    await client.query('REVOKE ALL ON SCHEMA "public" FROM PUBLIC')
    await createDomainSchemas(client)
  } finally {
    await client.end()
  }
}

export async function testDatabaseExists(adminUrl: string, database: string): Promise<boolean> {
  if (database.length === 0 || database.length > MAX_IDENTIFIER_LENGTH) return false
  const admin = new Client({ connectionString: adminUrl })
  await admin.connect()
  try {
    const result = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database])
    return result.rows.length > 0
  } finally {
    await admin.end()
  }
}

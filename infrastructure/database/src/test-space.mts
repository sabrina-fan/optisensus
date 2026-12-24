import { Client } from 'pg'
import {
  assertTestDatabaseMarker,
  bootstrapClusterRoles,
  bootstrapDatabase,
  createTestDatabase,
  recreateDomainSchemas,
} from './bootstrap.mts'
import { UnsafeTestSpaceError } from './errors.mts'
import { seedSyntheticBatch, type SyntheticBatch } from './fixture.mts'
import { migrateAll } from './migrate.mts'
import { createRuntimeDatabase } from './prisma.mts'
import {
  MIGRATION_ENV_KEYS,
  MIGRATOR_ROLES,
  MODULE_DOMAINS,
  RUNTIME_ENV_KEYS,
  RUNTIME_ROLES,
  type Domain,
  type RolePasswords,
  type RuntimeModule,
} from './roles.mts'
import { connectionUrl, databaseAdminUrl } from './urls.mts'

const RUNTIME_MODULES: readonly RuntimeModule[] = [
  'auth',
  'identity',
  'project',
  'assets',
  'templates',
  'canvas',
  'books',
  'imports',
  'delivery',
  'library',
  'gallery',
  'observability',
  'jm',
  'workflows',
]
const DOMAINS: readonly Domain[] = ['auth', 'business']

export type TestSpace = {
  database: string
  runtimeEnv: Record<string, string>
  migrationEnv: Record<string, string>
  batch: SyntheticBatch
}

export type ProvisionTestSpaceOptions = {
  adminUrl: string
  database: string
  passwords: RolePasswords
  batch: SyntheticBatch
}

export function buildRuntimeEnv(
  adminUrl: string,
  database: string,
  passwords: RolePasswords,
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const module of RUNTIME_MODULES) {
    const role = RUNTIME_ROLES[module]
    env[RUNTIME_ENV_KEYS[module]] = connectionUrl(adminUrl, {
      username: role,
      password: passwords[role],
      database,
      schema: MODULE_DOMAINS[module],
    })
  }
  return env
}

export function buildMigrationEnv(
  adminUrl: string,
  database: string,
  passwords: RolePasswords,
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const domain of DOMAINS) {
    const role = MIGRATOR_ROLES[domain]
    env[MIGRATION_ENV_KEYS[domain]] = connectionUrl(adminUrl, {
      username: role,
      password: passwords[role],
      database,
      schema: domain,
    })
  }
  return env
}

const CROSS_SCHEMA_DEPENDENCY_SQL = `
WITH target AS (
  SELECT c.oid
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('auth', 'business')
)
SELECT DISTINCT 'view' AS kind, n.nspname AS schema_name, c.relname AS object_name
FROM pg_depend d
JOIN pg_rewrite rw ON rw.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
JOIN pg_class c ON c.oid = rw.ev_class
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE d.refclassid = 'pg_class'::regclass
  AND d.refobjid IN (SELECT oid FROM target)
  AND n.nspname NOT IN ('auth', 'business')
UNION ALL
SELECT DISTINCT 'constraint', n.nspname, rel.relname || '.' || con.conname
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_namespace n ON n.oid = rel.relnamespace
WHERE con.confrelid IN (SELECT oid FROM target)
  AND n.nspname NOT IN ('auth', 'business')
UNION ALL
SELECT DISTINCT 'default', n.nspname, c.relname || '.' || a.attname
FROM pg_depend d
JOIN pg_attrdef ad ON ad.oid = d.objid AND d.classid = 'pg_attrdef'::regclass
JOIN pg_class c ON c.oid = ad.adrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
WHERE d.refclassid = 'pg_class'::regclass
  AND d.refobjid IN (SELECT oid FROM target)
  AND n.nspname NOT IN ('auth', 'business')
UNION ALL
SELECT DISTINCT 'function', n.nspname, p.proname
FROM pg_depend d
JOIN pg_proc p ON p.oid = d.objid AND d.classid = 'pg_proc'::regclass
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE d.refclassid = 'pg_class'::regclass
  AND d.refobjid IN (SELECT oid FROM target)
  AND n.nspname NOT IN ('auth', 'business')
`

const EXTERNAL_OBJECTS_SQL = `
SELECT n.nspname::text || '.' || c.relname::text || ':' || c.relkind::text AS key
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('auth', 'business', 'pg_catalog', 'information_schema', 'pg_toast')
  AND n.nspname NOT LIKE 'pg_temp_%'
  AND n.nspname NOT LIKE 'pg_toast_temp_%'
UNION ALL
SELECT n.nspname::text || '.' || c.relname::text || '.' || con.conname::text || ':constraint' AS key
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname NOT IN ('auth', 'business', 'pg_catalog', 'information_schema', 'pg_toast')
  AND n.nspname NOT LIKE 'pg_temp_%'
  AND n.nspname NOT LIKE 'pg_toast_temp_%'
UNION ALL
SELECT n.nspname::text || '.' || p.proname::text || '(' || pg_get_function_identity_arguments(p.oid) || '):function' AS key
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT IN ('auth', 'business', 'pg_catalog', 'information_schema', 'pg_toast')
  AND n.nspname NOT LIKE 'pg_temp_%'
  AND n.nspname NOT LIKE 'pg_toast_temp_%'
`

type DependencyRow = {
  kind: string
  schema_name: string
  object_name: string
}

export async function listCrossSchemaDependencies(client: Client): Promise<string[]> {
  const result = await client.query<DependencyRow>(CROSS_SCHEMA_DEPENDENCY_SQL)
  return result.rows.map((row) => `${row.kind}:${row.schema_name}.${row.object_name}`)
}

async function externalObjects(client: Client): Promise<Set<string>> {
  const result = await client.query<{ key: string }>(EXTERNAL_OBJECTS_SQL)
  return new Set(result.rows.map((row) => row.key))
}

async function recreateTestSchemasSafely(adminUrl: string, database: string): Promise<void> {
  const client = new Client({ connectionString: databaseAdminUrl(adminUrl, database) })
  await client.connect()
  try {
    const dependencies = await listCrossSchemaDependencies(client)
    if (dependencies.length > 0) {
      throw new UnsafeTestSpaceError(`测试空间重建被拒绝：存在跨区依赖 ${dependencies.join(', ')}`)
    }
    const before = await externalObjects(client)
    await client.query('BEGIN')
    try {
      await recreateDomainSchemas(client)
      const after = await externalObjects(client)
      const removed = [...before].filter((key) => !after.has(key))
      if (removed.length > 0) {
        throw new UnsafeTestSpaceError(`测试空间重建被拒绝：存在跨区依赖 ${removed.join(', ')}`)
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  } finally {
    await client.end()
  }
}

async function migrateAndSeed(
  adminUrl: string,
  database: string,
  passwords: RolePasswords,
  batch: SyntheticBatch,
): Promise<TestSpace> {
  const migrationEnv = buildMigrationEnv(adminUrl, database, passwords)
  const runtimeEnv = buildRuntimeEnv(adminUrl, database, passwords)
  await migrateAll(migrationEnv)
  const db = await createRuntimeDatabase(runtimeEnv)
  try {
    await seedSyntheticBatch(db, batch)
  } finally {
    await db.disconnect()
  }
  return { database, runtimeEnv, migrationEnv, batch }
}

export async function provisionTestSpace(options: ProvisionTestSpaceOptions): Promise<TestSpace> {
  const { adminUrl, database, passwords, batch } = options
  await createTestDatabase(adminUrl, database)
  await bootstrapClusterRoles(adminUrl, passwords)
  await bootstrapDatabase(adminUrl, database)
  return migrateAndSeed(adminUrl, database, passwords, batch)
}

export async function rebuildTestSpace(options: ProvisionTestSpaceOptions): Promise<TestSpace> {
  const { adminUrl, database, passwords, batch } = options
  await assertTestDatabaseMarker(adminUrl, database)
  await recreateTestSchemasSafely(adminUrl, database)
  return migrateAndSeed(adminUrl, database, passwords, batch)
}

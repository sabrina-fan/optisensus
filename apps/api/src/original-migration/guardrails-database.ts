import {
  RUNTIME_ENV_KEYS,
  RUNTIME_ROLES,
  TEST_DATABASE_PATTERN,
  assertTestDatabaseMarker,
  connectGeneratedClient,
  type RuntimeModule,
} from '@optisensus/database'
import { isAllowedServerHost, isLoopbackHost, normalizeHost, safeError } from './guardrails-common.ts'

const REQUIRED_DATABASE_MODULES: readonly RuntimeModule[] = [
  'identity',
  'project',
  'canvas',
  'assets',
  'books',
  'jm',
  'workflows',
]

export type MigrationDatabaseEntry = {
  readonly module: RuntimeModule
  readonly envKey: string
  readonly url: string
  readonly host: string
  readonly port: number
  readonly database: string
  readonly role: string
}

export type MigrationDatabaseSpec = {
  readonly entries: readonly MigrationDatabaseEntry[]
  readonly host: string
  readonly port: number
  readonly database: string
}

function decodeDatabase(parsed: URL): string {
  let database: string
  try {
    database = decodeURIComponent(parsed.pathname.replace(/^\//u, ''))
  } catch {
    safeError('MIGRATION_DATABASE_URL_INVALID')
  }
  if (database.length === 0 || database.length > 63 || !TEST_DATABASE_PATTERN.test(database))
    safeError('MIGRATION_DATABASE_NAME_INVALID')
  return database
}

function parsePort(parsed: URL): number {
  const port = parsed.port.length === 0 ? 5432 : Number(parsed.port)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) safeError('MIGRATION_DATABASE_URL_INVALID')
  return port
}

function decodeRole(parsed: URL, module: RuntimeModule): string {
  let role: string
  try {
    role = decodeURIComponent(parsed.username)
  } catch {
    safeError('MIGRATION_DATABASE_URL_INVALID')
  }
  if (role !== RUNTIME_ROLES[module]) safeError('MIGRATION_DATABASE_ROLE_MISMATCH')
  return role
}

function parseDatabaseUrl(raw: string, module: RuntimeModule, envKey: string): MigrationDatabaseEntry {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    safeError('MIGRATION_DATABASE_URL_INVALID')
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:')
    safeError('MIGRATION_DATABASE_URL_INVALID')
  if (!isLoopbackHost(parsed.hostname)) safeError('MIGRATION_DATABASE_HOST_NOT_LOCAL')
  return {
    module,
    envKey,
    url: raw,
    host: normalizeHost(parsed.hostname),
    port: parsePort(parsed),
    database: decodeDatabase(parsed),
    role: decodeRole(parsed, module),
  }
}

function requiredEntries(env: Readonly<Record<string, string | undefined>>): MigrationDatabaseEntry[] {
  return REQUIRED_DATABASE_MODULES.map((module) => {
    const envKey = RUNTIME_ENV_KEYS[module]
    const raw = env[envKey]
    if (typeof raw !== 'string' || raw.length === 0) safeError('MIGRATION_DATABASE_ENV_MISSING')
    return parseDatabaseUrl(raw, module, envKey)
  })
}

function optionalEntries(env: Readonly<Record<string, string | undefined>>): MigrationDatabaseEntry[] {
  const entries: MigrationDatabaseEntry[] = []
  for (const [module, envKey] of Object.entries(RUNTIME_ENV_KEYS) as [RuntimeModule, string][]) {
    if (REQUIRED_DATABASE_MODULES.includes(module)) continue
    const raw = env[envKey]
    if (typeof raw !== 'string' || raw.length === 0) continue
    entries.push(parseDatabaseUrl(raw, module, envKey))
  }
  return entries
}

function assertSameDatabase(entries: readonly MigrationDatabaseEntry[]): MigrationDatabaseSpec {
  const first = entries[0]
  if (first === undefined) safeError('MIGRATION_DATABASE_ENV_MISSING')
  for (const entry of entries) {
    if (entry.database !== first.database) safeError('MIGRATION_DATABASE_CROSS_DB')
    if (entry.port !== first.port) safeError('MIGRATION_DATABASE_CROSS_PORT')
    if (entry.host !== first.host) safeError('MIGRATION_DATABASE_CROSS_HOST')
  }
  return { entries, host: first.host, port: first.port, database: first.database }
}

export function validateMigrationDatabaseEnv(
  env: Readonly<Record<string, string | undefined>>,
): MigrationDatabaseSpec {
  return assertSameDatabase([...requiredEntries(env), ...optionalEntries(env)])
}

type QueryClient = {
  $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>
  $disconnect(): Promise<void>
}

type ProbeRow = {
  database: string
  role: string
  host: string
  port: number
}

function probeHost(row: ProbeRow): string {
  return (
    row.host
      .split('/')[0]
      ?.replace(/^\[|\]$/gu, '')
      .toLowerCase() ?? ''
  )
}

function assertProbeLocation(entry: MigrationDatabaseEntry, serverHost: string, serverPort: number) {
  if (!isAllowedServerHost(serverHost)) safeError('MIGRATION_DATABASE_PROBE_HOST_INVALID')
  if (!Number.isSafeInteger(serverPort) || serverPort < 1 || serverPort > 65535)
    safeError('MIGRATION_DATABASE_CROSS_PORT')
  if (isLoopbackHost(serverHost) && serverPort !== entry.port) safeError('MIGRATION_DATABASE_CROSS_PORT')
}

function assertProbeIdentity(entry: MigrationDatabaseEntry, row: ProbeRow): void {
  if (row.database !== entry.database) safeError('MIGRATION_DATABASE_CROSS_DB')
  if (row.role !== entry.role) safeError('MIGRATION_DATABASE_ROLE_MISMATCH')
  assertProbeLocation(entry, probeHost(row), Number(row.port))
}

async function probeEntry(entry: MigrationDatabaseEntry): Promise<void> {
  let client: QueryClient | undefined
  try {
    client = (await connectGeneratedClient('business', entry.url)) as unknown as QueryClient
    const rows = await client.$queryRaw<ProbeRow[]>`
      SELECT current_database()::text AS database,
             current_user::text AS role,
             COALESCE(inet_server_addr()::text, '') AS host,
             inet_server_port() AS port
    `
    const row = rows[0]
    if (row === undefined) safeError('MIGRATION_DATABASE_PROBE_FAILED')
    assertProbeIdentity(entry, row)
    try {
      await assertTestDatabaseMarker(entry.url, entry.database)
    } catch {
      safeError('MIGRATION_DATABASE_MARKER_INVALID')
    }
  } catch (error) {
    if (error instanceof Error && /^MIGRATION_[A-Z0-9_]+$/u.test(error.message)) throw error
    safeError('MIGRATION_DATABASE_PROBE_FAILED')
  } finally {
    await client?.$disconnect().catch(() => undefined)
  }
}

export async function probeMigrationDatabaseEnv(spec: MigrationDatabaseSpec): Promise<void> {
  for (const entry of spec.entries) await probeEntry(entry)
}

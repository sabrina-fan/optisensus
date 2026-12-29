import { lstat, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  RUNTIME_ENV_KEYS,
  RUNTIME_ROLES,
  TEST_DATABASE_PATTERN,
  assertTestDatabaseMarker,
  connectGeneratedClient,
  type RuntimeModule,
} from '@optisensus/database'
import type { AccessStore } from '../access-store.ts'
import { ownerNamespaceFor, type MigrationProjectMapping, type MigrationScope } from './types.ts'

const REQUIRED_DATABASE_MODULES: readonly RuntimeModule[] = [
  'identity',
  'project',
  'canvas',
  'assets',
  'books',
  'jm',
  'workflows',
]

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])
const REQUIRED_WORKBENCHES = ['ic', 'cy', 'jm'] as const

function safeError(code: string): never {
  throw new Error(code)
}

function normalizeHost(host: string): string {
  const normalized = host.replace(/^\[|\]$/gu, '').toLowerCase()
  return normalized === 'localhost' ? '127.0.0.1' : normalized
}

function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.replace(/^\[|\]$/gu, '').toLowerCase())
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255))
    return false
  const [a, b] = parts
  return a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)
}

function isAllowedServerHost(host: string): boolean {
  const normalized =
    host
      .split('/')[0]
      ?.replace(/^\[|\]$/gu, '')
      .toLowerCase() ?? ''
  return (
    isLoopbackHost(normalized) ||
    isPrivateIpv4(normalized) ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80:')
  )
}

function moduleForEnvKey(envKey: string): RuntimeModule | null {
  for (const [module, key] of Object.entries(RUNTIME_ENV_KEYS) as [RuntimeModule, string][]) {
    if (key === envKey) return module
  }
  return null
}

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

export function validateMigrationDatabaseEnv(
  env: Readonly<Record<string, string | undefined>>,
): MigrationDatabaseSpec {
  const entries: MigrationDatabaseEntry[] = []
  for (const module of REQUIRED_DATABASE_MODULES) {
    const envKey = RUNTIME_ENV_KEYS[module]
    const raw = env[envKey]
    if (typeof raw !== 'string' || raw.length === 0) safeError('MIGRATION_DATABASE_ENV_MISSING')
    let parsed: URL
    try {
      parsed = new URL(raw)
    } catch {
      safeError('MIGRATION_DATABASE_URL_INVALID')
    }
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:')
      safeError('MIGRATION_DATABASE_URL_INVALID')
    const host = normalizeHost(parsed.hostname)
    if (!isLoopbackHost(parsed.hostname)) safeError('MIGRATION_DATABASE_HOST_NOT_LOCAL')
    let database: string
    try {
      database = decodeURIComponent(parsed.pathname.replace(/^\//u, ''))
    } catch {
      safeError('MIGRATION_DATABASE_URL_INVALID')
    }
    if (database.length === 0 || database.length > 63 || !TEST_DATABASE_PATTERN.test(database))
      safeError('MIGRATION_DATABASE_NAME_INVALID')
    const port = parsed.port.length === 0 ? 5432 : Number(parsed.port)
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) safeError('MIGRATION_DATABASE_URL_INVALID')
    const role = decodeURIComponent(parsed.username)
    if (role !== RUNTIME_ROLES[module]) safeError('MIGRATION_DATABASE_ROLE_MISMATCH')
    entries.push({ module, envKey, url: raw, host, port, database, role })
  }
  for (const [envKey, raw] of Object.entries(env)) {
    if (typeof raw !== 'string' || raw.length === 0) continue
    const module = moduleForEnvKey(envKey)
    if (module === null || REQUIRED_DATABASE_MODULES.includes(module)) continue
    let parsed: URL
    try {
      parsed = new URL(raw)
    } catch {
      safeError('MIGRATION_DATABASE_URL_INVALID')
    }
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:')
      safeError('MIGRATION_DATABASE_URL_INVALID')
    if (!isLoopbackHost(parsed.hostname)) safeError('MIGRATION_DATABASE_HOST_NOT_LOCAL')
    let database: string
    try {
      database = decodeURIComponent(parsed.pathname.replace(/^\//u, ''))
    } catch {
      safeError('MIGRATION_DATABASE_URL_INVALID')
    }
    if (database.length === 0 || database.length > 63 || !TEST_DATABASE_PATTERN.test(database))
      safeError('MIGRATION_DATABASE_NAME_INVALID')
    const role = decodeURIComponent(parsed.username)
    if (role !== RUNTIME_ROLES[module]) safeError('MIGRATION_DATABASE_ROLE_MISMATCH')
    entries.push({
      module,
      envKey,
      url: raw,
      host: normalizeHost(parsed.hostname),
      port: parsed.port.length === 0 ? 5432 : Number(parsed.port),
      database,
      role,
    })
  }
  const first = entries[0]
  if (first === undefined) safeError('MIGRATION_DATABASE_ENV_MISSING')
  for (const entry of entries) {
    if (entry.database !== first.database) safeError('MIGRATION_DATABASE_CROSS_DB')
    if (entry.port !== first.port) safeError('MIGRATION_DATABASE_CROSS_PORT')
    if (entry.host !== first.host) safeError('MIGRATION_DATABASE_CROSS_HOST')
  }
  return { entries, host: first.host, port: first.port, database: first.database }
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

export async function probeMigrationDatabaseEnv(spec: MigrationDatabaseSpec): Promise<void> {
  for (const entry of spec.entries) {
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
      if (row.database !== entry.database) safeError('MIGRATION_DATABASE_CROSS_DB')
      if (row.role !== entry.role) safeError('MIGRATION_DATABASE_ROLE_MISMATCH')
      try {
        await assertTestDatabaseMarker(entry.url, entry.database)
      } catch {
        safeError('MIGRATION_DATABASE_MARKER_INVALID')
      }
      const serverHost =
        row.host
          .split('/')[0]
          ?.replace(/^\[|\]$/gu, '')
          .toLowerCase() ?? ''
      const serverPort = Number(row.port)
      if (!isAllowedServerHost(serverHost)) safeError('MIGRATION_DATABASE_PROBE_HOST_INVALID')
      if (!Number.isSafeInteger(serverPort) || serverPort < 1 || serverPort > 65535)
        safeError('MIGRATION_DATABASE_CROSS_PORT')
      if (isLoopbackHost(serverHost) && serverPort !== entry.port) safeError('MIGRATION_DATABASE_CROSS_PORT')
    } catch (error) {
      if (error instanceof Error && /^MIGRATION_[A-Z0-9_]+$/u.test(error.message)) throw error
      safeError('MIGRATION_DATABASE_PROBE_FAILED')
    } finally {
      await client?.$disconnect().catch(() => undefined)
    }
  }
}

export async function validateMigrationAccessScope(input: {
  access: Pick<AccessStore, 'workspaceById' | 'membershipFor' | 'entitlementsForWorkspace'>
  scope: MigrationScope
}): Promise<MigrationScope> {
  const { access, scope } = input
  const workspace = await access.workspaceById(scope.workspaceId).catch(() => null)
  if (workspace === null) safeError('MIGRATION_SCOPE_WORKSPACE_INVALID')
  const membership = await access.membershipFor(scope.workspaceId, scope.userId).catch(() => null)
  if (membership === null) safeError('MIGRATION_SCOPE_USER_INVALID')
  const entitlements = await access.entitlementsForWorkspace(scope.workspaceId).catch(() => [])
  const resolved: Partial<Record<'ic' | 'cy' | 'jm', string>> = {}
  for (const workbench of REQUIRED_WORKBENCHES) {
    const entitlement = entitlements.find((item) => item.workbench === workbench)
    if (entitlement === undefined) safeError('MIGRATION_SCOPE_ENTITLEMENT_MISSING')
    const role = membership.grants[entitlement.id]
    if (role === undefined || role === 'viewer') safeError('MIGRATION_SCOPE_GRANT_INVALID')
    const requested = scope.ownerNamespaces?.[workbench]
    if (requested !== undefined && requested !== entitlement.ownerNamespace)
      safeError('MIGRATION_SCOPE_NAMESPACE_MISMATCH')
    resolved[workbench] = entitlement.ownerNamespace
  }
  if (!Object.values(resolved).includes(scope.ownerNamespace)) safeError('MIGRATION_SCOPE_NAMESPACE_INVALID')
  return { ...scope, ownerNamespaces: resolved }
}

const PROJECT_SOURCE_WORKBENCH: Readonly<Record<string, 'ic' | 'cy' | 'jm'>> = {
  'ic-zip': 'ic',
  'ic-sqlite': 'ic',
  'cy-book-dir': 'cy',
  'cy-studio-project': 'cy',
  'cy-job': 'cy',
  'jm-task': 'jm',
  'script-video': 'ic',
}

export async function validateMigrationProjectMappings(input: {
  readonly access?: Pick<AccessStore, 'projectFor'> | undefined
  readonly scope: MigrationScope
  readonly mappings?: readonly MigrationProjectMapping[] | undefined
}): Promise<void> {
  const mappings = input.mappings ?? []
  if (mappings.length === 0) return
  if (input.access === undefined) safeError('MIGRATION_PROJECT_ACCESS_UNAVAILABLE')
  const sourceTargets = new Map<string, string>()
  for (const mapping of mappings) {
    if (!['ic', 'cy', 'jm'].includes(mapping.workbench)) safeError('MIGRATION_PROJECT_MAPPING_INVALID')
    if (mapping.sourceProjectId.length === 0 || mapping.projectId.length === 0) {
      safeError('MIGRATION_PROJECT_MAPPING_INVALID')
    }
    const expectedWorkbench = PROJECT_SOURCE_WORKBENCH[mapping.sourceKind]
    if (expectedWorkbench !== undefined && expectedWorkbench !== mapping.workbench) {
      safeError('MIGRATION_PROJECT_MAPPING_INVALID')
    }
    const sourceKey = `${mapping.workbench}\u0000${mapping.sourceKind}\u0000${mapping.sourceProjectId}`
    const prior = sourceTargets.get(sourceKey)
    if (prior !== undefined && prior !== mapping.projectId) {
      safeError('MIGRATION_PROJECT_MAPPING_CONFLICT')
    }
    sourceTargets.set(sourceKey, mapping.projectId)
    const ownerNamespace = ownerNamespaceFor(input.scope, mapping.workbench)
    const project = await input.access
      .projectFor(input.scope.workspaceId, mapping.workbench, ownerNamespace, mapping.projectId)
      .catch(() => null)
    if (project === null) safeError('MIGRATION_PROJECT_NOT_AUTHORIZED')
  }
}

function isSameOrInside(child: string, parent: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function overlaps(left: string, right: string): boolean {
  return isSameOrInside(left, right) || isSameOrInside(right, left)
}

async function canonicalPotentialPath(path: string): Promise<string> {
  const absolute = resolve(path)
  try {
    return await realpath(absolute)
  } catch {
    // Resolve the nearest existing ancestor so symlinked parent directories cannot hide overlap.
  }
  let current = absolute
  const tail: string[] = []
  while (true) {
    const parent = dirname(current)
    if (parent === current) return absolute
    tail.unshift(basename(current))
    current = parent
    try {
      return resolve(await realpath(current), ...tail)
    } catch {
      // Keep walking upward.
    }
  }
}

async function canonicalExistingSource(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch {
    safeError('MIGRATION_SOURCE_UNAVAILABLE')
  }
}

async function fileInodes(root: string, result: Set<string>): Promise<void> {
  const entryStat = await lstat(root)
  if (entryStat.isSymbolicLink()) return
  if (entryStat.isFile()) {
    result.add(`${entryStat.dev}:${entryStat.ino}`)
    return
  }
  if (!entryStat.isDirectory()) return
  const children = await readdir(root, { withFileTypes: true })
  for (const child of children) {
    await fileInodes(resolve(root, child.name), result)
  }
}

async function sourceFileInodes(sources: readonly string[]): Promise<Set<string>> {
  const inodes = new Set<string>()
  for (const source of sources) await fileInodes(source, inodes)
  return inodes
}

async function rejectLinkedOutput(path: string, inodes: ReadonlySet<string>): Promise<void> {
  let outputStat
  try {
    outputStat = await lstat(path)
  } catch {
    return
  }
  if (outputStat.isSymbolicLink()) safeError('MIGRATION_OUTPUT_SYMLINK_REJECTED')
  if (!outputStat.isFile()) return
  if (inodes.has(`${outputStat.dev}:${outputStat.ino}`)) safeError('MIGRATION_OUTPUT_HARDLINK_REJECTED')
}

async function rejectHardlinkToSource(
  path: string,
  inodes: ReadonlySet<string>,
  code: string,
): Promise<void> {
  let entryStat
  try {
    entryStat = await lstat(path)
  } catch {
    return
  }
  if (entryStat.isSymbolicLink() || !entryStat.isFile()) return
  if (inodes.has(`${entryStat.dev}:${entryStat.ino}`)) safeError(code)
}

export type MigrationPathIsolation = {
  readonly sources: readonly string[]
  readonly cacheDir?: string
  readonly ledgerFile: string
  readonly artifactsDir: string
  readonly objectStoreDir: string
  readonly output?: string
  readonly markdown?: string
}

export async function assertMigrationPathsIsolated(input: MigrationPathIsolation): Promise<void> {
  if (input.sources.length === 0) safeError('MIGRATION_SOURCE_REQUIRED')
  const sources: string[] = []
  for (const source of input.sources) {
    const canonical = await canonicalExistingSource(source)
    const sourceStat = await stat(canonical).catch(() => null)
    if (sourceStat === null || (!sourceStat.isFile() && !sourceStat.isDirectory()))
      safeError('MIGRATION_SOURCE_UNAVAILABLE')
    sources.push(canonical)
  }
  const cacheDir = input.cacheDir === undefined ? undefined : await canonicalPotentialPath(input.cacheDir)
  const ledgerFile = await canonicalPotentialPath(input.ledgerFile)
  const artifactsDir = await canonicalPotentialPath(input.artifactsDir)
  const objectStoreDir = await canonicalPotentialPath(input.objectStoreDir)
  for (const source of sources) {
    for (const target of [
      ...(cacheDir === undefined ? [] : [cacheDir]),
      ledgerFile,
      artifactsDir,
      objectStoreDir,
    ]) {
      if (overlaps(source, target)) safeError('MIGRATION_CACHE_OVERLAPS_SOURCE')
    }
  }
  if (
    overlaps(ledgerFile, artifactsDir) ||
    overlaps(ledgerFile, objectStoreDir) ||
    overlaps(artifactsDir, objectStoreDir)
  )
    safeError('MIGRATION_CACHE_PATH_OVERLAP')
  const inodes = await sourceFileInodes(sources)
  await rejectHardlinkToSource(input.ledgerFile, inodes, 'MIGRATION_LEDGER_HARDLINK_REJECTED')
  await rejectHardlinkToSource(input.artifactsDir, inodes, 'MIGRATION_ARTIFACTS_HARDLINK_REJECTED')
  await rejectHardlinkToSource(input.objectStoreDir, inodes, 'MIGRATION_OBJECT_STORE_HARDLINK_REJECTED')
  await rejectHardlinkToSource(
    join(input.objectStoreDir, 'object-store.sqlite'),
    inodes,
    'MIGRATION_OBJECT_STORE_HARDLINK_REJECTED',
  )
  if (input.cacheDir !== undefined)
    await rejectHardlinkToSource(input.cacheDir, inodes, 'MIGRATION_CACHE_HARDLINK_REJECTED')
  if (input.output !== undefined && input.markdown !== undefined) {
    const output = await canonicalPotentialPath(input.output)
    const markdown = await canonicalPotentialPath(input.markdown)
    if (output === markdown) safeError('MIGRATION_OUTPUT_DUPLICATE')
  }
  for (const raw of [input.output, input.markdown]) {
    if (raw === undefined) continue
    const output = await canonicalPotentialPath(raw)
    for (const source of sources) {
      if (overlaps(source, output)) safeError('MIGRATION_OUTPUT_OVERLAPS_SOURCE')
    }
    if (output === ledgerFile || overlaps(output, artifactsDir) || overlaps(output, objectStoreDir))
      safeError('MIGRATION_OUTPUT_OVERLAPS_CACHE')
    if (cacheDir !== undefined && overlaps(output, cacheDir)) safeError('MIGRATION_OUTPUT_OVERLAPS_CACHE')
    await rejectLinkedOutput(raw, inodes)
  }
  if (input.output !== undefined) await rejectLinkedOutput(input.output, inodes)
  if (input.markdown !== undefined) await rejectLinkedOutput(input.markdown, inodes)
}

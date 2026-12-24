import {
  MIGRATION_ENV_KEYS,
  MIGRATOR_ROLES,
  MODULE_DOMAINS,
  RUNTIME_ENV_KEYS,
  RUNTIME_ROLES,
  type Domain,
  type MigratorRole,
  type RuntimeModule,
  type RuntimeRole,
  type SchemaName,
} from './roles.mts'

export type EnvRecord = Readonly<Record<string, string | undefined>>

export type RuntimeConfig = {
  auth: string
  identity: string
  project: string
  assets: string
  templates: string
  canvas: string
  books: string
  imports: string
  delivery: string
  library: string
  gallery: string
  observability: string
  jm: string
  workflows: string
}

export type MigrationConfig = {
  auth: string
  business: string
}

export class DatabaseConfigError extends Error {
  override readonly name = 'DatabaseConfigError'
}

type ExpectedRole = {
  kind: 'runtime' | 'migration'
  envKey: string
  role: RuntimeRole | MigratorRole
  schema: SchemaName
}

function invalid(envKey: string, reason: string): never {
  throw new DatabaseConfigError(`配置错误 ${envKey}: ${reason}`)
}

function parseUrl(raw: string, envKey: string): URL {
  try {
    return new URL(raw)
  } catch {
    return invalid(envKey, '须为有效 URL')
  }
}

function validateShape(url: URL, envKey: string): void {
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    invalid(envKey, '仅支持 postgresql 连接串')
  }
  if (url.hash) invalid(envKey, '不能包含片段')
  if (!url.hostname) invalid(envKey, '缺少主机')
  if (!url.password) invalid(envKey, '缺少数据库密码')
  if (!url.pathname || url.pathname === '/' || url.pathname.slice(1).includes('/')) {
    invalid(envKey, '缺少数据库名')
  }
}

function validateRole(username: string, expected: ExpectedRole): void {
  const migrator = (Object.values(MIGRATOR_ROLES) as string[]).includes(username)
  if (expected.kind === 'runtime' && migrator) invalid(expected.envKey, `运行时不接受迁移角色 ${username}`)
  if (expected.kind === 'migration' && !migrator) {
    invalid(expected.envKey, `迁移配置只接受迁移角色，拒绝 ${username}`)
  }
  if (username !== expected.role) {
    invalid(expected.envKey, `连接角色不匹配，须为 ${expected.role}`)
  }
}

function validateSchema(url: URL, expected: ExpectedRole): void {
  const schema = url.searchParams.get('schema')
  if (schema !== expected.schema) invalid(expected.envKey, `schema 须为 ${expected.schema}`)
}

function parseConnection(raw: string | undefined, expected: ExpectedRole): string {
  const value = raw?.trim()
  if (!value) throw new DatabaseConfigError(`缺少环境变量 ${expected.envKey}`)
  const url = parseUrl(value, expected.envKey)
  validateShape(url, expected.envKey)
  validateRole(decodeURIComponent(url.username), expected)
  validateSchema(url, expected)
  return value
}

function runtimeExpected(module: RuntimeModule): ExpectedRole {
  const domain = MODULE_DOMAINS[module]
  return {
    kind: 'runtime',
    envKey: RUNTIME_ENV_KEYS[module],
    role: RUNTIME_ROLES[module],
    schema: domain,
  }
}

function migrationExpected(domain: Domain): ExpectedRole {
  return {
    kind: 'migration',
    envKey: MIGRATION_ENV_KEYS[domain],
    role: MIGRATOR_ROLES[domain],
    schema: domain,
  }
}

function resolveRuntimeModule(env: EnvRecord, module: RuntimeModule): string {
  return parseConnection(env[RUNTIME_ENV_KEYS[module]], runtimeExpected(module))
}

export function resolveRuntimeConfig(env: EnvRecord): RuntimeConfig {
  return {
    auth: resolveRuntimeModule(env, 'auth'),
    identity: resolveRuntimeModule(env, 'identity'),
    project: resolveRuntimeModule(env, 'project'),
    assets: resolveRuntimeModule(env, 'assets'),
    templates: resolveRuntimeModule(env, 'templates'),
    canvas: resolveRuntimeModule(env, 'canvas'),
    books: resolveRuntimeModule(env, 'books'),
    imports: resolveRuntimeModule(env, 'imports'),
    delivery: resolveRuntimeModule(env, 'delivery'),
    library: resolveRuntimeModule(env, 'library'),
    gallery: resolveRuntimeModule(env, 'gallery'),
    observability: resolveRuntimeModule(env, 'observability'),
    jm: resolveRuntimeModule(env, 'jm'),
    workflows: resolveRuntimeModule(env, 'workflows'),
  }
}

export function resolveRuntimeUrl(module: RuntimeModule, raw: string | undefined): string {
  return parseConnection(raw, runtimeExpected(module))
}

export function resolveAuthRuntimeUrl(raw: string | undefined): string {
  return resolveRuntimeUrl('auth', raw)
}

function resolveMigrationDomain(env: EnvRecord, domain: Domain): string {
  return parseConnection(env[MIGRATION_ENV_KEYS[domain]], migrationExpected(domain))
}

export function resolveMigrationConfig(env: EnvRecord): MigrationConfig {
  return {
    auth: resolveMigrationDomain(env, 'auth'),
    business: resolveMigrationDomain(env, 'business'),
  }
}

import type { KeyObject } from 'node:crypto'
import { resolveAuthRuntimeUrl, resolveRuntimeUrl } from '@optisensus/database'
import {
  parseEd25519Key,
  resolvePlatformAdminJwtConfig,
  type PlatformAdminJwtConfig,
} from './platform-admin-config.ts'

export type { PlatformAdminJwtConfig }

const FORBIDDEN_BUSINESS_SCOPES = ['model.admin', 'media.worker', 'storage.admin'] as const

export type ServiceJwtConfig = {
  privateKey: KeyObject
  keyId: string
  issuer: string
  audience: string
  clientId: string
  environment?: string
  tenantId: string
  ownerNamespace: string
  scope: string
  ttlSeconds: number
}

export type IdentityConfig = {
  auth: {
    databaseUrl: string | undefined
    sessionSecret: string | undefined
    adminBootstrap: {
      enabled: boolean
      token: string | undefined
    }
    adminSessionTtlSeconds: number
    webBaseUrl: string
    cookieSecure: boolean
    sessionTtlSeconds: number
    resetTtlSeconds: number
  }
  serviceJwt: ServiceJwtConfig | undefined
  platformAdminJwt: PlatformAdminJwtConfig | undefined
  access: {
    identityDatabaseUrl: string | undefined
    projectDatabaseUrl: string | undefined
    assetsDatabaseUrl: string | undefined
    templatesDatabaseUrl: string | undefined
    canvasDatabaseUrl: string | undefined
    booksDatabaseUrl: string | undefined
    importsDatabaseUrl: string | undefined
    deliveryDatabaseUrl: string | undefined
    libraryDatabaseUrl: string | undefined
    galleryDatabaseUrl: string | undefined
    observabilityDatabaseUrl: string | undefined
    jmDatabaseUrl: string | undefined
    workflowsDatabaseUrl: string | undefined
  }
}

export class IdentityConfigError extends Error {
  override readonly name = 'IdentityConfigError'
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status = 503) {
    super(message)
    this.code = code
    this.status = status
  }
}

type Env = Readonly<Record<string, string | undefined>>

function configError(name: string, reason: string): never {
  throw new IdentityConfigError('INVALID_CONFIG', `配置错误 ${name}: ${reason}`, 500)
}

function integerValue(
  raw: string | undefined,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (raw === undefined || raw.trim() === '') return fallback
  if (!/^\d+$/u.test(raw.trim())) configError(name, `须为 ${minimum}-${maximum} 的整数`)
  const value = Number(raw.trim())
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    configError(name, `须为 ${minimum}-${maximum} 的整数`)
  }
  return value
}

function parseHttpUrl(raw: string, name: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return configError(name, '须为有效 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    configError(name, '仅支持 http 或 https')
  }
  return url
}

function assertUrlHasNoCredential(url: URL, name: string): void {
  if (url.username || url.password) configError(name, '不能包含凭据')
}

function assertUrlHasNoQuery(url: URL, name: string): void {
  if (url.search || url.hash) configError(name, '不能包含查询或片段')
}

function webBaseUrl(env: Env): string {
  const raw =
    env.OPTISENSUS_PUBLIC_WEB_URL?.trim() || env.OPTISENSUS_WEB_BASE_URL?.trim() || 'http://127.0.0.1:3000'
  const name = 'OPTISENSUS_PUBLIC_WEB_URL'
  const url = parseHttpUrl(raw, name)
  assertUrlHasNoCredential(url, name)
  assertUrlHasNoQuery(url, name)
  return url.toString().replace(/\/+$/u, '')
}

function booleanValue(raw: string | undefined, name: string, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback
  if (raw.trim() === 'true') return true
  if (raw.trim() === 'false') return false
  configError(name, '仅支持 true 或 false')
}

function decodePrivateKey(raw: string): string {
  const trimmed = raw.trim().replaceAll('\\n', '\n')
  if (trimmed.includes('-----BEGIN')) return trimmed
  try {
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim()
    if (decoded.includes('-----BEGIN')) return decoded
  } catch {
    // 非 Base64 时交给 createPrivateKey 给出统一错误。
  }
  return trimmed
}

function nonEmpty(raw: string | undefined, name: string, fallback: string): string {
  const value = raw === undefined ? fallback : raw.trim()
  if (value.length === 0) configError(name, '不能为空')
  return value
}

function keyIdValue(raw: string | undefined): string {
  const value = raw === undefined ? 'primary' : raw.trim()
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(value)) {
    configError('OPTISENSUS_SERVICE_JWT_KEY_ID', '须为 1-128 字符且不含空白')
  }
  return value
}

const configHelpers = {
  configError,
  nonEmpty,
  optionalLabel,
  integerValue,
  decodePrivateKey,
}

function readBusinessScope(env: Env): string {
  const scope = nonEmpty(env.OPTISENSUS_SERVICE_JWT_SCOPE, 'OPTISENSUS_SERVICE_JWT_SCOPE', 'platform.probe')
  const forbidden = FORBIDDEN_BUSINESS_SCOPES.find((item) => scope.split(/\s+/u).includes(item))
  if (forbidden !== undefined) {
    configError('OPTISENSUS_SERVICE_JWT_SCOPE', `业务服务身份禁止配置 ${forbidden}，请使用独立服务身份`)
  }
  return scope
}

function serviceJwtConfig(env: Env): ServiceJwtConfig | undefined {
  const ttlSeconds = integerValue(
    env.OPTISENSUS_SERVICE_JWT_TTL_SECONDS,
    'OPTISENSUS_SERVICE_JWT_TTL_SECONDS',
    30,
    1,
    300,
  )
  const environment = optionalLabel(
    env.OPTISENSUS_SERVICE_JWT_ENVIRONMENT,
    'OPTISENSUS_SERVICE_JWT_ENVIRONMENT',
  )
  const raw =
    env.OPTISENSUS_SERVICE_JWT_PRIVATE_KEY_BASE64?.trim() || env.OPTISENSUS_SERVICE_JWT_PRIVATE_KEY?.trim()
  if (!raw) return undefined
  const privateKey = parseEd25519Key(raw, 'OPTISENSUS_SERVICE_JWT_PRIVATE_KEY', configHelpers)
  return {
    privateKey,
    keyId: keyIdValue(env.OPTISENSUS_SERVICE_JWT_KEY_ID),
    issuer: nonEmpty(env.OPTISENSUS_SERVICE_JWT_ISSUER, 'OPTISENSUS_SERVICE_JWT_ISSUER', 'optisensus-api'),
    audience: nonEmpty(
      env.OPTISENSUS_SERVICE_JWT_AUDIENCE,
      'OPTISENSUS_SERVICE_JWT_AUDIENCE',
      'tc-agent-runtime',
    ),
    clientId: nonEmpty(
      env.OPTISENSUS_SERVICE_JWT_CLIENT_ID,
      'OPTISENSUS_SERVICE_JWT_CLIENT_ID',
      'optisensus-business-api',
    ),
    ...(environment === undefined ? {} : { environment }),
    tenantId: nonEmpty(
      env.OPTISENSUS_SERVICE_JWT_TENANT_ID,
      'OPTISENSUS_SERVICE_JWT_TENANT_ID',
      'synthetic-tenant',
    ),
    ownerNamespace: nonEmpty(
      env.OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE,
      'OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE',
      'synthetic-owner',
    ),
    scope: readBusinessScope(env),
    ttlSeconds,
  }
}

function optionalDatabaseUrl(env: Env): string | undefined {
  const raw = env.OPTISENSUS_AUTH_DATABASE_URL?.trim()
  if (!raw) return undefined
  try {
    return resolveAuthRuntimeUrl(raw)
  } catch (error) {
    return configError('OPTISENSUS_AUTH_DATABASE_URL', error instanceof Error ? error.message : '连接串无效')
  }
}

function optionalLabel(raw: string | undefined, name: string): string | undefined {
  const value = raw?.trim()
  if (!value) return undefined
  if (!/^[A-Za-z0-9._:@-]{1,200}$/u.test(value)) configError(name, '须为 1-200 字符且不含空白')
  return value
}

function optionalModuleUrl(
  env: Env,
  name: string,
  module:
    | 'identity'
    | 'project'
    | 'assets'
    | 'templates'
    | 'canvas'
    | 'books'
    | 'imports'
    | 'delivery'
    | 'library'
    | 'gallery'
    | 'observability'
    | 'jm'
    | 'workflows',
): string | undefined {
  const raw = env[name]?.trim()
  if (!raw) return undefined
  try {
    return resolveRuntimeUrl(module, raw)
  } catch (error) {
    return configError(name, error instanceof Error ? error.message : '连接串无效')
  }
}

function optionalSecret(raw: string | undefined, name: string, minimum: number): string | undefined {
  const value = raw?.trim()
  if (!value) return undefined
  if (value.length < minimum) configError(name, `长度至少 ${minimum} 个字符`)
  return value
}

const MIN_ADMIN_BOOTSTRAP_TOKEN_LENGTH = 32

function adminBootstrapConfig(env: Env): IdentityConfig['auth']['adminBootstrap'] {
  const enabled = booleanValue(
    env.OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED,
    'OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED',
    false,
  )
  if (!enabled) return { enabled: false, token: undefined }
  const raw = env.OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN?.trim() || env.OPTISENSUS_ADMIN_TOKEN?.trim()
  if (!raw) {
    configError(
      'OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN',
      `启用一次性平台管理员初始化时必填，且长度至少 ${MIN_ADMIN_BOOTSTRAP_TOKEN_LENGTH} 个字符`,
    )
  }
  if (raw.length < MIN_ADMIN_BOOTSTRAP_TOKEN_LENGTH) {
    configError('OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN', `长度至少 ${MIN_ADMIN_BOOTSTRAP_TOKEN_LENGTH} 个字符`)
  }
  return { enabled: true, token: raw }
}

function buildAuthConfig(env: Env, baseUrl: string): IdentityConfig['auth'] {
  return {
    databaseUrl: optionalDatabaseUrl(env),
    sessionSecret: optionalSecret(env.OPTISENSUS_SESSION_SECRET, 'OPTISENSUS_SESSION_SECRET', 16),
    adminBootstrap: adminBootstrapConfig(env),
    adminSessionTtlSeconds: integerValue(
      env.OPTISENSUS_ADMIN_SESSION_TTL_SECONDS,
      'OPTISENSUS_ADMIN_SESSION_TTL_SECONDS',
      15 * 60,
      1,
      60 * 60,
    ),
    webBaseUrl: baseUrl,
    cookieSecure: booleanValue(
      env.OPTISENSUS_COOKIE_SECURE,
      'OPTISENSUS_COOKIE_SECURE',
      baseUrl.startsWith('https://'),
    ),
    sessionTtlSeconds: integerValue(
      env.OPTISENSUS_SESSION_TTL_SECONDS,
      'OPTISENSUS_SESSION_TTL_SECONDS',
      12 * 60 * 60,
      1,
      30 * 24 * 60 * 60,
    ),
    resetTtlSeconds: integerValue(
      env.OPTISENSUS_RESET_TOKEN_TTL_SECONDS,
      'OPTISENSUS_RESET_TOKEN_TTL_SECONDS',
      10 * 60,
      1,
      Math.min(30 * 60, 1800),
    ),
  }
}

export function resolveIdentityConfig(env: Env = process.env): IdentityConfig {
  const baseUrl = webBaseUrl(env)
  const serviceJwt = serviceJwtConfig(env)
  return {
    auth: buildAuthConfig(env, baseUrl),
    serviceJwt,
    platformAdminJwt: resolvePlatformAdminJwtConfig(env, serviceJwt, configHelpers),
    access: {
      identityDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_IDENTITY_DATABASE_URL', 'identity'),
      projectDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_PROJECT_DATABASE_URL', 'project'),
      assetsDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_ASSETS_DATABASE_URL', 'assets'),
      templatesDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_TEMPLATES_DATABASE_URL', 'templates'),
      canvasDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_CANVAS_DATABASE_URL', 'canvas'),
      booksDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_BOOKS_DATABASE_URL', 'books'),
      importsDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_IMPORTS_DATABASE_URL', 'imports'),
      deliveryDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_DELIVERY_DATABASE_URL', 'delivery'),
      libraryDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_LIBRARY_DATABASE_URL', 'library'),
      galleryDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_GALLERY_DATABASE_URL', 'gallery'),
      observabilityDatabaseUrl: optionalModuleUrl(
        env,
        'OPTISENSUS_OBSERVABILITY_DATABASE_URL',
        'observability',
      ),
      jmDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_JM_DATABASE_URL', 'jm'),
      workflowsDatabaseUrl: optionalModuleUrl(env, 'OPTISENSUS_WORKFLOWS_DATABASE_URL', 'workflows'),
    },
  }
}

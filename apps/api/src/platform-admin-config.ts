import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto'

export type PlatformAdminJwtConfig = {
  readonly privateKey: KeyObject
  readonly keyId: string
  readonly issuer: string
  readonly audience: string
  readonly clientId: string
  readonly environment?: string
  readonly tenantId: string
  readonly ownerNamespace: string
  readonly catalogClientId: string
  readonly scope: 'model.admin'
  readonly ttlSeconds: number
}

type BusinessIdentityRef = {
  readonly privateKey: KeyObject
  readonly issuer: string
  readonly audience: string
  readonly clientId: string
  readonly environment?: string
  readonly tenantId: string
}

type ConfigHelpers = {
  readonly configError: (name: string, detail: string) => never
  readonly nonEmpty: (raw: string | undefined, name: string, fallback: string) => string
  readonly optionalLabel: (raw: string | undefined, name: string) => string | undefined
  readonly integerValue: (
    raw: string | undefined,
    name: string,
    fallback: number,
    min: number,
    max: number,
  ) => number
  readonly decodePrivateKey: (raw: string) => string
}

type Env = Readonly<Record<string, string | undefined>>

const MODEL_ADMIN_SCOPE = 'model.admin'

export function parseEd25519Key(raw: string, name: string, helpers: ConfigHelpers): KeyObject {
  const pem = helpers.decodePrivateKey(raw)
  if (!pem.includes('-----BEGIN PRIVATE KEY-----')) {
    helpers.configError(name, '须为 Ed25519 私钥 PEM 或 Base64 编码的 PEM')
  }
  let privateKey: KeyObject
  try {
    privateKey = createPrivateKey(pem)
  } catch {
    return helpers.configError(name, '无法解析 Ed25519 私钥')
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') helpers.configError(name, '仅支持 Ed25519 私钥')
  return privateKey
}

function publicKeyHex(privateKey: KeyObject): string {
  return createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).toString('hex')
}

function readAdminKeyId(env: Env, helpers: ConfigHelpers): string {
  const rawKeyId = env.OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID?.trim() || 'model-admin-primary'
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(rawKeyId)) {
    helpers.configError('OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID', '须为 1-128 字符且不含空白')
  }
  return rawKeyId
}

function readAdminClientIdAndScope(env: Env, helpers: ConfigHelpers): string {
  const clientId = env.OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID?.trim() ?? ''
  if (clientId.length === 0) {
    helpers.configError('OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID', '必须显式配置独立的平台管理员 clientId')
  }
  const scope = helpers.nonEmpty(
    env.OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE,
    'OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE',
    MODEL_ADMIN_SCOPE,
  )
  const scopes = scope.split(/\s+/u).filter(Boolean)
  if (scopes.length !== 1 || scopes[0] !== MODEL_ADMIN_SCOPE) {
    helpers.configError('OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE', '平台管理员身份仅允许 model.admin 作用域')
  }
  return clientId
}

function assertAdminSeparated(
  clientId: string,
  privateKey: KeyObject,
  businessJwt: BusinessIdentityRef | undefined,
  helpers: ConfigHelpers,
): void {
  if (!businessJwt) return
  if (clientId === businessJwt.clientId) {
    helpers.configError('OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID', '不得与业务服务身份复用 clientId')
  }
  if (publicKeyHex(privateKey) === publicKeyHex(businessJwt.privateKey)) {
    helpers.configError('OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY', '不得与业务服务身份复用 Ed25519 密钥')
  }
}

function readAdminEndpointClaims(
  env: Env,
  businessJwt: BusinessIdentityRef | undefined,
  helpers: ConfigHelpers,
) {
  const fallback = (value: string | undefined, preset: string) => value ?? preset
  const environment =
    helpers.optionalLabel(
      env.OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT,
      'OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT',
    ) ?? businessJwt?.environment
  return {
    ...(environment === undefined ? {} : { environment }),
    issuer: helpers.nonEmpty(
      env.OPTISENSUS_PLATFORM_ADMIN_JWT_ISSUER,
      'OPTISENSUS_PLATFORM_ADMIN_JWT_ISSUER',
      fallback(businessJwt?.issuer, 'optisensus-api'),
    ),
    audience: helpers.nonEmpty(
      env.OPTISENSUS_PLATFORM_ADMIN_JWT_AUDIENCE,
      'OPTISENSUS_PLATFORM_ADMIN_JWT_AUDIENCE',
      fallback(businessJwt?.audience, 'tc-agent-runtime'),
    ),
    tenantId: helpers.nonEmpty(
      env.OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID,
      'OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID',
      fallback(businessJwt?.tenantId, 'synthetic-tenant'),
    ),
    ownerNamespace: helpers.nonEmpty(
      env.OPTISENSUS_PLATFORM_ADMIN_JWT_OWNER_NAMESPACE,
      'OPTISENSUS_PLATFORM_ADMIN_JWT_OWNER_NAMESPACE',
      'platform-admin',
    ),
    catalogClientId: helpers.nonEmpty(
      env.OPTISENSUS_PLATFORM_ADMIN_JWT_CATALOG_CLIENT_ID,
      'OPTISENSUS_PLATFORM_ADMIN_JWT_CATALOG_CLIENT_ID',
      fallback(businessJwt?.clientId, 'optisensus-business-api'),
    ),
  }
}

export function resolvePlatformAdminJwtConfig(
  env: Env,
  businessJwt: BusinessIdentityRef | undefined,
  helpers: ConfigHelpers,
): PlatformAdminJwtConfig | undefined {
  const raw =
    env.OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY_BASE64?.trim() ||
    env.OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY?.trim()
  if (!raw) return undefined
  const privateKey = parseEd25519Key(raw, 'OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY', helpers)
  const clientId = readAdminClientIdAndScope(env, helpers)
  assertAdminSeparated(clientId, privateKey, businessJwt, helpers)
  const ttlSeconds = helpers.integerValue(
    env.OPTISENSUS_PLATFORM_ADMIN_JWT_TTL_SECONDS,
    'OPTISENSUS_PLATFORM_ADMIN_JWT_TTL_SECONDS',
    30,
    1,
    300,
  )
  return {
    privateKey,
    keyId: readAdminKeyId(env, helpers),
    clientId,
    scope: MODEL_ADMIN_SCOPE,
    ttlSeconds,
    ...readAdminEndpointClaims(env, businessJwt, helpers),
  }
}

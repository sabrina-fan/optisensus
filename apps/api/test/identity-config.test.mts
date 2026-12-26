import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { test } from 'node:test'
import { IdentityConfigError, resolveIdentityConfig } from '../src/identity-config.ts'
import { createServiceToken } from '../src/service-token.ts'

const keyPair = generateKeyPairSync('ed25519')
const privatePem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const publicKey = keyPair.publicKey

const configuredEnv = {
  OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=auth',
  OPTISENSUS_IDENTITY_DATABASE_URL: 'postgresql://identity_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_PROJECT_DATABASE_URL: 'postgresql://project_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_ASSETS_DATABASE_URL: 'postgresql://assets_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_TEMPLATES_DATABASE_URL: 'postgresql://templates_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_CANVAS_DATABASE_URL: 'postgresql://canvas_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_BOOKS_DATABASE_URL: 'postgresql://books_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_IMPORTS_DATABASE_URL: 'postgresql://imports_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_DELIVERY_DATABASE_URL: 'postgresql://delivery_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_LIBRARY_DATABASE_URL: 'postgresql://library_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_GALLERY_DATABASE_URL: 'postgresql://gallery_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_OBSERVABILITY_DATABASE_URL:
    'postgresql://observability_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_JM_DATABASE_URL: 'postgresql://jm_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_WORKFLOWS_DATABASE_URL: 'postgresql://workflows_app:p@127.0.0.1:5432/optisensus?schema=business',
  OPTISENSUS_SESSION_SECRET: 'synthetic-session-secret-2026',
  OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
  OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: 'synthetic-admin-bootstrap-token-2026',
  OPTISENSUS_PUBLIC_WEB_URL: 'https://workbench.example.test/',
  OPTISENSUS_COOKIE_SECURE: 'true',
  OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
  OPTISENSUS_SERVICE_JWT_KEY_ID: 'key-test-2026',
  OPTISENSUS_SERVICE_JWT_ISSUER: 'issuer-synthetic',
  OPTISENSUS_SERVICE_JWT_AUDIENCE: 'audience-synthetic',
  OPTISENSUS_SERVICE_JWT_CLIENT_ID: 'client-synthetic',
  OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
  OPTISENSUS_SERVICE_JWT_TENANT_ID: 'tenant-synthetic',
  OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'owner-synthetic',
  OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe workbench.read',
  OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '20',
}

const invalidConfigurations = [
  { OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://auth_migrator:p@127.0.0.1:5432/optisensus?schema=auth' },
  { OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://identity_app:p@127.0.0.1:5432/optisensus?schema=auth' },
  { OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=business' },
  { OPTISENSUS_SESSION_SECRET: 'short' },
  { OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'yes' },
  { OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true' },
  { OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true', OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: 'short' },
  { OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true', OPTISENSUS_ADMIN_TOKEN: 'short' },
  { OPTISENSUS_ADMIN_SESSION_TTL_SECONDS: '0' },
  { OPTISENSUS_ADMIN_SESSION_TTL_SECONDS: '3601' },
  { OPTISENSUS_PUBLIC_WEB_URL: 'ftp://127.0.0.1:3000' },
  { OPTISENSUS_COOKIE_SECURE: 'yes' },
  { OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: 'not-a-key' },
  { OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: publicKey.export({ type: 'spki', format: 'pem' }).toString() },
  { OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem, OPTISENSUS_SERVICE_JWT_KEY_ID: 'bad key id' },
  { OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '301' },
  { OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'bad environment' },
  { OPTISENSUS_IDENTITY_DATABASE_URL: 'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=business' },
  {
    OPTISENSUS_PROJECT_DATABASE_URL: 'postgresql://identity_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  { OPTISENSUS_IDENTITY_DATABASE_URL: 'postgresql://identity_app:p@127.0.0.1:5432/optisensus?schema=auth' },
  { OPTISENSUS_ASSETS_DATABASE_URL: 'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=business' },
  { OPTISENSUS_ASSETS_DATABASE_URL: 'postgresql://assets_app:p@127.0.0.1:5432/optisensus?schema=auth' },
  {
    OPTISENSUS_TEMPLATES_DATABASE_URL: 'postgresql://assets_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_TEMPLATES_DATABASE_URL: 'postgresql://templates_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_CANVAS_DATABASE_URL: 'postgresql://templates_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_CANVAS_DATABASE_URL: 'postgresql://canvas_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_BOOKS_DATABASE_URL: 'postgresql://canvas_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_BOOKS_DATABASE_URL: 'postgresql://books_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_IMPORTS_DATABASE_URL: 'postgresql://canvas_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_IMPORTS_DATABASE_URL: 'postgresql://imports_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_DELIVERY_DATABASE_URL: 'postgresql://canvas_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_DELIVERY_DATABASE_URL: 'postgresql://delivery_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_LIBRARY_DATABASE_URL: 'postgresql://delivery_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_LIBRARY_DATABASE_URL: 'postgresql://library_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_GALLERY_DATABASE_URL: 'postgresql://delivery_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_GALLERY_DATABASE_URL: 'postgresql://gallery_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_JM_DATABASE_URL: 'postgresql://delivery_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_JM_DATABASE_URL: 'postgresql://jm_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
  {
    OPTISENSUS_WORKFLOWS_DATABASE_URL:
      'postgresql://delivery_app:p@127.0.0.1:5432/optisensus?schema=business',
  },
  {
    OPTISENSUS_WORKFLOWS_DATABASE_URL: 'postgresql://workflows_app:p@127.0.0.1:5432/optisensus?schema=auth',
  },
]

function assertUnconfiguredAccess(base: ReturnType<typeof resolveIdentityConfig>): void {
  assert.equal(base.access.identityDatabaseUrl, undefined)
  assert.equal(base.access.projectDatabaseUrl, undefined)
  assert.equal(base.access.assetsDatabaseUrl, undefined)
  assert.equal(base.access.templatesDatabaseUrl, undefined)
  assert.equal(base.access.canvasDatabaseUrl, undefined)
  assert.equal(base.access.booksDatabaseUrl, undefined)
  assert.equal(base.access.importsDatabaseUrl, undefined)
  assert.equal(base.access.deliveryDatabaseUrl, undefined)
  assert.equal(base.access.libraryDatabaseUrl, undefined)
  assert.equal(base.access.galleryDatabaseUrl, undefined)
  assert.equal(base.access.observabilityDatabaseUrl, undefined)
  assert.equal(base.access.jmDatabaseUrl, undefined)
  assert.equal(base.access.workflowsDatabaseUrl, undefined)
}

test('身份配置读取隔离数据库连接并生成服务身份', () => {
  const base = resolveIdentityConfig({})
  assert.equal(base.auth.databaseUrl, undefined)
  assert.equal(base.auth.sessionSecret, undefined)
  assert.equal(base.auth.adminBootstrap.enabled, false)
  assert.equal(base.auth.adminBootstrap.token, undefined)
  assert.equal(base.auth.adminSessionTtlSeconds, 900)
  assert.equal(base.auth.webBaseUrl, 'http://127.0.0.1:3000')
  assert.equal(base.auth.cookieSecure, false)
  assert.equal(base.auth.sessionTtlSeconds, 43200)
  assert.equal(base.auth.resetTtlSeconds, 600)
  assert.equal(base.serviceJwt, undefined)
  assertUnconfiguredAccess(base)

  const configured = resolveIdentityConfig(configuredEnv)
  assert.equal(configured.auth.adminBootstrap.enabled, true)
  assert.equal(configured.auth.adminBootstrap.token, 'synthetic-admin-bootstrap-token-2026')
  assert.equal(configured.auth.adminSessionTtlSeconds, 900)
  assert.ok(configured.auth.databaseUrl)
  assert.match(configured.auth.databaseUrl, /auth_app/)
  assert.equal(configured.auth.webBaseUrl, 'https://workbench.example.test')
  assert.equal(configured.auth.cookieSecure, true)
  const serviceJwt = configured.serviceJwt
  assert.ok(serviceJwt)
  assert.equal(serviceJwt.keyId, 'key-test-2026')
  assert.equal(serviceJwt.issuer, 'issuer-synthetic')
  assert.equal(serviceJwt.audience, 'audience-synthetic')
  assert.equal(serviceJwt.clientId, 'client-synthetic')
  assert.equal(serviceJwt.environment, 'test')
  assert.equal(serviceJwt.tenantId, 'tenant-synthetic')
  assert.equal(serviceJwt.ownerNamespace, 'owner-synthetic')
  assert.equal(serviceJwt.scope, 'platform.probe workbench.read')
  assert.equal(serviceJwt.ttlSeconds, 20)
  const { identityDatabaseUrl, projectDatabaseUrl, assetsDatabaseUrl, templatesDatabaseUrl } =
    configured.access
  assert.ok(identityDatabaseUrl)
  assert.match(identityDatabaseUrl, /identity_app/)
  assert.ok(projectDatabaseUrl)
  assert.match(projectDatabaseUrl, /project_app/)
  assert.ok(assetsDatabaseUrl)
  assert.match(assetsDatabaseUrl, /assets_app/)
  assert.ok(templatesDatabaseUrl)
  assert.match(templatesDatabaseUrl, /templates_app/)
  const moduleUrls = {
    canvas: configured.access.canvasDatabaseUrl,
    books: configured.access.booksDatabaseUrl,
    imports: configured.access.importsDatabaseUrl,
    delivery: configured.access.deliveryDatabaseUrl,
    library: configured.access.libraryDatabaseUrl,
    gallery: configured.access.galleryDatabaseUrl,
    observability: configured.access.observabilityDatabaseUrl,
    jm: configured.access.jmDatabaseUrl,
    workflows: configured.access.workflowsDatabaseUrl,
  }
  for (const [module, url] of Object.entries(moduleUrls)) {
    assert.ok(url)
    assert.match(url, new RegExp(`${module}_app`))
    assert.match(url, /schema=business/)
  }
})

test('身份配置拒绝错误角色、非法密钥与越界配置', () => {
  for (const env of invalidConfigurations) {
    assert.throws(
      () => resolveIdentityConfig(env),
      (error: unknown) => error instanceof IdentityConfigError,
      JSON.stringify(env).slice(0, 80),
    )
  }
})

test('服务令牌使用 EdDSA 私钥签发短时声明，公钥可验证且不可篡改', () => {
  const config = resolveIdentityConfig({
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: Buffer.from(privatePem, 'utf8').toString('base64'),
    OPTISENSUS_SERVICE_JWT_KEY_ID: 'key-test-2026',
    OPTISENSUS_SERVICE_JWT_ISSUER: 'issuer-synthetic',
    OPTISENSUS_SERVICE_JWT_AUDIENCE: 'audience-synthetic',
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: 'client-synthetic',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: 'tenant-synthetic',
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'owner-synthetic',
    OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe',
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '15',
  })
  assert.ok(config.serviceJwt)
  const now = new Date('2026-12-24T08:00:00.000Z')
  const { token, claims } = createServiceToken(config.serviceJwt, { now, jti: 'jti-synthetic' })
  const parts = token.split('.')
  assert.equal(parts.length, 3)
  const header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')) as Record<string, unknown>
  assert.deepEqual(header, { alg: 'EdDSA', typ: 'JWT', kid: 'key-test-2026' })
  const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>
  assert.deepEqual(payload, {
    iss: 'issuer-synthetic',
    aud: 'audience-synthetic',
    clientId: 'client-synthetic',
    tenantId: 'tenant-synthetic',
    ownerNamespace: 'owner-synthetic',
    scope: 'platform.probe',
    iat: Math.floor(now.getTime() / 1000),
    exp: Math.floor(now.getTime() / 1000) + 15,
    jti: 'jti-synthetic',
  })
  assert.deepEqual(claims, payload)
  assert.equal(
    verify(
      null,
      Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
      publicKey,
      Buffer.from(parts[2]!, 'base64url'),
    ),
    true,
  )
  const tampered = `${parts[0]}.${Buffer.from(JSON.stringify({ ...payload, exp: (payload.exp as number) + 1 })).toString('base64url')}.${parts[2]}`
  assert.equal(
    verify(
      null,
      Buffer.from(tampered.split('.')[0] + '.' + tampered.split('.')[1]),
      publicKey,
      Buffer.from(parts[2]!, 'base64url'),
    ),
    false,
  )
})

test('按工作台开具服务令牌时显式携带环境、归属命名空间与操作者身份', () => {
  const config = resolveIdentityConfig({
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_ISSUER: 'issuer-synthetic',
    OPTISENSUS_SERVICE_JWT_AUDIENCE: 'audience-synthetic',
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: 'client-synthetic',
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: 'tenant-synthetic',
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'owner-default',
    OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe',
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '20',
  })
  assert.ok(config.serviceJwt)
  const now = new Date('2026-12-24T08:00:00.000Z')
  const { claims } = createServiceToken(config.serviceJwt, {
    now,
    jti: 'jti-workbench',
    ownerNamespace: 'ns_workspace',
    actorId: 'user-synthetic',
  })
  assert.equal(claims.environment, 'test')
  assert.equal(claims.ownerNamespace, 'ns_workspace')
  assert.equal(claims.actorId, 'user-synthetic')
  assert.equal(claims.clientId, 'client-synthetic')
  assert.equal(claims.tenantId, 'tenant-synthetic')
  assert.equal(claims.scope, 'platform.probe')
  assert.equal(claims.exp, Math.floor(now.getTime() / 1000) + 20)
})

test('HTTPS 公开地址默认启用安全 Cookie，显式配置可覆盖', () => {
  const https = resolveIdentityConfig({ OPTISENSUS_PUBLIC_WEB_URL: 'https://workbench.example.test/' })
  assert.equal(https.auth.webBaseUrl, 'https://workbench.example.test')
  assert.equal(https.auth.cookieSecure, true)

  const http = resolveIdentityConfig({ OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3000' })
  assert.equal(http.auth.cookieSecure, false)

  const overridden = resolveIdentityConfig({
    OPTISENSUS_PUBLIC_WEB_URL: 'https://workbench.example.test',
    OPTISENSUS_COOKIE_SECURE: 'false',
  })
  assert.equal(overridden.auth.cookieSecure, false)
})

test('平台管理员 bootstrap 默认禁用并忽略遗留静态令牌', () => {
  const base = resolveIdentityConfig({
    OPTISENSUS_ADMIN_TOKEN: 'legacy-static-admin-token-value-2026',
  })
  assert.equal(base.auth.adminBootstrap.enabled, false)
  assert.equal(base.auth.adminBootstrap.token, undefined)

  const disabled = resolveIdentityConfig({
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'false',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: 'synthetic-admin-bootstrap-token-2026',
  })
  assert.equal(disabled.auth.adminBootstrap.enabled, false)
  assert.equal(disabled.auth.adminBootstrap.token, undefined)
})

test('平台管理员 bootstrap 显式启用时兼容遗留令牌并校验最短长度', () => {
  const legacy = resolveIdentityConfig({
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_TOKEN: 'legacy-static-admin-token-value-2026',
  })
  assert.equal(legacy.auth.adminBootstrap.enabled, true)
  assert.equal(legacy.auth.adminBootstrap.token, 'legacy-static-admin-token-value-2026')

  const explicit = resolveIdentityConfig({
    OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
    OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: 'synthetic-admin-bootstrap-token-2026',
    OPTISENSUS_ADMIN_TOKEN: 'legacy-static-admin-token-value-2026',
  })
  assert.equal(explicit.auth.adminBootstrap.token, 'synthetic-admin-bootstrap-token-2026')

  const ttl = resolveIdentityConfig({ OPTISENSUS_ADMIN_SESSION_TTL_SECONDS: '120' })
  assert.equal(ttl.auth.adminSessionTtlSeconds, 120)
})

import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { IdentityConfigError, resolveIdentityConfig } from '../src/identity-config.ts'

type GatewayTransportCtor = new (
  platform: { baseUrl: string; timeoutMs: number },
  serviceJwt: NonNullable<ReturnType<typeof resolveIdentityConfig>['serviceJwt']>,
) => {
  credentialsFor(caller: { ownerNamespace: string; actorId: string }, scope: string, traceId: string): unknown
}

const bizKey = generateKeyPairSync('ed25519')
const adminKey = generateKeyPairSync('ed25519')
const bizPrivatePem = bizKey.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const adminPrivatePem = adminKey.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

function baseBizEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: bizPrivatePem,
    OPTISENSUS_SERVICE_JWT_KEY_ID: 'biz-key-1',
    OPTISENSUS_SERVICE_JWT_ISSUER: 'optisensus-api',
    OPTISENSUS_SERVICE_JWT_AUDIENCE: 'tc-agent-runtime',
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: 'optisensus-business-api',
    OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: 'tenant-shared',
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'ns_default',
    OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe model.read model.execute',
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    ...overrides,
  }
}

test('MP-005-C 业务身份配置禁止包含 model.admin，管理员身份必须独立 clientId 与私钥', () => {
  assert.throws(
    () => resolveIdentityConfig(baseBizEnv({ OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe model.admin' })),
    (error: unknown) => error instanceof IdentityConfigError,
    '业务身份 scope 包含 model.admin 必须拒绝',
  )

  assert.throws(
    () =>
      resolveIdentityConfig(
        baseBizEnv({
          OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: adminPrivatePem,
          OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID: 'admin-key-1',
          OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: 'optisensus-business-api',
          OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID: 'tenant-shared',
          OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT: 'test',
          OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: 'model.admin',
        }),
      ),
    (error: unknown) => error instanceof IdentityConfigError,
    '平台管理员身份与业务身份复用 clientId 必须拒绝',
  )

  assert.throws(
    () =>
      resolveIdentityConfig(
        baseBizEnv({
          OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: bizPrivatePem,
          OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID: 'admin-key-1',
          OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: 'optisensus-platform-admin',
          OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID: 'tenant-shared',
          OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT: 'test',
          OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: 'model.admin',
        }),
      ),
    (error: unknown) => error instanceof IdentityConfigError,
    '平台管理员身份与业务身份复用 Ed25519 私钥必须拒绝',
  )

  assert.throws(
    () =>
      resolveIdentityConfig(
        baseBizEnv({
          OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: adminPrivatePem,
          OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID: 'admin-key-1',
          OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: 'optisensus-platform-admin',
          OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID: 'tenant-shared',
          OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT: 'test',
          OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: 'model.admin model.execute',
        }),
      ),
    (error: unknown) => error instanceof IdentityConfigError,
    '平台管理员身份 scope 仅允许 model.admin',
  )

  const ok = resolveIdentityConfig(
    baseBizEnv({
      OPTISENSUS_PLATFORM_ADMIN_JWT_PRIVATE_KEY: adminPrivatePem,
      OPTISENSUS_PLATFORM_ADMIN_JWT_KEY_ID: 'admin-key-1',
      OPTISENSUS_PLATFORM_ADMIN_JWT_CLIENT_ID: 'optisensus-platform-admin',
      OPTISENSUS_PLATFORM_ADMIN_JWT_TENANT_ID: 'tenant-shared',
      OPTISENSUS_PLATFORM_ADMIN_JWT_ENVIRONMENT: 'test',
      OPTISENSUS_PLATFORM_ADMIN_JWT_SCOPE: 'model.admin',
    }),
  )
  const adminJwt = (ok as { platformAdminJwt?: { clientId: string; scope: string; catalogClientId: string } })
    .platformAdminJwt
  assert.ok(adminJwt, '应解析独立的 platformAdminJwt 配置')
  assert.equal(adminJwt.clientId, 'optisensus-platform-admin')
  assert.equal(adminJwt.scope, 'model.admin')
  assert.equal(adminJwt.catalogClientId, 'optisensus-business-api')
})

test('MP-005-C 业务模型网关传输层绝不允许签发 model.admin', async () => {
  const gatewayUrl = new URL('../dist/model-gateway-http.js', import.meta.url).href
  const { ModelGatewayTransport } = (await import(gatewayUrl)) as {
    ModelGatewayTransport: GatewayTransportCtor
  }
  const cfg = resolveIdentityConfig(baseBizEnv()).serviceJwt
  assert.ok(cfg)
  const transport = new ModelGatewayTransport({ baseUrl: 'http://127.0.0.1:4000', timeoutMs: 1000 }, cfg)
  assert.throws(
    () =>
      transport.credentialsFor(
        { ownerNamespace: 'ns_alpha', actorId: 'user-1' },
        'model.admin',
        'trace-1234',
      ),
    (error: unknown) => error instanceof Error && error.name === 'IdentityConfigError',
    '业务传输层必须拒绝 model.admin 签发',
  )
})

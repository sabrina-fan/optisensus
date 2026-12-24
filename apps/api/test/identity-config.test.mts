import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { test } from 'node:test'
import { IdentityConfigError, resolveIdentityConfig } from '../src/identity-config.ts'
import { createServiceToken } from '../src/service-token.ts'

const keyPair = generateKeyPairSync('ed25519')
const privatePem = keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const publicKey = keyPair.publicKey

test('身份配置读取隔离数据库连接并生成默认服务身份，拒绝错误角色与非法密钥', () => {
  const base = resolveIdentityConfig({})
  assert.equal(base.auth.databaseUrl, undefined)
  assert.equal(base.auth.sessionSecret, undefined)
  assert.equal(base.auth.adminToken, undefined)
  assert.equal(base.auth.webBaseUrl, 'http://127.0.0.1:3000')
  assert.equal(base.auth.cookieSecure, false)
  assert.equal(base.auth.sessionTtlSeconds, 43200)
  assert.equal(base.auth.resetTtlSeconds, 600)
  assert.equal(base.serviceJwt, undefined)

  const configured = resolveIdentityConfig({
    OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=auth',
    OPTISENSUS_SESSION_SECRET: 'synthetic-session-secret-2026',
    OPTISENSUS_ADMIN_TOKEN: 'synthetic-admin-token',
    OPTISENSUS_PUBLIC_WEB_URL: 'https://workbench.example.test/',
    OPTISENSUS_COOKIE_SECURE: 'true',
    OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
    OPTISENSUS_SERVICE_JWT_ISSUER: 'issuer-synthetic',
    OPTISENSUS_SERVICE_JWT_AUDIENCE: 'audience-synthetic',
    OPTISENSUS_SERVICE_JWT_CLIENT_ID: 'client-synthetic',
    OPTISENSUS_SERVICE_JWT_TENANT_ID: 'tenant-synthetic',
    OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: 'owner-synthetic',
    OPTISENSUS_SERVICE_JWT_SCOPE: 'platform.probe workbench.read',
    OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '20',
  })
  assert.equal(configured.auth.databaseUrl?.includes('auth_app'), true)
  assert.equal(configured.auth.webBaseUrl, 'https://workbench.example.test')
  assert.equal(configured.auth.cookieSecure, true)
  assert.equal(configured.serviceJwt?.issuer, 'issuer-synthetic')
  assert.equal(configured.serviceJwt?.audience, 'audience-synthetic')
  assert.equal(configured.serviceJwt?.clientId, 'client-synthetic')
  assert.equal(configured.serviceJwt?.tenantId, 'tenant-synthetic')
  assert.equal(configured.serviceJwt?.ownerNamespace, 'owner-synthetic')
  assert.equal(configured.serviceJwt?.scope, 'platform.probe workbench.read')
  assert.equal(configured.serviceJwt?.ttlSeconds, 20)

  for (const env of [
    { OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://auth_migrator:p@127.0.0.1:5432/optisensus?schema=auth' },
    { OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://identity_app:p@127.0.0.1:5432/optisensus?schema=auth' },
    { OPTISENSUS_AUTH_DATABASE_URL: 'postgresql://auth_app:p@127.0.0.1:5432/optisensus?schema=business' },
    { OPTISENSUS_SESSION_SECRET: 'short' },
    { OPTISENSUS_ADMIN_TOKEN: 'short' },
    { OPTISENSUS_PUBLIC_WEB_URL: 'ftp://127.0.0.1:3000' },
    { OPTISENSUS_COOKIE_SECURE: 'yes' },
    { OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: 'not-a-key' },
    { OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: publicKey.export({ type: 'spki', format: 'pem' }).toString() },
    { OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '301' },
  ]) {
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
  assert.deepEqual(header, { alg: 'EdDSA', typ: 'JWT' })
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

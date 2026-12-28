import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import { startTestPostgres, type TestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../tools/dev/services-harness.mts'
import { createApiClient } from './support/identity-http-client.mts'
import {
  changeFirstPassword,
  createFirstAccount,
  signInChangedAccount,
  signInFirstAccount,
  verifyAdminGate,
  verifyFirstSessionInvalidated,
  verifyInitialPasswordGate,
  verifyPublicEntryClosed,
  verifyServiceProbe,
} from './support/identity-http-entry-flow.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
  type FlowContext,
} from './support/identity-http-fixtures.mts'
import {
  approvePendingReset,
  consumeApprovedReset,
  createResetAccount,
  requestPendingReset,
  verifyResetBlockedBeforeApproval,
  verifyResetRejected,
  verifySignOutAndLogRedaction,
} from './support/identity-http-reset-flow.mts'
import { createActiveAccount, permissionChangedPassword } from './support/permissions-http-flow.mts'
import { startPlatformStub, type PlatformStub } from './support/identity-platform-stub.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

let container: TestPostgres
let passwords: RolePasswords
let space: TestSpace
let running: RunningProcess
let base: string
let authUrl: string
let identityUrl: string
let projectUrl: string
let platform: PlatformStub

before(async () => {
  platform = await startPlatformStub({ ...identityConfig, publicKey })
  container = await startTestPostgres()
  passwords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch('http'),
  })
  const url = space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL
  assert.ok(url)
  authUrl = url
  const identityDatabaseUrl = space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL
  const projectDatabaseUrl = space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL
  assert.ok(identityDatabaseUrl && projectDatabaseUrl)
  identityUrl = identityDatabaseUrl
  projectUrl = projectDatabaseUrl
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({
      ...process.env,
      OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
      NODE_ENV: 'production',
      OPTISENSUS_API_HOST: '127.0.0.1',
      OPTISENSUS_API_PORT: String(port),
      TC_PLATFORM_BASE_URL: platform.url,
      TC_PLATFORM_READY_TIMEOUT_MS: '1500',
      OPTISENSUS_AUTH_DATABASE_URL: authUrl,
      OPTISENSUS_IDENTITY_DATABASE_URL: identityUrl,
      OPTISENSUS_PROJECT_DATABASE_URL: projectUrl,
      OPTISENSUS_SESSION_SECRET: sessionSecret,
      OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
      OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
      OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:3100',
      OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
      OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
      OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
      OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
      OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
      OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
      OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
      OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
      OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '业务 API',
  })
  running = started.running
  base = `http://127.0.0.1:${started.port}`
})

after(async () => {
  await running?.stop().catch(() => undefined)
  await container?.stop().catch(() => undefined)
  await platform?.close().catch(() => undefined)
})

function flowContext(): FlowContext {
  return {
    client: createApiClient(base),
    authUrl,
    identityUrl,
    identity: identityConfig,
    probes: platform.probes,
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

test('公开入口、首次改密、审核重置、旧会话失效与服务身份探针', async () => {
  const ctx = flowContext()
  await verifyPublicEntryClosed(ctx)
  await verifyAdminGate(ctx)
  await createFirstAccount(ctx)
  const firstSession = await signInFirstAccount(ctx)
  await verifyInitialPasswordGate(ctx, firstSession)
  await changeFirstPassword(ctx, firstSession)
  await verifyFirstSessionInvalidated(ctx, firstSession)
  const secondSession = await signInChangedAccount(ctx)
  await verifyServiceProbe(ctx, secondSession)
  const resetSession = await createResetAccount(ctx)
  const pendingId = await requestPendingReset(ctx)
  await verifyResetBlockedBeforeApproval(ctx, pendingId)
  const approved = await approvePendingReset(ctx, pendingId)
  await consumeApprovedReset(ctx, approved, resetSession)
  await verifyResetRejected(ctx)
  await verifySignOutAndLogRedaction(ctx, {
    firstSession,
    secondSession,
    resetToken: approved.token,
    resetLink: approved.link,
  })
})

type HttpsApi = { base: string; stop: () => Promise<void> }

async function startHttpsApi(): Promise<HttpsApi> {
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({
      ...process.env,
      OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
      NODE_ENV: 'production',
      OPTISENSUS_API_HOST: '127.0.0.1',
      OPTISENSUS_API_PORT: String(port),
      TC_PLATFORM_BASE_URL: platform.url,
      TC_PLATFORM_READY_TIMEOUT_MS: '1500',
      OPTISENSUS_AUTH_DATABASE_URL: authUrl,
      OPTISENSUS_IDENTITY_DATABASE_URL: identityUrl,
      OPTISENSUS_PROJECT_DATABASE_URL: projectUrl,
      OPTISENSUS_SESSION_SECRET: sessionSecret,
      OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true',
      OPTISENSUS_ADMIN_BOOTSTRAP_TOKEN: adminToken,
      OPTISENSUS_PUBLIC_WEB_URL: 'https://workbench.example.test',
      OPTISENSUS_SERVICE_JWT_PRIVATE_KEY: privatePem,
      OPTISENSUS_SERVICE_JWT_KEY_ID: identityConfig.keyId,
      OPTISENSUS_SERVICE_JWT_ISSUER: identityConfig.issuer,
      OPTISENSUS_SERVICE_JWT_AUDIENCE: identityConfig.audience,
      OPTISENSUS_SERVICE_JWT_CLIENT_ID: identityConfig.clientId,
      OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
      OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
      OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
      OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '业务 API HTTPS 配置',
  })
  return {
    base: `http://127.0.0.1:${started.port}`,
    stop: async () => {
      await started.running.stop().catch(() => undefined)
    },
  }
}

test('HTTPS 公开地址下 Better Auth 会话 Cookie 使用 __Secure- 前缀并可通过公开入口验证', async () => {
  const { email } = await createActiveAccount(flowContext(), 'https-cookie@example.test', '合成 HTTPS 账号')
  const httpsApi = await startHttpsApi()
  try {
    const client = createApiClient(httpsApi.base)
    const signedIn = await client.request('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email, password: permissionChangedPassword },
    })
    assert.equal(signedIn.status, 200)
    const session = client.sessionFrom(signedIn, '__Secure-better-auth.session_token')
    const rawCookie = signedIn.headers
      .getSetCookie()
      .find((value) => value.startsWith('__Secure-better-auth.session_token='))
    assert.ok(rawCookie)
    assert.match(rawCookie, /;\s*Secure(?:;|$)/u)
    assert.match(rawCookie, /HttpOnly/u)
    assert.match(rawCookie, /SameSite=Lax/u)
    assert.ok(
      !signedIn.headers.getSetCookie().some((value) => value.startsWith('better-auth.session_token=')),
    )
    const current = await client.request('/api/auth/get-session', { cookie: session.cookie })
    assert.equal(current.status, 200)
    assert.equal((current.body as { user: { email: string } }).user.email, email)
    const workbench = await client.request('/v1/workbench', { cookie: session.cookie })
    assert.equal(workbench.status, 200)
    const signedOut = await client.request('/api/auth/sign-out', {
      method: 'POST',
      cookie: session.cookie,
    })
    assert.equal(signedOut.status, 200)
    assert.ok(
      signedOut.headers
        .getSetCookie()
        .some(
          (value) =>
            value.startsWith('__Secure-better-auth.session_token=;') &&
            value.includes('Max-Age=0') &&
            /;\s*Secure(?:;|$)/u.test(value),
        ),
    )
  } finally {
    await httpsApi.stop()
  }
})

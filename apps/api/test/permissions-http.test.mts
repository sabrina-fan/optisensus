import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { provisionTestSpace, syntheticBatch, type RolePasswords, type TestSpace } from '@optisensus/database'
import { startTestPostgres, type TestPostgres } from '../../../infrastructure/database/support/container.mts'
import { createRolePasswords } from '../../../infrastructure/database/support/passwords.mts'
import { startOnFreePort, type RunningProcess } from '../../../tools/dev/services-harness.mts'
import { createApiClient } from './support/identity-http-client.mts'
import { verifyPublicEntryClosed } from './support/identity-http-entry-flow.mts'
import {
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
  type FlowContext,
} from './support/identity-http-fixtures.mts'
import { startPlatformStub, type PlatformStub } from './support/identity-platform-stub.mts'
import { verifyFourIdentitiesAccess } from './support/permissions-http-access-flow.mts'
import { verifyConcurrentMembershipSafety } from './support/permissions-http-concurrency-flow.mts'
import { preparePermissionsData, type PermissionData } from './support/permissions-http-setup.mts'
import {
  grantCyAndVerifyRefresh,
  promoteMemberAndCreateProject,
  revokeIcStopsImmediately,
  verifyInvitationRules,
  verifyViewerReadOnly,
} from './support/permissions-http-lifecycle-flow.mts'
import {
  downgradeAndRemoveMember,
  regrantFreshNamespace,
  verifyLifecycleAuditAndRedaction,
} from './support/permissions-http-revocation-flow.mts'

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
let data: PermissionData | undefined

before(async () => {
  platform = await startPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    acceptAnyOwnerNamespace: true,
    requireActorId: true,
  })
  container = await startTestPostgres()
  passwords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch('perm'),
  })
  const authDatabaseUrl = space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL
  const identityDatabaseUrl = space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL
  const projectDatabaseUrl = space.runtimeEnv.OPTISENSUS_PROJECT_DATABASE_URL
  assert.ok(authDatabaseUrl && identityDatabaseUrl && projectDatabaseUrl)
  authUrl = authDatabaseUrl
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
      OPTISENSUS_SERVICE_JWT_ENVIRONMENT: 'test',
      OPTISENSUS_SERVICE_JWT_TENANT_ID: identityConfig.tenantId,
      OPTISENSUS_SERVICE_JWT_OWNER_NAMESPACE: identityConfig.ownerNamespace,
      OPTISENSUS_SERVICE_JWT_SCOPE: identityConfig.scope,
      OPTISENSUS_SERVICE_JWT_TTL_SECONDS: '30',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '权限业务 API',
  })
  running = started.running
  base = `http://127.0.0.1:${started.port}`
})

after(async () => {
  await running?.stop().catch(() => undefined)
  await container?.stop().catch(() => undefined)
  await platform?.close().catch(() => undefined)
})

function permissionContext(): FlowContext {
  return {
    client: createApiClient(base),
    authUrl,
    identityUrl,
    identity: { ...identityConfig, environment: 'test' },
    probes: platform.probes,
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

test('四类身份仅见已开通工作台与所属项目，直达未授权、伪造项目与篡改身份被拒', async () => {
  const ctx = permissionContext()
  await verifyPublicEntryClosed(ctx)
  data = await preparePermissionsData(ctx)
  await verifyFourIdentitiesAccess(ctx, data)
})

test('PL-001 邀请已分配身份，变更角色与开通范围后刷新生效，撤权立即停止访问与签发', async () => {
  const ctx = permissionContext()
  assert.ok(data, '需先建立权限测试数据')
  const invitationId = await verifyInvitationRules(ctx, data)
  assert.match(invitationId, /^inv_/u)
  await verifyViewerReadOnly(ctx, data)
  const memberProject = await promoteMemberAndCreateProject(ctx, data)
  const state = await grantCyAndVerifyRefresh(ctx, data, memberProject)
  await revokeIcStopsImmediately(ctx, data, state)
  const regranted = await regrantFreshNamespace(ctx, data, state)
  assert.notEqual(regranted.namespace, state.oldIcNamespace)
  await downgradeAndRemoveMember(ctx, data, regranted)
  await verifyLifecycleAuditAndRedaction(ctx, data)
})

test('并发降级所有者与接受同一邀请不会产生零所有者、重复成员或 500', async () => {
  await verifyConcurrentMembershipSafety(permissionContext())
})

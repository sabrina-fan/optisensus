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
  adminToken,
  identityConfig,
  privatePem,
  publicKey,
  sessionSecret,
  syntheticDatabaseName,
} from './support/identity-http-fixtures.mts'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './support/assets-platform-stub.mts'
import { createGroupProject } from './support/assets-http-flow.mts'
import {
  assertPreRegistrationRejects,
  completeIdempotent,
  duplicateContentReuse,
  readVersionRange,
  replaceBySha,
  startResumedUpload,
  uploadSecondVersion,
  type AssetScenario,
  type AssetTestContext,
} from './support/assets-http-scenarios.mts'
import {
  assertForeignAndMissingRejected,
  assertPendingDeleteRejected,
  assertReplaceConflictCompensates,
  assertTamperedRejected,
  assertUnregisteredRejected,
  prepareCandidateScenario,
} from './support/assets-candidate-scenarios.mts'
import {
  attachOfflinePending,
  attachOnlineShared,
  cleanupAndReselect,
  deleteAssetKeepsReference,
  outboxFailureReconciles,
  prepareLifecycle,
  unaffectedAssetReadable,
} from './support/assets-lifecycle-scenarios.mts'
import {
  assertEntitlementRevoked,
  assertViewerReadOnly,
  prepareIsolation,
} from './support/assets-isolation-scenarios.mts'
import { createSyntheticGroup } from './support/projects-http-flow.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const apiEntry = resolve(root, 'apps/api/dist/main.js')

let container: TestPostgres
let space: TestSpace
let running: RunningProcess
let platform: AssetsPlatformStub
let base: string

before(async () => {
  platform = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: 8,
  })
  container = await startTestPostgres()
  const passwords: RolePasswords = createRolePasswords()
  space = await provisionTestSpace({
    adminUrl: container.adminUrl,
    database: syntheticDatabaseName(),
    passwords,
    batch: syntheticBatch('asset'),
  })
  const env = space.runtimeEnv
  const started = await startOnFreePort({
    args: [apiEntry],
    cwd: root,
    env: (port) => ({
      ...process.env,
      NODE_ENV: 'production',
      OPTISENSUS_API_HOST: '127.0.0.1',
      OPTISENSUS_API_PORT: String(port),
      TC_PLATFORM_BASE_URL: platform.url,
      TC_PLATFORM_READY_TIMEOUT_MS: '1500',
      OPTISENSUS_AUTH_DATABASE_URL: env.OPTISENSUS_AUTH_DATABASE_URL,
      OPTISENSUS_IDENTITY_DATABASE_URL: env.OPTISENSUS_IDENTITY_DATABASE_URL,
      OPTISENSUS_PROJECT_DATABASE_URL: env.OPTISENSUS_PROJECT_DATABASE_URL,
      OPTISENSUS_ASSETS_DATABASE_URL: env.OPTISENSUS_ASSETS_DATABASE_URL,
      OPTISENSUS_SESSION_SECRET: sessionSecret,
      OPTISENSUS_ADMIN_TOKEN: adminToken,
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
    label: '素材 API',
  })
  running = started.running
  base = `http://127.0.0.1:${started.port}`
})

after(async () => {
  await running?.stop().catch(() => undefined)
  await container?.stop().catch(() => undefined)
  await platform?.close().catch(() => undefined)
})

function assetContext(): AssetTestContext {
  return {
    client: createApiClient(base),
    authUrl: space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => running.output(),
    adminToken,
    sessionSecret,
    privatePem,
    assetsPlatform: platform,
  }
}

async function scenarioFor(label: string, workbench: 'ic' | 'cy' | 'jm' = 'ic'): Promise<AssetScenario> {
  const ctx = assetContext()
  const group = await createSyntheticGroup(ctx, label, workbench)
  const project = await createGroupProject(ctx, group, `${label} 项目`)
  return { ctx, platform, group, project }
}

test('分片续签上传、重复完成幂等、Range 读回、同名换片保留旧引用并可按摘要重关联', async () => {
  const s = await scenarioFor('assets-main')
  const { ticket, bytes1, sha1 } = await startResumedUpload(s)
  await assertPreRegistrationRejects(s, ticket, sha1)
  const { asset, version1, holdsV1 } = await completeIdempotent(s, ticket, bytes1, sha1)
  assert.equal(holdsV1.length, 2)
  await readVersionRange(s, asset, version1, bytes1)
  const state = await uploadSecondVersion(s, asset, version1, bytes1)
  await replaceBySha(s, asset, state, version1)
  await duplicateContentReuse(s, asset, state)
})

test('未授权候选、未登记上传/摘要和替换失败均不自动替换旧引用', async () => {
  const sc = await prepareCandidateScenario(await scenarioFor('assets-cand-base'))
  const { genericBody } = await assertForeignAndMissingRejected(sc)
  await assertUnregisteredRejected(sc, genericBody)
  const candidate = await assertReplaceConflictCompensates(sc)
  await assertPendingDeleteRejected(sc, candidate)
  await assertTamperedRejected(sc)
})

test('业务删除、离线补登与失败补偿不误删有效引用，清理后可明确要求重选', async () => {
  const s = await prepareLifecycle(await scenarioFor('assets-life'))
  await deleteAssetKeepsReference(s)
  await outboxFailureReconciles(s)
  const { shared, onlineRef } = await attachOnlineShared(s)
  const pendingRef = await attachOfflinePending(s, shared)
  await cleanupAndReselect(s, { shared, onlineRef, pendingRef })
  await unaffectedAssetReadable(s)
})

test('工作台关闭不自动释放平台持有，其他工作台引用仍可读；viewer 只读不可写', async () => {
  const s = await prepareIsolation(await scenarioFor('assets-isolation-base'))
  await assertEntitlementRevoked(s)
  await assertViewerReadOnly(s)
})

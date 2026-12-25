import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assetsPath, createGroupProject } from './support/assets-http-flow.mts'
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

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'asset', label: '素材 API' })
})

after(async () => {
  await env?.stop()
})

function assetContext(): AssetTestContext {
  return {
    client: createApiClient(env.base),
    authUrl: env.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: env.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => env.running.output(),
    adminToken,
    sessionSecret,
    privatePem,
    assetsPlatform: env.platform,
  }
}

async function scenarioFor(label: string, workbench: 'ic' | 'cy' | 'jm' = 'ic'): Promise<AssetScenario> {
  const ctx = assetContext()
  const group = await createSyntheticGroup(ctx, label, workbench)
  const project = await createGroupProject(ctx, group, `${label} 项目`)
  return { ctx, platform: env.platform, group, project }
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

test('平台上传 415 CONTENT_TYPE_NOT_ALLOWED 保留为结构化 415 错误', async () => {
  const s = await scenarioFor('assets-415')
  s.platform.failNext('upload', {
    status: 415,
    code: 'CONTENT_TYPE_NOT_ALLOWED',
    message: '不支持的素材格式',
  })
  const response = await s.ctx.client.request(`${assetsPath(s.group, s.project.id)}/uploads`, {
    method: 'POST',
    cookie: s.group.account.cookie,
    body: { fileName: 'clip.xyz', contentType: 'application/x-synthetic', byteSize: 32 },
  })
  assert.equal(response.status, 415, response.text)
  assert.deepEqual(response.body, {
    code: 'PLATFORM_CONTENT_TYPE_NOT_ALLOWED',
    message: '中台不支持该内容类型',
  })
  assert.ok(!response.text.includes(s.group.namespace))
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

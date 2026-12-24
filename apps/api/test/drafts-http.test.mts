import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { AssetTestContext } from './support/assets-http-scenarios.mts'
import {
  prepareDraftScenario,
  verifyAuthorizationExpiry,
  verifyOfflineSaveAndReplay,
  type DraftScenario,
} from './support/drafts-http-scenarios.mts'
import {
  verifyIsolationAndTamper,
  verifyReselectMissingAssets,
  verifyViewerReadOnly,
} from './support/drafts-http-reselect-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'drafts',
    label: '草稿 API',
    draftAuthorizationTtlSeconds: 2,
  })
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

async function scenario(label: string): Promise<DraftScenario> {
  return prepareDraftScenario(assetContext(), env.platform, label)
}

test('断开中台保存文字与已持有引用、历史版本、待确认不发布渲染，恢复幂等补登并可发布渲染', async () => {
  const s = await scenario('drafts-offline')
  await verifyOfflineSaveAndReplay(s)
  assert.equal(env.platform.requests.length > 0, true)
})

test('授权过期暂停播放和下载且不申请短时授权，重新授权后恢复预览与下载', async () => {
  const s = await scenario('drafts-auth')
  await verifyAuthorizationExpiry(s)
})

test('对象待删除或已缺失提示重新选择且不进入渲染，新版本重选后可发布渲染', async () => {
  const s = await scenario('drafts-reselect')
  await verifyReselectMissingAssets(s)
})

test('草稿按工作空间与项目隔离，篡改和未知字段被拒，只读成员可读不可写', async () => {
  const s = await scenario('drafts-isolation')
  await verifyIsolationAndTamper(s)
  await verifyViewerReadOnly(s)
})

import { sceneImageScenario } from './support/jm-008-reference-http-scene-scenario.mts'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { referenceBase, type ReferenceBase } from './support/jm-008-reference-http-flow.mts'
import { REFERENCE_PART_SIZE_BYTES } from './support/jm-008-reference-http-media.mts'
import { uploadReferenceScenario } from './support/jm-008-reference-http-upload-scenario.mts'
import { accessIsolationScenario } from './support/jm-008-reference-http-access-scenario.mts'
import { replaceReferenceScenario } from './support/jm-008-reference-http-replace-scenario.mts'
import { wardrobeExtractionScenario } from './support/jm-008-reference-http-wardrobe-scenario.mts'
import { copyAppearanceScenario } from './support/jm-008-reference-http-copy-scenario.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦人物产品与同服装参考 API',
    partSizeBytes: REFERENCE_PART_SIZE_BYTES,
    media: true,
    models: true,
  })
})

after(async () => {
  await env?.stop()
})

function jmContext(): PermissionContext {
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
  }
}

async function baseOf(slug: string): Promise<ReferenceBase> {
  return referenceBase(jmContext(), env, slug)
}

test('JM-008 人物、产品与服装参考上传处理后绑定稳定资产版本并只影响受影响分段', async () => {
  await uploadReferenceScenario(await baseOf('upload'))
})

test('JM-008 参考授权隔离：跨范围拒绝、只读成员不可写、他用户素材不可复用', async () => {
  await accessIsolationScenario(await baseOf('access'), baseOf)
})

test('JM-008 替换与移除参考只让受影响分段失效，已冻结分段禁止静默替换', async () => {
  await replaceReferenceScenario(await baseOf('replace'))
})

test('JM-008-B 首段上衣提取按来源摘要与裁切版本缓存、同服装复用、低清重选且不跨用户命中', async () => {
  await wardrobeExtractionScenario(await baseOf('wardrobe'))
})

test('JM-008/JM-015 复制换装复制素材与引用关系、重置生成状态与提示词历史且不改动源任务', async () => {
  await copyAppearanceScenario(await baseOf('copy'))
})

test('JM-008 场景选款图独立存取、换装复制、替换与移除，受整单锁保护', async () => {
  await sceneImageScenario(await baseOf('scene'))
})

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { runMainCompositionScenario } from './support/jm-014-composition-main.mts'
import { runFailureScenario } from './support/jm-014-composition-failures.mts'
import { runAccessScenario } from './support/jm-014-composition-access.mts'
import { runLowDefinitionScenario } from './support/jm-014-composition-low.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦成片合成 API',
    models: true,
    partSizeBytes: 1_048_576,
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

test('JM-014 顺序合成 4+4→8、换片 6 秒→10 并标记历史版本，归档与下载内容一致', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runMainCompositionScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('JM-014 未复核、源视频缺失、平台故障与版本冲突保留旧成片', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runFailureScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('JM-014 只读成员与跨项目/跨工作台隔离且无付费生成副作用', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runAccessScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('JM-014 低清首段合成后换高清首段，接口值、归档、预览下载与重启读回保持一致', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runLowDefinitionScenario(jmContext(), env.platform, env.modelsSimulator, async () => {
    await env.restart()
    return jmContext()
  })
})

test('JM-WATERMARK 保留原片标识须有素材授权，重启后不伪造无水印权益', async () => {
  assert.ok(env.modelsSimulator)
  const { runWatermark } = await import('./support/jm-watermark.mts')
  await runWatermark(jmContext(), env.platform, env.modelsSimulator, async () => {
    await env.restart()
    return jmContext()
  })
})

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import {
  runBenchmarkScenario,
  runLockedScenario,
  runTranscriptionAccessScenario,
} from './support/jm-004-upload-flow.mts'
import { runTranscriptionHappyScenario } from './support/jm-004-transcription-happy.mts'
import {
  runTranscriptionActiveScenario,
  runTranscriptionRecoveryScenario,
} from './support/jm-004-transcription-recovery.mts'
import { runTranscriptionOptionsScenario } from './support/jm-004-transcription-options.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦语音转写 API',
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

test('对标视频上传分片、续签、摘要拒绝、幂等完成、读取授权与替换释放旧 hold', async () => {
  await runBenchmarkScenario(jmContext(), env.platform)
})

test('10 秒重复口播按阶段转写保留两遍台词、进度、回听时间与仅预览标点', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runTranscriptionHappyScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('人工校订与原文分别保留，重识别前备份旧稿，失败与空结果不覆盖旧稿', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runTranscriptionRecoveryScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('进行中重复提交与换片被拒，完成后恢复可查重入', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runTranscriptionActiveScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('热词长度与数量边界、模式、模型撤权停用过期与跨项目权限均被校验', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  const ctx = jmContext()
  await runTranscriptionOptionsScenario(ctx, env.platform, env.modelsSimulator)
  await runTranscriptionAccessScenario(ctx)
  await runLockedScenario(ctx)
})

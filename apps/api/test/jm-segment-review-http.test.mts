import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import {
  runMissingWordsScenario,
  runOpenCcAndOpeningScenario,
  runSilenceAndBoundaryScenario,
} from './support/jm-013-segment-review-core.mts'
import {
  runPitchScenario,
  runReviewFailureAndThresholdScenario,
} from './support/jm-013-segment-review-checks.mts'
import {
  runStaleConfirmationScenario,
  runVersionHistoryScenario,
} from './support/jm-013-segment-review-history.mts'
import { runAccessScenario, runUploadAndOptionBoundaries } from './support/jm-013-segment-review-boundary.mts'
import { runLockedAndGenerateGateScenario } from './support/jm-013-segment-review-gate.mts'

import { reviewWithFileAsr } from './support/jm-013-asr-review.mts'

const extraEnv: Record<string, string> = {}
let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    extraEnv,
    label: '即梦语音与片段复核 API',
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

test('漏四字但无长停顿标记漏词，人工确认绑定版本后才放行且无付费重做', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runMissingWordsScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('长静音但台词完整只提示人工复核，1.49/1.50 秒边界与片段换片重置确认', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runSilenceAndBoundaryScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('OpenCC 繁简统一与先动作后讲话片头豁免静音', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runOpenCcAndOpeningScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('复核失败、阈值证据不一致与全零音频按未完成提示，可人工确认解除', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runReviewFailureAndThresholdScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('音高相对首段/音色参考仅提示人工试听，替换片段重算并保留历史', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runPitchScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('损坏替换保留旧确认，有效换片只重置该段，版本回读授权与恢复历史完整', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  await runVersionHistoryScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('上传参数、模型权限、跨项目跨工作台、只读成员与生成门禁边界均受控', async () => {
  assert.ok(env.modelsSimulator, '测试环境缺少模型模拟器')
  const ctx = jmContext()
  await runUploadAndOptionBoundaries(ctx, env.platform, env.modelsSimulator)
  await runAccessScenario(ctx, env.platform, env.modelsSimulator)
  await runLockedAndGenerateGateScenario(ctx, env.platform, env.modelsSimulator)
})

test('JM-013 换片复核后拒绝缺版本和旧试听版本，只有新版本可写确认', async () => {
  assert.ok(env.modelsSimulator)
  await runStaleConfirmationScenario(jmContext(), env.platform, env.modelsSimulator)
})

test('JM-013 百炼文件转写与本地复核', async (t) => {
  await reviewWithFileAsr(t, env, extraEnv)
})

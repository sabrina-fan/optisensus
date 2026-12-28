import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { NarrationBase } from './support/jm-http-narration-fixtures.mts'
import {
  balancedSegmentationScenario,
  segmentationGuardsScenario,
} from './support/jm-005-http-segmentation-scenarios.mts'
import {
  concurrentPaceCalibrationScenario,
  noValidVoiceScenario,
  paceAuthorizationPolicyScenario,
  paceCalibrationScenario,
  paceLanguageScenario,
  paceModelPolicyScenario,
} from './support/jm-005-http-pace-scenarios.mts'
import { manualSegmentsScenario } from './support/jm-005-http-manual-scenarios.mts'
import { segmentationBase } from './support/jm-005-http-flow.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦语速校准与均衡分段 API',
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

async function baseOf(slug: string): Promise<NarrationBase> {
  return segmentationBase(jmContext(), env.modelsSimulator!, slug)
}

test('目标时长均衡分段、显式规划、版本冲突与回读', async () => {
  await balancedSegmentationScenario(await baseOf('seg'))
})

test('从音色样本经 MP-006-V 测量语速并应用、记录与回读证据', async () => {
  await paceCalibrationScenario(await baseOf('pace'))
})

test('无有效人声明确提示并保留任务，补齐素材后可重试，锁定任务拒绝重规划', async () => {
  await noValidVoiceScenario(await baseOf('voice'))
})

test('并发与重试共用同一语速分析幂等键，只落一条成功记录', async () => {
  await concurrentPaceCalibrationScenario(await baseOf('concurrent'))
})

test('语速分析模型配置变化后不复用旧幂等结果', async () => {
  await paceModelPolicyScenario(await baseOf('pace-policy-model'))
})

test('语速分析授权撤销后拒绝且不提交，恢复后重新校验', async () => {
  await paceAuthorizationPolicyScenario(await baseOf('pace-policy-auth'))
})

test('手改单段可回读，重新计算与语速校准保留手改段', async () => {
  await manualSegmentsScenario(await baseOf('manual'))
})

test('规划失败保留草稿、同时改稿不一致拒绝、跨项目跨工作台与只读隔离', async () => {
  await segmentationGuardsScenario(await baseOf('guard'))
})

test('校速按语音分析档案的标量语言字段提交中文提示', async () => {
  await paceLanguageScenario(await baseOf('pace-language'))
})

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { getPrompts, promptTestBase, type PromptTestBase } from './support/jm-006-http-fixtures.mts'
import {
  createTwoSegmentTask,
  promptEditingAndLimitsScenario,
  promptSecurityAndIsolationScenario,
  promptsOf,
} from './support/jm-006-http-scenarios.mts'
import { tailFrameCacheAndInvalidationScenario } from './support/jm-006-tail-http-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦连续口播提示词与尾帧 API',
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

async function baseOf(slug: string): Promise<PromptTestBase> {
  return promptTestBase(jmContext(), env.modelsSimulator!, env.simulator!, slug)
}

test('逐段提示词查看修改、14500 UTF-16 与 5/30 秒边界、恢复自动及 API 限制对照', async () => {
  const base = await baseOf('edit')
  base.simulator.publish(base.group.namespace, 'video-primary', {
    parameters: { prompt: { type: 'string', required: true, minLength: 1, maxLength: 40 } },
  })
  await promptEditingAndLimitsScenario(base)
})

test('逐段提示词返回默认合成模型的 4000 上限，本地仍允许 14500 UTF-16', async () => {
  const base = await baseOf('default-limit')
  const task = await createTwoSegmentTask(base)
  const { limits } = promptsOf(await getPrompts(base, task.id))
  assert.equal(limits.selected_model?.profile_key, 'video-primary')
  assert.equal(limits.selected_model?.prompt_max_length, 4000)
  assert.equal(limits.local.prompt_max_utf16, 14_500)
})

test('首段 720P 同尺寸 PNG 尾帧提取、缓存复用、错尺寸拒绝与换首段失效', async () => {
  await tailFrameCacheAndInvalidationScenario(await baseOf('tail'))
})

test('提示词与尾帧接口的鉴权、隔离、只读角色与零敏感字段泄露', async () => {
  await promptSecurityAndIsolationScenario(await baseOf('sec'))
})

import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { jm015Base } from './support/jm-015-flow.mts'
import { runDraftScenario } from './support/jm-015-draft-scenario.mts'
import { runTemplateScenario } from './support/jm-015-template-scenario.mts'
import { runCopyScenario } from './support/jm-015-copy-scenario.mts'
import { runExportScenario } from './support/jm-015-export-scenario.mts'
import { runRoundScenario } from './support/jm-015-round-scenario.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦草稿模板复用与复制换装 API',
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

test('JM-015 编辑草稿按任务持久化、幂等、旧稿不覆盖新稿、跨任务拒绝且不改动正式任务', async () => {
  await runDraftScenario(await jm015Base(jmContext(), env, 'draft'))
})

test('JM-015 素材模板保存与套用核对：素材来自模板，文案、语速、预算、分段与提示词保持，删除恢复与锁定校验', async () => {
  await runTemplateScenario(await jm015Base(jmContext(), env, 'template'))
})

test('JM-015 复制换装不继承原消耗、手改提示词或越权引用，旧任务保持可打开', async () => {
  await runCopyScenario(await jm015Base(jmContext(), env, 'copy'))
})

test('JM-015 带版本剪辑稿导出与任务、计划分段、提示词、参考、预算及只读权限一致并过滤敏感字段', async () => {
  await runExportScenario(await jm015Base(jmContext(), env, 'export'))
})

test('JM-015 同任务保存历史后重制：任务 ID 不变、历史下载、计划段、手改提示词、引用、预算支出授权、幂等与错路径', async () => {
  await runRoundScenario(jmContext(), env)
})

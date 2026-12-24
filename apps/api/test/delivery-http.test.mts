import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { runWorkbenchArchivesScenario } from './support/delivery-http-workbench-scenarios.mts'
import { runScopeDenialScenario } from './support/delivery-http-scope-scenarios.mts'
import { runPartialRetryScenario } from './support/delivery-http-retry-scenarios.mts'
import { runArchiveKeyScenario } from './support/delivery-http-idempotency-scenarios.mts'
import { runGrantRenewalScenario } from './support/delivery-http-grant-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'delivery',
    label: '交付 API',
    readGrantTtlSeconds: 2,
  })
})

after(async () => {
  await env?.stop()
})

function deliveryContext(): PermissionContext {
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

test('三类工作台分别提供按日期归档、清单摘要、详情与授权下载', async () => {
  await runWorkbenchArchivesScenario(deliveryContext(), env.platform)
})

test('未授权、跨工作台跨项目、只读成员与开通撤销均被拒绝，本机路径字段被拒绝且不写目录', async () => {
  await runScopeDenialScenario(deliveryContext(), env.platform)
})

test('部分上传失败后仅补传失败项，重试幂等且清单摘要一致并保留旧引用', async () => {
  await runPartialRetryScenario(deliveryContext(), env.platform)
})

test('相同 archiveKey 的重试返回原归档且不重复上传，不同内容冲突', async () => {
  await runArchiveKeyScenario(deliveryContext(), env.platform)
})

test('下载授权过期返回过期错误，续签仅重签同一归档版本且不重新上传作品', async () => {
  await runGrantRenewalScenario(deliveryContext(), env.platform)
})

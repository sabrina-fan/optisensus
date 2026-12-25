import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import { budgetTestBase } from './support/jm-009-http-fixtures.mts'
import {
  budgetPermissionAndIsolationScenario,
  estimateRequoteAndPauseScenario,
  idempotencyAndConcurrencyScenario,
  lifecycleReconcileAndReviewScenario,
} from './support/jm-009-http-scenarios.mts'

let env: ApiHttpTestEnvironment

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: '即梦费用估算与预算上限 API',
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

test('逐段报价、缺价目暂停、预算零值拒绝、差额阻断与修改时长重报价', async () => {
  await estimateRequoteAndPauseScenario(await budgetTestBase(jmContext(), env.modelsSimulator!, 'quote'))
})

test('重复请求幂等不重复占额与并发账户预留隔离', async () => {
  await idempotencyAndConcurrencyScenario(
    await budgetTestBase(jmContext(), env.modelsSimulator!, 'conc', 450),
  )
})

test('取消释放、异常待核对、实际支出结算与冲正对账并与平台账本一致', async () => {
  await lifecycleReconcileAndReviewScenario(await budgetTestBase(jmContext(), env.modelsSimulator!, 'life'))
})

test('预算接口鉴权、跨项目/跨工作台隔离、只读角色与零敏感泄露', async () => {
  await budgetPermissionAndIsolationScenario(await budgetTestBase(jmContext(), env.modelsSimulator!, 'sec'))
})

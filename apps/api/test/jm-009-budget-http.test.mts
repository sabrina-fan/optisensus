import assert from 'node:assert/strict'
import { createSyntheticGroup } from './support/projects-http-flow.mts'
import { listModels } from './support/jm-http-flow.mts'
import { meteredCostScenario } from './support/jm-metered-quote.mts'
import { cnyCostScenario } from './support/jm-cny-cost.mts'
import { cnyScenario } from './support/jm-cny.mts'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { openingIdFor, type PermissionContext } from './support/permissions-http-flow.mts'
import { budgetTestBase } from './support/jm-009-http-fixtures.mts'
import {
  budgetPermissionAndIsolationScenario,
  estimateRequoteAndPauseScenario,
  idempotencyAndConcurrencyScenario,
  lifecycleReconcileAndReviewScenario,
} from './support/jm-009-http-scenarios.mts'
import {
  concurrentSettleAndTerminalScenario,
  overLimitScenario,
} from './support/jm-009-http-settle-scenarios.mts'
import { budgetSecurityScenario } from './support/jm-009-http-security-scenarios.mts'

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

test('并发结算只结算一次，终态不可覆盖且重复通知幂等', async () => {
  await concurrentSettleAndTerminalScenario(await budgetTestBase(jmContext(), env.modelsSimulator!, 'settle'))
})

test('预算接口鉴权、跨项目/跨工作台隔离、只读角色与零敏感泄露', async () => {
  await budgetPermissionAndIsolationScenario(await budgetTestBase(jmContext(), env.modelsSimulator!, 'sec'))
})

test('用户接口拒绝伪造事实、跨成员隔离、进行中不可释放与管理员冲正幂等', async () => {
  await budgetSecurityScenario(await budgetTestBase(jmContext(), env.modelsSimulator!, 'sec2'))
})

test('JM-009 实际回执超出账户上限时整笔结算回滚，保留预留与待核对依据', async () => {
  await overLimitScenario(await budgetTestBase(jmContext(), env.modelsSimulator!, 'overlimit', 60))
})

test('JM-CNY 人民币独立读写，按段占额，超精度不能改旧值', async () => {
  await cnyScenario(jmContext(), env.modelsSimulator!)
})

test('JM-009 计量预览区分生成前置、待核与零费用', meteredCostScenario)

test('JM-CNY 正式生成绑定报价与实扣，错版及重复回执不多扣', cnyCostScenario)

const fee = 'provider_fee_micros'
const cny = (amount: string) => ({ currency: 'CNY', amount })

async function summaryFixture(workbench: 'ic' | 'cy' | 'jm') {
  const ctx = jmContext()
  const group = await createSyntheticGroup(ctx, 'totals-' + workbench, workbench)
  const base = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/' + workbench + '/usage'
  const { cookie, userId } = group.account
  async function add(model: string, unit: string, amount: number | string) {
    const limit = typeof amount === 'string' ? { limitAmountCny: cny(amount) } : { limitAmount: amount }
    const saved = await ctx.client.request(base + '/budgets', {
      method: 'PUT',
      cookie,
      body: { entitlementId: openingIdFor(group.namespace), model, unit, userId, ...limit },
    })
    assert.equal(saved.status, 200)
  }
  return {
    add,
    read: () => ctx.client.request(base + '/summary', { cookie }),
    models: () => listModels(ctx, group),
  }
}

for (const bench of ['ic', 'cy', 'jm'] as const) {
  test('MP-CNY 大额汇总保留安全旧值，分开人民币、未知币种与 Token ' + bench, async () => {
    const f = await summaryFixture(bench)
    await f.add('a', fee, '9007199254.740991')
    assert.partialDeepStrictEqual((await f.read()).body, { totals: { limitAmount: Number.MAX_SAFE_INTEGER } })
    await f.add('b', fee, '0.000001')
    if (bench === 'jm') {
      const response = await f.models()
      assert.equal(response.status, 200)
      assert.partialDeepStrictEqual(response.body, {
        budget: {
          totals: { limitAmount: null, limit_amount_cny: cny('9007199254.740992'), reservedAmount: 0 },
        },
      })
    }
    await f.add('c', fee, 1)
    await f.add('d', 'total_tokens', 50000)
    const summary = await f.read()
    assert.equal(summary.status, 200)
    assert.partialDeepStrictEqual(summary.body, {
      totals: {
        limitAmount: null,
        availableAmount: null,
        reservedAmount: 0,
        settledAmount: 0,
        reversedAmount: 0,
      },
      counts: { accounts: 4, reservations: 0, ledgerEntries: 0 },
      totalsByUnit: [
        { unit: fee, feeCurrency: 'CNY', limitAmount: '9007199254740992' },
        { unit: fee, feeCurrency: null, limitAmount: '1' },
        { unit: 'total_tokens', feeCurrency: null, limitAmount: '50000' },
      ],
    })
  })
}

test('JM 视频定价拒绝缺失和跨台开通号，拒绝后首次合法定价仍为首版', async () => {
  const ctx = jmContext()
  const group = await createSyntheticGroup(ctx, 'jm-price-owner', 'jm')
  const other = await createSyntheticGroup(ctx, 'jm-price-other', 'jm')
  const url = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/jm/usage/pricing-rules`
  const price = (entitlementId?: string) =>
    ctx.client.request(url, {
      method: 'POST',
      cookie: group.account.cookie,
      body: {
        entitlementId,
        taskKind: 'jm_video_720p',
        operation: 'video.generate',
        model: 'synthetic-video-v1',
        terms: [
          {
            unit: 'provider_fee_micros',
            estimateAmount: 20,
            multiplierNumerator: 1,
            multiplierDenominator: 1,
          },
        ],
      },
    })
  assert.equal((await price()).status, 403)
  assert.equal((await price(openingIdFor(other.namespace))).status, 403)
  const created = await price(openingIdFor(group.namespace))
  assert.equal(created.status, 201)
  assert.partialDeepStrictEqual(created.body, { rule: { version: 1, active: true } })
})

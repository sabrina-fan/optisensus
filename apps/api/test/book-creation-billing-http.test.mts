import { openingIdFor } from './support/permissions-http-flow.mts'
import { checkBatchBilling } from './support/book-batch-billing.mts'
import { beforeNextFreeSubmit } from './support/book-model-simulator.mts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { createSyntheticGroup, type SyntheticGroup } from './support/projects-http-flow.mts'
import { startBookStudioApiHarness } from './support/book-studio-http-setup.mts'
import { assertError } from './support/book-studio-http-assert.mts'
import { studioPdf } from './support/book-studio-fixture.mts'
import { importStudioBook } from './support/book-studio-http-client.mts'
import {
  confirmCreation,
  createCreation,
  createDraftWithAudio,
  createFreePricingRule,
  creationResponseBody,
  creationRunOf,
  fetchCreationCatalog,
  planCreation,
  seedFreeProfiles,
} from './support/book-studio-creation-http-support.mts'

const model = 'synthetic-book-free'
const speechModel = 'synthetic-transcription-v1'
const fee = 'provider_fee_micros'
const compute = 'compute_ms'

function putBookBudget(
  ctx: FlowContext,
  group: SyntheticGroup,
  model: string,
  unit: string,
  limitAmount: number,
) {
  const { cookie, userId } = group.account
  const entitlementId = openingIdFor(group.namespace)
  return ctx.client.request(`/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/usage/budgets`, {
    method: 'PUT',
    cookie,
    body: { entitlementId, userId, model, unit, limitAmount },
  })
}

function usage(ctx: FlowContext, group: SyntheticGroup) {
  const base = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/usage`
  const cookie = group.account.cookie
  return {
    async configure(specificEnabled: boolean) {
      for (const modelId of [model, speechModel]) {
        for (const unit of [fee, compute]) {
          const response = await putBookBudget(ctx, group, modelId, unit, 1_000_000)
          assert.equal(response.status, 200, response.text)
        }
      }
      const speech = await ctx.client.request(base + '/pricing-rules', {
        method: 'POST',
        cookie,
        body: {
          entitlementId: openingIdFor(group.namespace),
          taskKind: 'speech',
          operation: 'speech.transcribe',
          model: speechModel,
          terms: [{ unit: compute, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
        },
      })
      assert.equal(speech.status, 201, speech.text)
      const specific = specificEnabled ? await createFreePricingRule(ctx, group) : null
      const general = await ctx.client.request(base + '/pricing-rules', {
        method: 'POST',
        cookie,
        body: {
          entitlementId: openingIdFor(group.namespace),
          taskKind: 'model_invocation',
          operation: 'book.free',
          model,
          terms: [{ unit: compute, estimateAmount: 99, multiplierNumerator: 7, multiplierDenominator: 1 }],
        },
      })
      assert.equal(general.status, 201, general.text)
      return specific ?? (general.body as { rule: { id: string; version: number } }).rule
    },
    async summary() {
      const response = await ctx.client.request(base + '/summary', { cookie })
      assert.equal(response.status, 200, response.text)
      return response.body as {
        reservations: {
          model: string
          userId: string
          pricingRuleId: string
          unit: string
          estimatedAmount: number
          status: string
          measuredQuantity: number
          settledAmount: number
        }[]
        ledgerEntries: unknown[]
      }
    },
  }
}

async function quotedRun(t: TestContext, specificEnabled = true) {
  const harness = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' } })
  t.after(() => harness.stop())
  const { ctx, simulator } = harness
  const group = await createSyntheticGroup(ctx, 'free-cost', 'cy')
  seedFreeProfiles(harness, group.namespace)
  const book = await importStudioBook(ctx, group, studioPdf())
  const ledger = usage(ctx, group)
  const rule = await ledger.configure(specificEnabled)
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const response = await createCreation(ctx, group, book.id, draft.id, {
    mode: 'free',
    brief: '晨间习惯的三幅画面',
    profileKey: 'free-default',
  })
  const run = creationRunOf(creationResponseBody(response))
  assert.equal(run.status, 'awaiting-confirmation')
  assert.equal(run.billing?.pricingRuleId, rule.id)
  const confirmation = run.confirmation as Record<string, unknown>
  const confirm = () =>
    confirmCreation(ctx, group, book.id, run.id, {
      confirmationId: confirmation.id,
      billingDigest: confirmation.digest,
      confirmed: true,
    })
  return { ctx, simulator, group, ledger, rule, confirm, book, draft, run, submissions: harness.submissions }
}

test('CY-012 确认的自由创作专属价目约束实际预留与结算，重复确认不再扣费', { timeout: 160_000 }, async (t) => {
  const { simulator, group, ledger, rule, confirm } = await quotedRun(t)
  assert.deepEqual(
    (await ledger.summary()).reservations.filter((r) => r.model === model),
    [],
  )
  assert.equal(creationRunOf(creationResponseBody(await confirm())).status, 'completed')
  const settled = await ledger.summary()
  const free = settled.reservations.filter((r) => r.model === model)
  assert.deepEqual(
    free.toSorted((a, b) => a.unit.localeCompare(b.unit)).map((r) => [r.unit, r.estimatedAmount]),
    [
      [compute, 6000],
      [fee, 2400],
    ],
  )
  for (const row of free) {
    assert.equal(row.model, model)
    assert.equal(row.userId, group.account.userId)
    assert.equal(row.pricingRuleId, rule.id)
    assert.equal(row.status, 'settled')
    assert.equal(row.measuredQuantity, row.settledAmount)
  }
  assert.equal(creationRunOf(creationResponseBody(await confirm())).status, 'completed')
  assert.equal(simulator.operations.filter((op) => op.kind === 'submit' && op.modelId === model).length, 1)
  assert.deepEqual((await ledger.summary()).ledgerEntries, settled.ledgerEntries)
})

test('CY-012 报价后发布同模型新价目，确认原单不得预留、扣费或再次调用', async (t) => {
  const { ctx, group, ledger, simulator, rule, confirm } = await quotedRun(t)
  const before = await ledger.summary()
  const published = await createFreePricingRule(ctx, group)
  assert.notEqual(published.id, rule.id)
  assert.equal(published.version, rule.version + 1)
  assertError(await confirm(), 409, 'BOOK_CREATION_CONFIRMATION_INVALID')
  const after = await ledger.summary()
  assert.deepEqual(after.reservations, before.reservations)
  assert.deepEqual(after.ledgerEntries, before.ledgerEntries)
  assert.equal(simulator.operations.filter((op) => op.kind === 'submit' && op.modelId === model).length, 0)
})

test('CY-012 已启用预算时无匹配价目，目录标明不可用，预检与创建均阻断', async (t) => {
  const { ctx, group, book, draft, ledger, simulator } = await quotedRun(t)
  const request = { mode: 'free', brief: '合成场景', profileKey: 'free-invalid' }
  const before = await ledger.summary()
  const catalog = await fetchCreationCatalog(ctx, group, book.id)
  const missing = catalog.freeModels.find((entry) => entry.profileKey === request.profileKey)
  assert.ok(missing?.billing)
  assert.match(missing.billing.description, /缺少定价规则/u)
  assert.equal(missing.available, false)
  assertError(
    await planCreation(ctx, group, book.id, draft.id, request),
    422,
    'BOOK_CREATION_MODEL_UNAVAILABLE',
  )
  assertError(
    await createCreation(ctx, group, book.id, draft.id, request),
    422,
    'BOOK_CREATION_MODEL_UNAVAILABLE',
  )
  assert.deepEqual((await fetchCreationCatalog(ctx, group, book.id)).runs, catalog.runs)
  assert.deepEqual(await ledger.summary(), before)
  assert.equal(
    simulator.operations.filter((op) => op.kind === 'submit' && op.modelId === missing.modelId).length,
    0,
  )
})

test('CY-012 allow 仅在没有预算账户时免预留，启用账户后重新核对待确认报价', async (t) => {
  const harness = await startBookStudioApiHarness({
    apiEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow' },
  })
  t.after(() => harness.stop())
  const { ctx, simulator } = harness
  const group = await createSyntheticGroup(ctx, 'free-allow', 'cy')
  seedFreeProfiles(harness, group.namespace)
  const book = await importStudioBook(ctx, group, studioPdf())
  const draft = await createDraftWithAudio(ctx, group, book.id)
  const ledger = usage(ctx, group)
  const request = { mode: 'free', brief: '合成阅读画面', profileKey: 'free-default' }
  const quote = async () => {
    const response = await createCreation(ctx, group, book.id, draft.id, request)
    const run = creationRunOf(creationResponseBody(response))
    assert.match(run.billing?.description ?? '', /不预留、不扣减预算/u)
    return () =>
      confirmCreation(ctx, group, book.id, run.id, {
        confirmationId: run.confirmation?.id,
        billingDigest: run.confirmation?.digest,
        confirmed: true,
      })
  }
  const first = await quote()
  assert.equal(creationRunOf(creationResponseBody(await first())).status, 'completed')
  assert.deepEqual((await ledger.summary()).reservations, [])
  assert.deepEqual((await ledger.summary()).ledgerEntries, [])
  await createFreePricingRule(ctx, group)
  const second = await quote()
  const account = await putBookBudget(ctx, group, model, compute, 10000)
  assert.equal(account.status, 200, account.text)
  assertError(await second(), 409, 'BOOK_CREATION_CONFIRMATION_INVALID')
  const catalog = await fetchCreationCatalog(ctx, group, book.id)
  assert.equal(catalog.freeModels.find((entry) => entry.profileKey === 'free-invalid')?.available, false)
  assert.deepEqual((await ledger.summary()).reservations, [])
  assert.equal(simulator.operations.filter((op) => op.kind === 'submit' && op.modelId === model).length, 1)
})

test('CY-012 通用价目回退按报价模型和版本调用，预留原额，仅实测量乘倍率', async (t) => {
  const { simulator, ledger, rule, confirm, run, ctx, group, book, draft } = await quotedRun(t, false)
  const plan = creationResponseBody(await planCreation(ctx, group, book.id, draft.id, run.request)).plan
  assert.deepEqual((plan as { billing: unknown }).billing, run.billing)
  assert.equal(run.billing?.taskKind, 'model_invocation')
  assert.equal(run.billing.pricingRuleVersion, rule.version)
  assert.equal(run.model?.modelId, model)
  assert.equal(creationRunOf(creationResponseBody(await confirm())).status, 'completed')
  const submits = simulator.operations.filter((op) => op.kind === 'submit' && op.modelId === model)
  assert.deepEqual(
    submits.map((op) => op.configVersion),
    [run.model.configVersion],
  )
  const free = (await ledger.summary()).reservations.filter((row) => row.model === model)
  assert.deepEqual(
    free.map((r) => [r.pricingRuleId, r.unit, r.estimatedAmount, r.measuredQuantity, r.settledAmount]),
    [[rule.id, compute, 99, 17, 119]],
  )
  assert.match(run.billing.description, /通用定价规则.*预留 99.*实际用量 × 7\/1/u)
})

test('CY-012 报价后同一配置发布新版本，原确认不得调用或扣费', async (t) => {
  const { simulator, ledger, confirm, group, run } = await quotedRun(t)
  const before = await ledger.summary()
  const version = simulator.publish(group.namespace, 'free-default', {})
  assert.notEqual(version, run.model?.configVersion)
  assertError(await confirm(), 409, 'BOOK_CREATION_CONFIRMATION_INVALID')
  assert.deepEqual(await ledger.summary(), before)
  assert.equal(simulator.operations.filter((op) => op.kind === 'submit' && op.modelId === model).length, 0)
})

test('CY-012 deny 无预算账户时即使有价目也不提供可确认模型', async (t) => {
  const harness = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' } })
  t.after(() => harness.stop())
  const { ctx } = harness
  const group = await createSyntheticGroup(ctx, 'free-deny', 'cy')
  seedFreeProfiles(harness, group.namespace)
  const book = await importStudioBook(ctx, group, studioPdf())
  await createFreePricingRule(ctx, group)
  const catalog = await fetchCreationCatalog(ctx, group, book.id)
  assert.equal(catalog.defaultFreeProfileKey, null)
  assert.equal(
    catalog.freeModels.some((entry) => entry.available),
    false,
  )
  assert.match(
    catalog.freeModels.find((entry) => entry.modelId === model)?.billing?.description ?? '',
    /缺少预算账户/u,
  )

  const fund = async (unit: string) => {
    const response = await putBookBudget(ctx, group, model, unit, 10000)
    assert.equal(response.status, 200, response.text)
    return fetchCreationCatalog(ctx, group, book.id)
  }
  const partial = await fund(compute)
  assert.equal(partial.defaultFreeProfileKey, null)
  assert.equal(partial.freeModels.find((entry) => entry.modelId === model)?.available, false)
  const funded = await fund(fee)
  assert.equal(funded.defaultFreeProfileKey, 'free-default')
  assert.equal(funded.freeModels.find((entry) => entry.modelId === model)?.available, true)
  assert.deepEqual((await usage(ctx, group).summary()).reservations, [])
})

test('CY-012 核价后在中台接单前换版，原确认不能产生新版本调用或扣费', async (t) => {
  const { simulator, group, submissions, run, confirm, ledger } = await quotedRun(t)
  beforeNextFreeSubmit(submissions, () => {
    const version = simulator.publish(group.namespace, 'free-default', {})
    assert.notEqual(version, run.model?.configVersion)
  })
  const response = await confirm()
  assertError(response, 409, 'BOOK_CREATION_CONFIRMATION_INVALID')
  assert.deepEqual(submissions.find((s) => s.purpose === 'book.free')?.expectedModel, {
    modelId: model,
    configVersion: run.model?.configVersion,
  })
  assert.equal(simulator.operations.filter((op) => op.kind === 'submit' && op.modelId === model).length, 0)
  const free = (await ledger.summary()).reservations.filter((r) => r.model === model)
  assert.ok(free.length > 0)
  assert.ok(free.every((r) => r.status === 'released' && !r.settledAmount))
})

for (const state of ['legacy', 'pending', 'confirmed'] as const) {
  test(`CY-012/CY-015 批量自由创作计费 ${state}，换价与撤权阻断，重复确认不重扣`, async (t) => {
    await checkBatchBilling(t, state)
  })
}

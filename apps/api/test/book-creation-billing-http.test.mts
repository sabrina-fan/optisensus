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
  seedFreeProfiles,
} from './support/book-studio-creation-http-support.mts'

const model = 'synthetic-book-free'
const speechModel = 'synthetic-transcription-v1'
const fee = 'provider_fee_micros'
const compute = 'compute_ms'

function usage(ctx: FlowContext, group: SyntheticGroup) {
  const base = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/usage`
  const cookie = group.account.cookie
  return {
    async configure() {
      for (const modelId of [model, speechModel]) {
        for (const unit of [fee, compute]) {
          const response = await ctx.client.request(base + '/budgets', {
            method: 'PUT',
            cookie,
            body: { userId: group.account.userId, model: modelId, unit, limitAmount: 1_000_000 },
          })
          assert.equal(response.status, 200, response.text)
        }
      }
      const speech = await ctx.client.request(base + '/pricing-rules', {
        method: 'POST',
        cookie,
        body: {
          taskKind: 'speech',
          operation: 'speech.transcribe',
          model: speechModel,
          terms: [{ unit: compute, estimateAmount: 100, multiplierNumerator: 1, multiplierDenominator: 1 }],
        },
      })
      assert.equal(speech.status, 201, speech.text)
      const specific = await createFreePricingRule(ctx, group)
      const general = await ctx.client.request(base + '/pricing-rules', {
        method: 'POST',
        cookie,
        body: {
          taskKind: 'model_invocation',
          operation: 'book.free',
          model,
          terms: [{ unit: compute, estimateAmount: 99, multiplierNumerator: 7, multiplierDenominator: 1 }],
        },
      })
      assert.equal(general.status, 201, general.text)
      return specific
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

async function quotedRun(t: TestContext) {
  const harness = await startBookStudioApiHarness({ apiEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'deny' } })
  t.after(() => harness.stop())
  const { ctx, simulator } = harness
  const group = await createSyntheticGroup(ctx, 'free-cost', 'cy')
  seedFreeProfiles(harness, group.namespace)
  const book = await importStudioBook(ctx, group, studioPdf())
  const ledger = usage(ctx, group)
  const rule = await ledger.configure()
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
  return { ctx, simulator, group, ledger, rule, confirm }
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

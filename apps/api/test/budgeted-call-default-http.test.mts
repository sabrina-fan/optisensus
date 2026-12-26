import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startModelHarness } from './support/mp-005-harness.mts'
import { submitBody } from './support/mp-005-test-support.mts'
import { SYNC_MODEL, usagePath, type SummaryView } from './support/budgeted-call-http-fixtures.mts'

test('默认未显式开启无预算模式时 fail-closed，只读查询不受阻断', async (t) => {
  const denied = await startModelHarness({
    extraEnv: { OPTISENSUS_BUDGET_UNCONFIGURED_MODE: undefined },
  })
  t.after(() => denied.close())
  const sc = await denied.newScenario('ic')
  const ns = sc.group.namespace
  denied.simulator.seedCredential(ns, { alias: `cred-${SYNC_MODEL}` })
  denied.simulator.seedProfile(ns, {
    purpose: 'text.generate',
    profileKey: 'budget-chat',
    displayName: '预算合成模型',
    modelId: SYNC_MODEL,
    provider: 'http',
    credentialAlias: `cred-${SYNC_MODEL}`,
    capabilities: ['text.generate'],
    parameters: { prompt: { type: 'string', required: true, minLength: 1 } },
  })
  const opsBefore = denied.simulator.operations.length
  const requestsBefore = denied.simulator.requests.length
  const submitted = await denied.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('budget-default-deny-1', { profileKey: 'budget-chat' }),
  })
  assert.equal(submitted.status, 409, submitted.text)
  assert.equal((submitted.body as { code: string }).code, 'BUDGET_ACCOUNT_MISSING')
  assert.equal(denied.simulator.operations.length, opsBefore)
  assert.equal(denied.simulator.requests.length, requestsBefore)
  const budgetSummary = await denied.request(usagePath(sc, '/summary'), {
    cookie: sc.group.account.cookie,
  })
  assert.equal(budgetSummary.status, 200, budgetSummary.text)
  const view = budgetSummary.body as SummaryView
  assert.equal(view.counts.accounts, 0)
  assert.equal(view.counts.reservations, 0)
  assert.equal(view.ledgerEntries.length, 0)
  const read = await denied.api(sc, '/invocations/00000000-0000-4000-8000-0000000000aa')
  assert.equal(read.status, 404, read.text)
  assert.equal((read.body as { code: string }).code, 'MODEL_INVOCATION_NOT_FOUND')
  assert.equal(denied.simulator.requests.length, requestsBefore + 1)
})

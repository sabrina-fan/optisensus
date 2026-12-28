import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COMPUTE,
  FEE,
  SYNC_MODEL,
  account,
  budgetApi,
  configureModelBudget,
  createRule,
  newModelScenario,
  putBudget,
  reservationsByUsage,
  submission,
  submit,
  summary,
  activeHarness as harness,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

test('显式开启无预算模式后允许调用且不产生预留', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  const invocation = submission(await submit(sc, 'budget-allow-1'))
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.usageId, `usage_${invocation.invocationId}`)
  const view = await summary(sc)
  assert.equal(view.counts.accounts, 0)
  assert.equal(view.counts.reservations, 0)
  assert.equal(view.ledgerEntries.length, 0)
})

test('有预算账户时 fail-closed：缺价目、缺模型账户、额度不足均在调用平台前拒绝', async () => {
  const missingRule = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(missingRule, SYNC_MODEL, FEE, 1000)
  const opsBeforeMissing = harness.simulator.operations.length
  const reqBeforeMissing = harness.simulator.requests.length
  const noRule = await submit(missingRule, 'budget-no-rule-1')
  assert.equal(noRule.status, 409, noRule.text)
  assert.equal((noRule.body as { code: string }).code, 'PRICING_RULE_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeMissing)
  assert.equal(harness.simulator.requests.length, reqBeforeMissing)
  assert.equal((await summary(missingRule)).reservations.length, 0)

  const missingAccount = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(missingAccount, 'vendor-other-account', FEE, 1000)
  await createRule(missingAccount, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 100 },
  ])
  const opsBeforeAccount = harness.simulator.operations.length
  const reqBeforeAccount = harness.simulator.requests.length
  const noAccount = await submit(missingAccount, 'budget-no-account-1')
  assert.equal(noAccount.status, 409, noAccount.text)
  assert.equal((noAccount.body as { code: string }).code, 'BUDGET_ACCOUNT_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeAccount)
  assert.equal(harness.simulator.requests.length, reqBeforeAccount)

  const insufficient = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(insufficient, SYNC_MODEL, FEE, 5)
  await createRule(insufficient, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 10 },
  ])
  const opsBeforeLimit = harness.simulator.operations.length
  const reqBeforeLimit = harness.simulator.requests.length
  const exceeded = await submit(insufficient, 'budget-exceeded-1')
  assert.equal(exceeded.status, 409, exceeded.text)
  assert.equal((exceeded.body as { code: string }).code, 'BUDGET_EXCEEDED')
  assert.equal(harness.simulator.operations.length, opsBeforeLimit)
  assert.equal(harness.simulator.requests.length, reqBeforeLimit)
  const view = await summary(insufficient)
  assert.equal(view.reservations.length, 0)
  assert.equal(view.ledgerEntries.length, 0)
})

test('作用域存在任何账户后，缺失当前用户或单位账户仍 fail-closed', async () => {
  const otherUser = await newModelScenario({ modelId: SYNC_MODEL })
  const member = await harness.addMember(otherUser)
  const funded = await budgetApi(otherUser, '/budgets', {
    method: 'PUT',
    body: {
      entitlementId: openingIdFor(otherUser.group.namespace),
      userId: member.userId,
      model: SYNC_MODEL,
      unit: FEE,
      limitAmount: 1000,
    },
  })
  assert.equal(funded.status, 200, funded.text)
  await createRule(otherUser, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 100 },
  ])
  const opsBeforeUser = harness.simulator.operations.length
  const reqBeforeUser = harness.simulator.requests.length
  const noUserAccount = await submit(otherUser, 'budget-other-user-1')
  assert.equal(noUserAccount.status, 409, noUserAccount.text)
  assert.equal((noUserAccount.body as { code: string }).code, 'BUDGET_ACCOUNT_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeUser)
  assert.equal(harness.simulator.requests.length, reqBeforeUser)
  assert.equal((await summary(otherUser)).reservations.length, 0)

  const missingUnit = await newModelScenario({ modelId: SYNC_MODEL })
  await putBudget(missingUnit, SYNC_MODEL, FEE, 1000)
  await createRule(missingUnit, 'model_invocation', 'text.generate', SYNC_MODEL, [
    { unit: FEE, estimateAmount: 100 },
    { unit: COMPUTE, estimateAmount: 50 },
  ])
  const opsBeforeUnit = harness.simulator.operations.length
  const reqBeforeUnit = harness.simulator.requests.length
  const noUnitAccount = await submit(missingUnit, 'budget-missing-unit-1')
  assert.equal(noUnitAccount.status, 409, noUnitAccount.text)
  assert.equal((noUnitAccount.body as { code: string }).code, 'BUDGET_ACCOUNT_MISSING')
  assert.equal(harness.simulator.operations.length, opsBeforeUnit)
  assert.equal(harness.simulator.requests.length, reqBeforeUnit)
  const unitView = await summary(missingUnit)
  assert.equal(unitView.reservations.length, 0)
  assert.equal(unitView.ledgerEntries.length, 0)
  assert.equal(account(unitView, FEE, SYNC_MODEL).reservedAmount, 0)
})

test('同步成功按真实 usageId 结算一次，重放不重复扣费', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const response = await submit(sc, 'budget-sync-1')
  assert.equal(response.status, 202, response.text)
  const body = response.body as {
    replayed: boolean
    invocation: {
      invocationId: string
      status: string
      usageId: string | null
      providerRequestId: string | null
    }
  }
  assert.equal(body.replayed, false)
  const invocation = body.invocation
  assert.equal(invocation.status, 'succeeded')
  assert.equal(invocation.usageId, `usage_${invocation.invocationId}`)
  const bound = await summary(sc)
  const reservations = reservationsByUsage(bound, invocation.usageId!)
  assert.equal(reservations.length, 2)
  for (const entry of reservations) {
    assert.equal(entry.status, 'settled')
    assert.equal(entry.executionId, invocation.providerRequestId)
  }
  const fee = reservations.find((entry) => entry.unit === FEE)!
  const compute = reservations.find((entry) => entry.unit === COMPUTE)!
  assert.equal(fee.measuredQuantity, 0)
  assert.equal(fee.settledAmount, 0)
  assert.equal(compute.measuredQuantity, 17)
  assert.equal(compute.settledAmount, 17)
  assert.equal(account(bound, FEE, SYNC_MODEL).reservedAmount, 0)
  assert.equal(account(bound, COMPUTE, SYNC_MODEL).settledAmount, 17)
  const ledgerIds = bound.ledgerEntries.map((entry) => entry.id).join(',')
  assert.deepEqual(bound.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
  const operations = harness.simulator.operations.length
  const replay = await submit(sc, 'budget-sync-1')
  assert.equal(replay.status, 200, replay.text)
  const replayBody = replay.body as {
    replayed: boolean
    invocation: { invocationId: string; usageId: string | null }
  }
  assert.equal(replayBody.replayed, true)
  assert.equal(replayBody.invocation.invocationId, invocation.invocationId)
  assert.equal(replayBody.invocation.usageId, invocation.usageId)
  assert.equal(harness.simulator.operations.length, operations)
  const replayed = await summary(sc)
  assert.equal(replayed.reservations.length, 2)
  assert.equal(replayed.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  assert.equal(account(replayed, COMPUTE, SYNC_MODEL).settledAmount, 17)
})

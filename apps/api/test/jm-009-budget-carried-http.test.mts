import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  budgetOf,
  budgetTestBase,
  createBudgetTask,
  getBudget,
  putTaskBudget,
  releaseBudget,
  reserveBudget,
  seedJmPricingRules,
} from './support/jm-009-http-fixtures.mts'
import { assertJmError, getTask, taskOf } from './support/jm-http-flow.mts'
import {
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'

let harness: JmConcurrencyHarness
before(async () => {
  harness = await startJmConcurrencyHarness('JM-009 同轮已有支出与预留')
})
after(async () => harness?.env.stop())

// 模拟旧任务保留在 spent 中、没有对应平台预留的同轮支出。它只影响任务上限，不能新造平台扣款。
const carried = 100
async function legacyTask(slug: string, budget: number) {
  const base = await budgetTestBase(harness.context(), harness.simulator(), slug)
  await seedJmPricingRules(base, { rate720: 20, rate480: 1 })
  const task = await createBudgetTask(base, { budget, spent: carried })
  const read = async () => taskOf(await getTask(base.ctx, base.group, base.project.id, task.id), 200)
  const detail = async () => budgetOf(await getBudget(base, task.id))
  const quote = await detail()
  assert.equal(quote.unit, 'provider_fee_micros')
  assert.equal(quote.account?.reserved_amount, 0)
  assert.equal(quote.account?.settled_amount, 0)
  assert.equal(task.spent, carried)
  const idempotencyKey = 'carry-' + slug
  const reserve = () => reserveBudget(base, task.id, { segmentIndex: 1, idempotencyKey })
  return { base, task, read, detail, quote, reserve, idempotencyKey }
}

test('JM-009 任务上限不能调到同轮已有支出以下，拒绝后版本和余额不变', async () => {
  const { base, task, read } = await legacyTask('lower', 500)
  const response = await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: 1 })
  assertJmError(response, base.group, 422, 'JM_BUDGET_INVALID')
  const saved = await read()
  assert.equal(saved.version, task.version)
  assert.equal(saved.budget, task.budget)
  assert.equal(saved.spent, carried)
})

test('JM-009 全片报价未超限，但首段加已有支出超限时不得预留', async () => {
  const { base, task, quote, reserve, detail, read } = await legacyTask('hold', 500)
  assert.ok(quote.estimated_remaining && quote.estimated_remaining <= task.budget)
  const amount = quote.rows[0]?.estimated_amount
  assert.ok(amount && amount <= task.budget && amount + carried > task.budget)
  assertJmError(await reserve(), base.group, 409, 'JM_TASK_BUDGET_EXCEEDED')
  const after = await detail()
  assert.equal(after.reserved_total, 0)
  assert.equal(after.account?.reserved_amount, 0)
  assert.equal(after.ledger_entries.length, 0)
  assert.equal((await read()).spent, carried)
})

test('JM-009 待支出报价与任务上限相等时，差额应计入同轮已有支出', async () => {
  const { base, task, quote } = await legacyTask('gap', 2000)
  const remaining = quote.estimated_remaining
  assert.ok(remaining && remaining > carried)
  const adjusted = budgetOf(
    await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: remaining }),
  )
  assert.equal(adjusted.task_budget_shortfall, carried)
  assert.equal(adjusted.pause_reason, 'TASK_BUDGET_EXCEEDED')
  assert.equal(adjusted.paused, true)
})

test('JM-009 刚好够单段时同键只预留一次，取消后保留原支出，不补扣平台账户', async () => {
  const { base, task, read, quote, reserve, detail, idempotencyKey } = await legacyTask('exact', 2000)
  const amount = quote.rows[0]?.estimated_amount
  assert.ok(amount)
  budgetOf(await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: carried + amount }))
  budgetOf(await reserve())
  budgetOf(await reserve())
  const held = await read()
  assert.equal(held.spent, carried + amount)
  assert.equal((await detail()).account?.reserved_amount, amount)
  budgetOf(await putTaskBudget(base, task.id, { expectedVersion: held.version, budget: held.spent }))
  for (let i = 0; i < 2; i++) {
    budgetOf(
      await releaseBudget(base, task.id, idempotencyKey, {
        reason: 'cancelled_before_submit',
        kind: 'cancelled',
      }),
    )
  }
  const after = await detail()
  assert.equal((await read()).spent, carried)
  assert.equal(after.account?.reserved_amount, 0)
  assert.equal(after.account?.settled_amount, 0)
  assert.deepEqual(after.ledger_entries.map((e) => e.kind).sort(), ['release', 'reserve'])
})

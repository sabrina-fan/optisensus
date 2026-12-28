import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { taskBudgetUsed } from '../src/jm/budget-estimate.ts'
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
import {
  applyLibrary,
  assertJmError,
  getTask,
  jmSend,
  jmTaskPath,
  taskOf,
  updateTask,
} from './support/jm-http-flow.mts'
import { createReadyLibrary } from './support/jm-http-fixtures.mts'
import {
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'
import { restartPayload, roundResponseOf } from './support/jm-015-round-support.mts'

let harness: JmConcurrencyHarness
before(async () => {
  harness = await startJmConcurrencyHarness('JM-009 同轮已有支出与预留')
})
after(async () => harness?.env.stop())

// 模拟旧任务保留在 spent 中、没有对应平台预留的同轮支出。它只影响任务上限，不能新造平台扣款。
const carried = 100

test('JM-009 原版有效积分样本按分段时长估算，平台预留重放不产生双份占用', async () => {
  const base = await budgetTestBase(harness.context(), harness.simulator(), 'credits')
  await seedJmPricingRules(base, { rate720: 2, rate480: 1 })
  const task = await createBudgetTask(base, { credit_budget: 701, budget: 350 })
  const read = async () => budgetOf(await getBudget(base, task.id))
  const quote = await read()
  assert.equal(quote.rows.length, 2)
  const rows = quote.rows.map(({ index, duration }) => {
    const estimated = duration * (index === 1 ? 20 : 9)
    return { index, estimated, remaining: estimated }
  })
  const total = rows.reduce((sum, row) => sum + row.remaining, 0)
  assert.deepEqual(quote.credit_plan, {
    limit: 701,
    committed: 0,
    remaining_estimate: total,
    shortfall: Math.max(0, total - 701),
    rows,
  })
  assert.equal(quote.task_budget, 350)
  const idempotencyKey = 'test-credit-hold'
  for (let attempt = 0; attempt < 2; attempt++) {
    budgetOf(await reserveBudget(base, task.id, { segmentIndex: 1, idempotencyKey }))
  }
  const held = await read()
  assert.equal(held.credit_plan?.committed, rows[0]!.estimated)
  assert.equal(held.credit_plan?.remaining_estimate, rows[1]!.estimated)
  assert.equal(held.credit_plan?.rows[0]?.remaining, 0)
  assert.equal(held.reserved_total, quote.rows[0]!.duration * 2)
  const current = taskOf(await getTask(base.ctx, base.group, base.project.id, task.id), 200)
  const change = { expectedVersion: current.version, budget: 350 }
  assertJmError(
    await putTaskBudget(base, task.id, { ...change, credit_budget: 1 }),
    base.group,
    422,
    'JM_BUDGET_INVALID',
  )
  const adjusted = budgetOf(
    await putTaskBudget(base, task.id, { ...change, credit_budget: rows[0]!.estimated }),
  )
  assert.equal(adjusted.credit_plan?.shortfall, rows[1]!.estimated)
  assert.equal(adjusted.reserved_total, held.reserved_total)
  budgetOf(
    await releaseBudget(base, task.id, idempotencyKey, {
      reason: 'cancelled_before_submit',
      kind: 'cancelled',
    }),
  )
  const released = await read()
  assert.equal(released.credit_plan?.committed, 0)
  assert.equal(released.credit_plan?.remaining_estimate, total)
  assert.equal(released.reserved_total, 0)
})
async function legacyTask(slug: string, budget: number, spent = carried) {
  const base = await budgetTestBase(harness.context(), harness.simulator(), slug)
  await seedJmPricingRules(base, { rate720: 20, rate480: 1 })
  const task = await createBudgetTask(base, { budget, spent })
  const read = async () => taskOf(await getTask(base.ctx, base.group, base.project.id, task.id), 200)
  const detail = async () => budgetOf(await getBudget(base, task.id))
  const quote = await detail()
  assert.equal(quote.unit, 'provider_fee_micros')
  assert.equal(quote.account?.reserved_amount, 0)
  assert.equal(quote.account?.settled_amount, 0)
  assert.equal(task.spent, spent)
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
  assert.equal(adjusted.estimated_total, remaining + carried)
  assert.equal(adjusted.actual_spent_total, 0)
  assert.equal(adjusted.account_shortfall, 0)
  assert.equal(adjusted.reconciliation.task_net_total, 0)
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
  const during = await detail()
  assert.equal(during.account?.reserved_amount, amount)
  assert.equal(during.estimated_total, quote.estimated_total)
  assert.equal(during.actual_spent_total, 0)
  assert.equal(during.task_budget_shortfall, during.estimated_remaining)
  assertJmError(
    await putTaskBudget(base, task.id, { expectedVersion: held.version, budget: held.spent - 1 }),
    base.group,
    422,
    'JM_BUDGET_INVALID',
  )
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
  assert.equal(after.estimated_total, quote.estimated_total)
  assert.equal(after.actual_spent_total, 0)
  assert.equal(after.reconciliation.balanced, true)
  assert.deepEqual(after.ledger_entries.map((e) => e.kind).sort(), ['release', 'reserve'])
})

test('JM-009 已有支出锁住整单，重制后只在历史保留旧占用，重放不带回旧支出', async () => {
  const { base, task, read, detail } = await legacyTask('restart', 500)
  const { ctx, group, project } = base
  const edit = await updateTask(ctx, group, project.id, task.id, {
    name: task.name,
    script: task.script,
    speed: task.speed,
    scene: task.scene,
    expectedVersion: task.version,
    budget: 1,
  })
  assertJmError(edit, group, 409, 'JM_TASK_LOCKED')
  const library = await createReadyLibrary(ctx, group)
  const applied = await applyLibrary(ctx, group, project.id, task.id, { libraryId: library.id })
  assertJmError(applied, group, 409, 'JM_TASK_LOCKED')
  assert.equal((await read()).libraryId, null)
  const body = restartPayload(task, 'carry-next', { budget: 1 })
  const path = jmTaskPath(group, project.id) + '/' + task.id + '/restart'
  for (const unchanged of [false, true]) {
    const result = roundResponseOf(await jmSend(ctx, group, 'POST', path, body))
    assert.equal(result.unchanged, unchanged)
    assert.deepEqual(
      result.rounds.map((r) => r.spent),
      [carried],
    )
    const current = await read()
    assert.equal(current.spent, 0)
    assert.equal(current.budget, 1)
    const fresh = await detail()
    assert.equal(fresh.estimated_total, fresh.estimated_remaining)
    assert.equal(fresh.actual_spent_total, 0)
    assert.equal(fresh.ledger_entries.length, 0)
  }
})

test('JM-009 旧支出含小数时保留原值，任务所需额度按整微元计算，不写平台账单', async () => {
  const { base, task, read, quote } = await legacyTask('fraction', 500, 100.25)
  assert.ok(quote.estimated_remaining)
  assert.equal(quote.estimated_total, quote.estimated_remaining + 101)
  assert.equal(quote.actual_spent_total, 0)
  assert.equal(quote.ledger_entries.length, 0)
  assertJmError(
    await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: 100 }),
    base.group,
    422,
    'JM_BUDGET_INVALID',
  )
  budgetOf(await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: 101 }))
  assert.equal((await read()).spent, 100.25)
})

test('JM-009 缺省支出按零，结算净额与待核预留仍是占用下界', () => {
  assert.equal(taskBudgetUsed({ budgetRequests: [] }), 0)
  const budgetRequests = [
    { status: 'settled', reservedAmount: 0, settledAmount: 80, reversedAmount: 10 },
    { status: 'review_required', reservedAmount: 18, settledAmount: 0, reversedAmount: 0 },
  ] as const
  assert.equal(taskBudgetUsed({ budgetRequests }), 88)
  assert.equal(taskBudgetUsed({ budgetRequests, spent: 0 }), 88)
  assert.equal(taskBudgetUsed({ budgetRequests, spent: 88 }), 88)
  assert.equal(taskBudgetUsed({ budgetRequests, spent: 188 }), 188)
})

test('JM-009 只有缺省的支出可补零，畸形支出或账本金额不能降低所需额度', () => {
  for (const spent of [null, '0', false, NaN, Infinity, -Infinity, -1]) {
    assert.throws(() => taskBudgetUsed({ spent, budgetRequests: [] }), { code: 'JM_STATE_INCONSISTENT' })
  }
  for (const reservedAmount of [NaN, -1, Infinity]) {
    const request = { status: 'reserved', reservedAmount, settledAmount: 0, reversedAmount: 0 } as const
    assert.throws(() => taskBudgetUsed({ spent: 10, budgetRequests: [request] }), {
      code: 'JM_STATE_INCONSISTENT',
    })
  }
  for (const [settledAmount, reversedAmount] of [
    [NaN, 0],
    [10, -1],
    [10, 11],
    [10, Infinity],
  ] as const) {
    const request = { status: 'settled', reservedAmount: 0, settledAmount, reversedAmount } as const
    assert.throws(() => taskBudgetUsed({ budgetRequests: [request] }), { code: 'JM_STATE_INCONSISTENT' })
  }
})

import { openingIdFor, type PermissionContext } from './permissions-http-flow.mts'
import assert from 'node:assert/strict'
import {
  createBudgetTask,
  getBudget,
  putTaskBudget,
  reserveBudget,
  seedJmPricingRules,
  setTwoTenSecondSegments,
  budgetOf,
} from './jm-009-http-fixtures.mts'
import { seedBaseProfiles } from './jm-http-narration-fixtures.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import { getTask, taskOf } from './jm-http-flow.mts'
const yuan = (amount: string) => ({ currency: 'CNY', amount })
export async function cnyScenario(ctx: PermissionContext, simulator: Mp005Simulator) {
  const group = await createSyntheticGroup(ctx, 'jm-cny', 'jm')
  seedBaseProfiles(simulator, group.namespace)
  const project = await createNamedProject(ctx, group, '人民币分段')
  const base = { ctx, group, project, simulator }
  const task = await createBudgetTask(base, { budget: undefined, budget_cny: yuan('100') })
  assert.partialDeepStrictEqual(task, {
    budget: 100000000,
    budget_cny: yuan('100.000000'),
    credit_budget: 600,
    spent_cny: yuan('0.000000'),
  })
  const update = (budget_cny: unknown) =>
    putTaskBudget(base, task.id, { expectedVersion: task.version, budget_cny })
  for (const value of [
    yuan('1.0000000000000001'),
    yuan('0'),
    yuan(''),
    yuan('9007199254.740992'),
    { currency: 'USD', amount: '1' },
  ]) {
    assert.equal((await update(value)).status, 422)
  }
  assert.equal(
    (await putTaskBudget(base, task.id, { expectedVersion: task.version, budget: 42, budget_cny: yuan('1') }))
      .status,
    422,
  )
  assert.deepEqual(taskOf(await getTask(ctx, group, project, task.id), 200), task)
  await seedAccount(base)
  const changed = taskOf(await update(yuan('5.01')), 200)
  const resized = await setTwoTenSecondSegments(base, task.id, changed.version, task.segments, 8)
  assert.partialDeepStrictEqual(budgetOf(await getBudget(base, task.id)), {
    rows: [{ index: 2, estimated_amount_cny: yuan('2.400000') }],
  })
  await setTwoTenSecondSegments(base, task.id, resized.version, resized.segments)
  const view = () => getBudget(base, task.id).then((res) => budgetOf(res))
  const quote = await view()
  assert.equal(quote.paused, false)
  assert.partialDeepStrictEqual(quote.rows, [
    { estimated_amount_cny: yuan('5.000000'), can_reserve: true },
    { estimated_amount_cny: yuan('3.000000'), can_reserve: true },
  ])
  const reserve = (segmentIndex: number) =>
    reserveBudget(base, task.id, { segmentIndex, idempotencyKey: 'cny-' + segmentIndex })
  const first = await reserve(1)
  assert.equal(first.status, 200, first.text)
  assert.partialDeepStrictEqual(await view(), {
    paused: true,
    credit_plan: { committed: 0, limit: 600 },
    available_amount_cny: yuan('0.010000'),
    reserved_total_cny: yuan('5.000000'),
    rows: [{ index: 2, can_reserve: false }],
  })
  assert.equal((await reserve(2)).status, 409)
  await checkOtherProject(base)
}
async function checkOtherProject(base: Parameters<typeof createBudgetTask>[0]) {
  const { ctx, group } = base
  const other = { ...base, project: await createNamedProject(ctx, group, '另一项目') }
  const small = await createBudgetTask(other, { budget: undefined, budget_cny: yuan('0.000001') })
  const isolated = budgetOf(await getBudget(other, small.id))
  assert.partialDeepStrictEqual(isolated, {
    task_budget_cny: yuan('0.000001'),
    available_amount_cny: yuan('0.000001'),
    account: { available_amount_cny: yuan('195.000000') },
  })
  assert.deepEqual(isolated.requests, [])
}

async function seedAccount(base: Parameters<typeof createBudgetTask>[0]) {
  const { ctx, group } = base
  const url = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/jm/usage/budgets`
  const configured = await ctx.client.request(url, {
    method: 'PUT',
    cookie: group.account.cookie,
    body: {
      entitlementId: openingIdFor(group.namespace),
      userId: group.account.userId,
      unit: 'provider_fee_micros',
      model: 'synthetic-video-v1',
      limitAmountCny: yuan('200'),
    },
  })
  assert.equal(configured.status, 200, configured.text)
  await seedJmPricingRules(base, { rate720: 500000, rate480: 300000, cny: true })
}

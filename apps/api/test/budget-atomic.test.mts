import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { activeHarness, useBudgetHarness, FEE, COMPUTE } from './support/budgeted-call-http-fixtures.mts'
import type { TaskStore } from '../src/task-store.ts'

useBudgetHarness()

async function ledger(t: TestContext, model: string, limit: number, dual = true) {
  const { connectTaskDatabase } = (await import(
    new URL('../dist/task-store.js', import.meta.url).href
  )) as typeof import('../src/task-store.ts')
  const store: TaskStore = await connectTaskDatabase(
    activeHarness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!,
  )
  t.after(() => store.disconnect())
  const { workspaceId, namespace, workbench, account } = (await activeHarness.newScenario('ic')).group
  const scope = { workspaceId, ownerNamespace: namespace, workbench, projectId: 'synthetic-project' }
  const userId = account.userId
  const request = { taskKind: 'model_invocation', operation: 'text.generate' }
  const units: (typeof FEE | typeof COMPUTE)[] = dual ? [FEE, COMPUTE] : [FEE]
  for (const unit of units)
    await store.setBudgetAccount({
      ...scope,
      model,
      userId,
      unit,
      limitAmount: unit === FEE ? limit : 100,
      now: new Date(),
    })
  await store.createPricingRule({
    ...scope,
    ...request,
    model,
    now: new Date(),
    terms: units.map((unit) => ({
      unit,
      estimateAmount: 1,
      multiplierNumerator: 1,
      multiplierDenominator: 1,
    })),
  })
  return { ...operations(store, scope, userId, request, model), ...reviewOperations(store, scope) }
}

function operations(
  store: TaskStore,
  scope: import('../src/task-records.ts').TaskScope,
  userId: string,
  request: { taskKind: string; operation: string },
  model: string,
) {
  const reserve = (taskId: string, resolveModel = async () => model) =>
    store.reserveCallBudget({ taskId, scope, userId, request, resolveModel, now: new Date() })
  const compete = async (ids: string[]) => {
    let open = () => {}
    const gate = new Promise<void>((resolve) => {
      open = resolve
    })
    let ready = 0
    const resolve = async () => {
      if (++ready === ids.length) open()
      await gate
      return model
    }
    return Promise.allSettled(ids.map((id) => reserve(id, resolve)))
  }
  const settle = (taskId: string, fee: number) =>
    store.settleTaskBudget(taskId, {
      scope,
      executionId: 'exec-' + taskId,
      usageId: 'use-' + taskId,
      measured: { [FEE]: fee, [COMPUTE]: 2 },
      now: new Date(),
    })
  const release = (taskId: string) =>
    store.releaseTaskBudgetInScope(taskId, scope, 'synthetic_cancel', new Date())
  const reverse = (reservationId: string) =>
    store.reverseReservation({
      ...scope,
      reservationId,
      amount: 1,
      reason: 'synthetic',
      idempotencyKey: 'reverse-' + reservationId,
      now: new Date(),
    })
  return {
    lowerLimit: (limitAmount: number) =>
      store.setBudgetAccount({ ...scope, model, userId, unit: FEE, limitAmount, now: new Date() }),
    compete,
    reserve,
    settle,
    release,
    reverse,
    read: () =>
      store.budgetSummary({
        workspaceId: scope.workspaceId,
        ownerNamespace: scope.ownerNamespace,
        workbench: scope.workbench,
        model,
      }),
  }
}

function reviewOperations(store: TaskStore, scope: import('../src/task-records.ts').TaskScope) {
  return {
    detail: (reviewId: string) => store.getBudgetReview({ ...scope, reviewId }),
    evidence: (taskId: string, reason: string, executionId: string | null, now: Date) =>
      store.markBudgetReview(taskId, scope, reason, { executionId, usageId: null, now }),
    bindRefs: (taskId: string, executionId: string, usageId: string) =>
      store.bindReservationReferences(taskId, scope, { executionId, usageId, now: new Date() }),
    markReview: (taskId: string, executionId: string, usageId: string) =>
      store.markBudgetReview(taskId, scope, 'usage_reference_mismatch', {
        executionId,
        usageId,
        now: new Date(),
      }),
  }
}

test('同账户四单竞争两份额度，失败不留下首单位预留或流水，重放不增版本', async (t) => {
  const l = await ledger(t, 'race', 2)
  const results = await l.compete(['a', 'b', 'c', 'd'])
  const accepted = results.filter((r) => r.status === 'fulfilled')
  assert.equal(accepted.length, 2)
  for (const r of results) if (r.status === 'rejected') assert.match(String(r.reason), /预算不足/u)
  const before = await l.read()
  assert.equal(before.reservations.length, 4)
  assert.equal(before.ledgerEntries.length, 4)
  for (const a of before.accounts) assert.deepEqual([a.reservedAmount, a.settledAmount, a.version], [2, 0, 3])
  const [first, second] = accepted.map((r) => r.value[0]!.taskId)
  assert.ok(first && second)
  await Promise.all([l.reserve(first), l.reserve(second)])
  assert.deepEqual(await l.read(), before)
  await Promise.all([l.settle(first, 1), l.release(second), l.release(second), l.settle(first, 1)])
  const after = await l.read()
  for (const a of after.accounts)
    assert.deepEqual([a.reservedAmount, a.settledAmount, a.version], [0, a.unit === FEE ? 1 : 2, 5])
  assert.equal(after.ledgerEntries.length, 8)
  assert.equal(after.reservations.filter((r) => r.status === 'released').length, 2)
  assert.equal(after.reservations.filter((r) => r.status === 'settled').length, 2)
})

test('双计量第二项超额回滚，结算与取消竞争只能产生一组终态', async (t) => {
  const l = await ledger(t, 'race-terminal', 2)
  await l.reserve('terminal')
  const before = await l.read()
  assert.deepEqual(await l.settle('terminal', 3), { kind: 'review', reason: 'budget_exceeded_on_settlement' })
  assert.deepEqual(await l.read(), before)
  await Promise.all([l.settle('terminal', 2), l.release('terminal')])
  const after = await l.read()
  const settled = after.reservations[0]?.status === 'settled'
  assert.equal(after.reservations.length, 2)
  assert.ok(after.reservations.every((r) => r.status === (settled ? 'settled' : 'released')))
  assert.equal(after.ledgerEntries.length, 4)
  for (const a of after.accounts)
    assert.deepEqual([a.reservedAmount, a.settledAmount, a.version], [0, settled ? 2 : 0, 3])
})

test('冲正后恰好用尽安全整数额度，下一单明确预算不足而非数据库异常', async (t) => {
  const l = await ledger(t, 'edge', Number.MAX_SAFE_INTEGER, false)
  const [row] = await l.reserve('edge')
  assert.ok(row)
  assert.equal((await l.settle('edge', Number.MAX_SAFE_INTEGER)).kind, 'settled')
  assert.equal((await l.reverse(row.id)).kind, 'reversed')
  assert.equal((await l.reverse(row.id)).kind, 'replayed')
  await l.reserve('last')
  const before = await l.read()
  await assert.rejects(l.reserve('over'), { code: 'BUDGET_EXCEEDED' })
  assert.deepEqual(await l.read(), before)
  assert.deepEqual(await l.settle('last', 1), { kind: 'review', reason: 'account_inconsistent' })
  assert.deepEqual(await l.read(), before)
  await l.release('last')
  const after = await l.read()
  assert.equal(after.accounts[0]?.reservedAmount, 0)
  assert.equal(after.accounts[0]?.settledAmount, Number.MAX_SAFE_INTEGER)
})

test('同账户四单并行获批，交叉冲正、结算和释放保持每笔流水守恒', async (t) => {
  const l = await ledger(t, 'race-all', 8)
  const ids = ['all-a', 'all-b', 'all-c', 'all-d']
  const results = await l.compete(ids)
  for (const result of results) assert.equal(result.status, 'fulfilled')
  await l.settle('all-a', 2)
  const first = (await l.read()).reservations.find((r) => r.taskId === 'all-a' && r.unit === FEE)
  assert.ok(first)
  await Promise.all([l.reverse(first.id), l.settle('all-b', 2), l.release('all-c'), l.settle('all-d', 2)])
  const { accounts, reservations, ledgerEntries } = await l.read()
  assert.equal(accounts.length, 2)
  assert.equal(reservations.length, 8)
  assert.equal(ledgerEntries.length, 17)
  for (const a of accounts) {
    const rows = ledgerEntries.filter((row) => row.unit === a.unit)
    assert.deepEqual(
      [a.reservedAmount, a.settledAmount, a.reversedAmount, a.version],
      [0, 6, a.unit === FEE ? 1 : 0, rows.length + 1],
    )
    assert.equal(
      rows.reduce((n, row) => n + row.reservedDelta, 0),
      a.reservedAmount,
    )
    assert.equal(
      rows.reduce((n, row) => n + row.settledDelta, 0),
      a.settledAmount,
    )
    assert.equal(
      rows.reduce((n, row) => n + row.reversedDelta, 0),
      a.reversedAmount,
    )
  }
})

test('授权期间下调预算后，预留以最新额度为准，不能留下另一计量的写入', async (t) => {
  const fixture = await ledger(t, 'limit-race', 1)
  await assert.rejects(
    fixture.reserve('limit-race', async () => {
      await fixture.lowerLimit(0)
      return 'limit-race'
    }),
    { code: 'BUDGET_EXCEEDED' },
  )
  const snapshot = await fixture.read()
  assert.equal(snapshot.reservations.length, 0)
  assert.equal(snapshot.ledgerEntries.length, 0)
  assert.equal(snapshot.accounts.find((a) => a.unit === FEE)?.limitAmount, 0)
  assert.equal(snapshot.accounts.find((a) => a.unit === COMPUTE)?.version, 1)
})

test('待核登记遇到已有引用冲突仍落库并保留原预留引用', async (t) => {
  const fixture = await ledger(t, 'review-ref-conflict', 2)
  await fixture.reserve('review-ref-conflict')
  await fixture.bindRefs('review-ref-conflict', 'exec-review-original', 'use-review-original')
  await fixture.markReview('review-ref-conflict', 'exec-review-conflict', 'use-review-conflict')
  const after = await fixture.read()
  assert.equal(after.reservations.length, 2)
  assert.ok(
    after.reservations.every(
      (entry) =>
        entry.status === 'reserved' &&
        entry.executionId === 'exec-review-original' &&
        entry.usageId === 'use-review-original' &&
        entry.reviewStatus === 'review_required' &&
        entry.reviewReason === 'usage_reference_mismatch',
    ),
  )
  assert.equal(
    after.ledgerEntries.filter(
      (entry) => entry.kind === 'review' && entry.reason === 'usage_reference_mismatch',
    ).length,
    2,
  )
  assert.equal(after.accounts.find((entry) => entry.unit === FEE)?.reservedAmount, 1)
  assert.equal(after.accounts.find((entry) => entry.unit === COMPUTE)?.reservedAmount, 1)
})

test('待核对账在已结算与预留之和超过安全整数时仍准确抵扣冲正', async (t) => {
  const fixture = await ledger(t, 'review-safe-limit', Number.MAX_SAFE_INTEGER, false)
  for (let index = 0; index < 4; index++) {
    const taskId = 'edge-debit-' + index
    const [row] = await fixture.reserve(taskId)
    assert.ok(row)
    await fixture.settle(taskId, index === 3 ? Number.MAX_SAFE_INTEGER - 3 : 1)
    await fixture.reverse(row.id)
  }
  for (let index = 0; index < 4; index++) await fixture.reserve('edge-hold-' + index)
  await fixture.markReview('edge-hold-0', 'exec-limit', 'usage-limit')
  const reviewId = (await fixture.read()).reservations.find((row) => row.taskId === 'edge-hold-0')?.reviewId
  assert.ok(reviewId)
  const result = await fixture.detail(reviewId)
  assert.equal(result.accounts[0]?.availableAmount, 0)
  assert.equal(result.reconciliation.consistent, true)
})

test('BPA-06 同一毫秒补齐待核引用和更换原因推进版本，重复证据无副作用', async (t) => {
  const f = await ledger(t, 'review-evidence', 50)
  const task = 'review-evidence'
  const now = new Date()
  await f.reserve(task)
  await f.evidence(task, 'usage_reference_missing', null, now)
  const first = (await f.read()).reservations[0]!
  assert.equal(first.reviewVersion, 1)
  await f.evidence(task, 'usage_reference_missing', 'exec-1', now)
  const changed = await f.read()
  assert.ok(changed.reservations.every((row) => row.reviewVersion === 2 && row.executionId === 'exec-1'))
  await f.evidence(task, 'usage_reference_missing', 'exec-1', now)
  assert.deepEqual(await f.read(), changed)
  await f.evidence(task, 'usage_reference_mismatch', 'exec-1', now)
  assert.ok((await f.read()).reservations.every((row) => row.reviewVersion === 3))
  await f.bindRefs(task, 'exec-1', 'use-1')
  const bound = await f.read()
  assert.ok(bound.reservations.every((row) => row.reviewVersion === 4))
  await f.bindRefs(task, 'exec-1', 'use-1')
  assert.deepEqual(await f.read(), bound)
})

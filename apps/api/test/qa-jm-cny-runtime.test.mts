import assert from 'node:assert/strict'
import test from 'node:test'
import { runtime, videoTariff } from './qa-jm-cny-runtime.mts'
import { cny, modelId, profileKey, credentialAlias } from './qa-model-cost-runtime.mts'
import {
  assertJmError,
  getTask,
  applyLibrary,
  createTask,
  jmSend,
  jmTaskPath,
  taskOf,
} from './support/jm-http-flow.mts'
import { budgetOf, putTaskBudget, getBudget, seedJmPricingRules } from './support/jm-009-http-fixtures.mts'
import { generationResponseOf, NARRATION_SEGMENTS } from './support/jm-010-generation-fixtures.mts'

type Runtime = Awaited<ReturnType<typeof runtime>>
async function prepare(base: Runtime, unknown = false) {
  const { ctx, group, project } = base
  if (!base.metered) await fund(base, unknown)
  const segments = NARRATION_SEGMENTS.slice(0, 2)
  const task = taskOf(
    await createTask(ctx, group, project, {
      name: '双仓计费',
      kind: 'narration',
      script: segments.map((row) => row.text).join('\n'),
      scene: '客厅',
      speed: 4,
      budget_cny: cny('5'),
      segments,
      modelProfileKey: profileKey,
      modelParameters: { prompt: '合成口播', durationSec: 5 },
    }),
    201,
  )
  const library = await base.library()
  const applied = taskOf(await applyLibrary(ctx, group, project, task.id, { libraryId: library.id }), 200)
  const path = jmTaskPath(group, project.id) + '/' + task.id + '/generation/'

  const send = (action: string, body: unknown) => jmSend(ctx, group, 'POST', path + action, body)
  if (unknown) {
    await checkUnpriced(base, task)
  } else {
    const blocked = await send('submit', {
      expectedVersion: applied.version,
      segmentIndex: 1,
      idempotencyKey: 'jm-too-low',
    })
    assertJmError(blocked, group, 409, 'JM_TASK_BUDGET_EXCEEDED')
    const before = budgetOf(await getBudget(base, task.id))
    assert.deepEqual(before.ledger_entries, [])
    assert.deepEqual(before.requests, [])
    assert.partialDeepStrictEqual(before, {
      account: { available_amount_cny: cny('100.000000') },
      rows: [{ index: 1, estimated_amount_cny: cny('5.000125'), can_reserve: false }],
    })
  }
  const changed = base.metered
    ? applied
    : taskOf(
        await putTaskBudget(base, task.id, { expectedVersion: applied.version, budget_cny: cny('100') }),
        200,
      )
  const request = { expectedVersion: changed.version, segmentIndex: 1, idempotencyKey: 'jm-real-1' }
  return {
    replace: async () =>
      send('replace', {
        expectedVersion: taskOf(await getTask(ctx, group, project, task.id), 200).version,
        segmentIndex: 1,
        idempotencyKey: 'jm-reprice',
      }),
    submit: () => send('submit', request),
    refresh: (attemptId: string) => send('refresh', { attemptId }),
    read: async () => budgetOf(await getBudget(base, task.id)),
  }
}

const pending = {
  available_amount_cny: cny('94.999875'),
  reserved_total_cny: cny('5.000125'),
  account: { available_amount_cny: cny('94.999875') },
  actual_spent_total_cny: cny('0.000000'),
  rows: [{ index: 1, calculated_cny: cny('3.250000'), charged_cny: null }],
  requests: [
    {
      status: 'review_required',
      cost_state: 'pending',
      calculated_cny: cny('3.250000'),
      charged_cny: null,
      price_version: 'jm-v1',
    },
  ],
}

async function verifyUsage(
  base: Runtime,
  usageId: string,
  subjectId: string | null,
  providerRequestId: string,
) {
  assert.ok(subjectId)
  assert.partialDeepStrictEqual(await base.usage(usageId, 'detail'), {
    subjectId,
    state: 'unknown',
    receipts: [{ providerRequestId }],
    totals: [{ unit: 'total_tokens', measured: 50000 }],
  })
  const expected = {
    usageId,
    subjectId,
    subjectKind: 'model_invocation',
    priceVersion: 'jm-v1',
    estimatedCny: cny('5.000125'),
    calculatedCny: cny('3.250000'),
  }
  const check = async (confirmed: boolean) =>
    assert.deepEqual(await base.usage(usageId, 'cost'), {
      ...expected,
      state: confirmed ? 'confirmed' : 'pending',
      chargedCny: confirmed ? cny('3.100000') : null,
    })
  await check(false)
  return check
}

test('JM-CNY 双仓核价、待核、实扣、重放与错单拒绝', async (t) => {
  assert.ok(process.env.OPTISENSUS_RUNTIME_ROOT, '须指定已构建的本机中台工作树')
  const base = await runtime(t)
  const task = await prepare(base)
  assert.equal(base.count(), 0)
  const first = generationResponseOf(await task.submit())
  assert.equal(first.attempt?.status, 'succeeded', JSON.stringify({ code: first.attempt?.errorCode }))
  assert.equal(base.count(), 1)
  assert.deepEqual(base.orders, [
    {
      model: modelId,
      ratio: '9:16',
      resolution: '720p',
      duration: 5,
      roles: ['text', 'reference_video', 'reference_audio'],
    },
  ])
  const { attemptId, providerRequestId } = first.attempt
  assert.ok(providerRequestId)
  const budget = await task.read()
  const usageId = budget.requests[0]?.usage_id
  assert.ok(usageId)
  const checkCost = await verifyUsage(base, usageId, first.attempt.invocationId, providerRequestId)
  assert.partialDeepStrictEqual(budget, pending)
  assert.equal(generationResponseOf(await task.submit()).replayed, true)
  await reconcile(base, task, { attemptId, usageId, providerRequestId, checkCost })
  const settled = await task.read()
  assert.partialDeepStrictEqual(settled, {
    available_amount_cny: cny('96.900000'),
    account: { available_amount_cny: cny('96.900000') },
    reserved_total_cny: cny('0.000000'),
    actual_spent_total_cny: cny('3.100000'),
    requests: [
      { usage_id: usageId, status: 'settled', calculated_cny: cny('3.250000'), charged_cny: cny('3.100000') },
    ],
  })
  assert.equal(settled.requests.length, 1)
  assert.equal(settled.reconciliation.balanced, true)
  for (const kind of ['reserve', 'settle'])
    assert.equal(settled.ledger_entries.filter((entry) => entry.kind === kind).length, 1)
  t.diagnostic(
    JSON.stringify({
      reserved: budget.reserved_total,
      availableBefore: budget.account?.available_amount,
      settled: settled.actual_spent_total,
      availableAfter: settled.account?.available_amount,
      entries: settled.ledger_entries.map((row) => row.kind),
      submissions: base.count(),
    }),
  )
  await base.rotate()
  assertJmError(await task.replace(), base.group, 409, 'JM_BUDGET_REQUEST_CONFLICT')
  const after = await task.read()
  assert.deepEqual(after.requests, settled.requests)
  assert.deepEqual(after.ledger_entries, settled.ledger_entries)
  assert.deepEqual(after.account, settled.account)
  await checkCost(true)
  assert.equal(base.count(), 1)
})

async function fund(base: Runtime, unknown: boolean) {
  const { ctx, group } = base
  const url = '/v1/workbench/workspaces/' + group.workspaceId + '/workbenches/jm/usage/budgets'
  const account = await ctx.client.request(url, {
    method: 'PUT',
    cookie: group.account.cookie,
    body: {
      entitlementId: base.entitlementId,
      userId: group.account.userId,
      unit: 'provider_fee_micros',
      model: modelId,
      limitAmountCny: cny('100'),
    },
  })
  assert.equal(account.status, 200, account.text)
  if (!unknown)
    await seedJmPricingRules(base, { model: modelId, cny: true, rate720: 1000025, rate480: 500000 })
}

async function reconcile(
  base: Runtime,
  task: Awaited<ReturnType<typeof prepare>>,
  order: {
    attemptId: string
    usageId: string
    providerRequestId: string
    checkCost: Awaited<ReturnType<typeof verifyUsage>>
  },
) {
  const { attemptId, usageId, providerRequestId, checkCost } = order
  const bill = { usageId, providerRequestId, credentialAlias, billId: 'line-jm', chargedCny: cny('3.10') }
  await base.post('cost/bills', { ...bill, providerRequestId: 'another' }, 409)
  generationResponseOf(await task.refresh(attemptId))
  assert.partialDeepStrictEqual(await task.read(), pending)
  await checkCost(false)
  assert.equal(base.count(), 1)
  for (const result of await Promise.all([base.post('cost/bills', bill), base.post('cost/bills', bill)])) {
    assert.partialDeepStrictEqual(result, {
      account: { reservedCny: cny('0.000000'), chargedCny: cny('3.100000') },
      reconciliation: { usageId, state: 'confirmed', direction: 'below', differenceCny: cny('0.150000') },
    })
  }
  for (const response of await Promise.all([task.refresh(attemptId), task.refresh(attemptId)]))
    generationResponseOf(response)
  await checkCost(true)
}

test('MP-VIDEO-PRICE 首段无报价无预留，迟到实扣与退款按原单只记一次', async (t) => {
  const base = await runtime(t, true)
  const task = await prepare(base, true)
  const res = await task.submit()
  if (res.status !== 200) {
    const view = await task.read()
    t.diagnostic(
      JSON.stringify({
        status: res.status,
        count: base.count(),
        requests: view.requests.map((x) => x.status),
      }),
    )
  }
  const first = generationResponseOf(res)
  assert.equal(first.attempt?.status, 'succeeded')
  const usageId = (await task.read()).requests[0]?.usage_id
  const { providerRequestId, attemptId } = first.attempt!
  assert.ok(usageId && providerRequestId)
  assert.partialDeepStrictEqual(await task.read(), {
    requests: [
      {
        reservation_id: null,
        price_source: 'unknown',
        estimated_amount_cny: null,
        status: 'review_required',
      },
    ],
    account: { available_amount_cny: cny('100.000000') },
  })
  assert.equal(
    (await task.read()).ledger_entries.some((e) => e.kind === 'reserve'),
    false,
  )
  assert.equal(generationResponseOf(await task.submit()).replayed, true)
  const bill = { usageId, providerRequestId, credentialAlias, billId: 'late', chargedCny: cny('111') }
  await base.post('cost/bills', bill)
  for (const r of await Promise.all([task.refresh(attemptId), task.refresh(attemptId)]))
    generationResponseOf(r)
  assert.partialDeepStrictEqual(await task.read(), {
    account: { available_amount_cny: cny('-11.000000') },
    actual_spent_total_cny: cny('111.000000'),
  })
  await base.post('cost/bills', { ...bill, kind: 'refund', billId: 'r1', chargedCny: cny('20') })
  for (const r of await Promise.all([task.refresh(attemptId), task.refresh(attemptId)]))
    generationResponseOf(r)
  const final = await task.read()
  assert.partialDeepStrictEqual(final, {
    account: { available_amount_cny: cny('9.000000') },
    actual_spent_total_cny: cny('91.000000'),
  })
  assert.equal(final.ledger_entries.filter((e) => e.kind === 'settle').length, 1)
  assert.equal(final.ledger_entries.filter((e) => e.kind === 'reversal').length, 1)
  assert.equal(base.count(), 1)
})

test('MP-VIDEO-PRICE 已报价也按原单结算超额与累计退款，不重复冲正', async (t) => {
  const base = await runtime(t)
  const task = await prepare(base)
  const first = generationResponseOf(await task.submit())
  const { providerRequestId, attemptId } = first.attempt!
  const usageId = (await task.read()).requests[0]!.usage_id
  const bill = { usageId, providerRequestId, credentialAlias, billId: 'over', chargedCny: cny('110') }
  await base.post('cost/bills', bill)
  generationResponseOf(await task.refresh(attemptId))
  assert.partialDeepStrictEqual(await task.read(), {
    account: { available_amount_cny: cny('-10.000000') },
    reserved_total: 0,
    actual_spent_total: 110000000,
  })
  await base.post('cost/bills', { ...bill, billId: 'back', kind: 'refund', chargedCny: cny('30') })
  for (const r of await Promise.all([task.refresh(attemptId), task.refresh(attemptId)]))
    generationResponseOf(r)
  const final = await task.read()
  assert.partialDeepStrictEqual(final, {
    account: { available_amount_cny: cny('20.000000') },
    actual_spent_total: 80000000,
  })
  for (const kind of ['reserve', 'settle', 'reversal'])
    assert.equal(final.ledger_entries.filter((e) => e.kind === kind).length, 1)
  assert.equal(base.count(), 1)
})

async function checkUnpriced(base: Runtime, task: { id: string }) {
  const preview = budgetOf(await getBudget(base, task.id))
  assert.partialDeepStrictEqual(preview, {
    rows: [{ index: 1, price_source: 'unknown', estimated_amount_cny: null, can_reserve: true }],
  })
  assert.equal(base.count(), 0)
}

function moneyEntries({ ledger_entries }: ReturnType<typeof budgetOf>) {
  for (const e of ledger_entries) {
    assert.equal(e.reserved_delta, 0)
    if (e.kind === 'review') assert.deepEqual([e.settled_delta, e.reversed_delta], [0, 0])
  }
  return ledger_entries
    .map((e) => e.kind)
    .filter((kind) => kind !== 'review')
    .sort()
}

async function verifyRecalculation(base: Runtime, usageId: string) {
  const original = await base.usage(usageId, 'cost')
  assert.ok('priceVersion' in original && typeof original.priceVersion === 'string')
  assert.partialDeepStrictEqual(original, { state: 'pending', calculatedCny: null, chargedCny: null })
  assert.partialDeepStrictEqual(base.recalculate(usageId), { reason: 'PRICE_NOT_FOUND', source: 'unknown' })
  await base.post('cost/prices', { ...videoTariff(), priceVersion: 'late-720' })
  const tariff = { priceVersion: 'late-720', calculatedCny: cny('3.250000') }
  const matched = { usageId, units: '50000', revisions: 1, ...tariff }
  const batch = base.recalculate('--batch')
  assert.partialDeepStrictEqual(batch, { ...matched, source: 'calculated', chargedCny: null })
  assert.deepEqual(base.recalculate(usageId), batch)
  assert.partialDeepStrictEqual(await base.usage(usageId, 'cost'), {
    priceVersion: original.priceVersion,
    calculatedCny: matched.calculatedCny,
    chargedCny: null,
  })
  return matched
}

test('QA-CHANNEL 无预算账户、无报价的即梦单只派一次，补算和实扣退款同单回读', async (t) => {
  const base = await runtime(t, true, { metered: true })
  const task = await prepare(base, true)
  const first = generationResponseOf(await task.submit())
  assert.equal(first.attempt?.status, 'succeeded')
  const { providerRequestId, attemptId } = first.attempt
  const initial = await task.read()
  const usageId = initial.requests[0]?.usage_id
  assert.ok(usageId && providerRequestId)
  assert.partialDeepStrictEqual(initial, {
    meter_only: true,
    account: { available_amount_cny: cny('0.000000') },
    requests: [{ price_source: 'unknown', estimated_amount_cny: null, reservation_id: null }],
  })
  assert.ok(initial.ledger_entries.length > 0)
  assert.deepEqual(moneyEntries(initial), [])
  assert.equal(generationResponseOf(await task.submit()).replayed, true)
  const matched = await verifyRecalculation(base, usageId)
  generationResponseOf(await task.refresh(attemptId))
  assert.partialDeepStrictEqual(await task.read(), {
    requests: [{ usage_id: usageId, calculated_cny: matched.calculatedCny, charged_cny: null }],
  })
  const bill = { usageId, providerRequestId, credentialAlias, billId: 'metered', chargedCny: cny('3.10') }
  for (const line of [bill, { ...bill, kind: 'refund', billId: 'refund', chargedCny: cny('1') }]) {
    await Promise.all([base.post('cost/bills', line), base.post('cost/bills', line)])
    for (const res of await Promise.all([task.refresh(attemptId), task.refresh(attemptId)]))
      generationResponseOf(res)
  }
  const final = await task.read()
  assert.equal(final.requests.length, 1)
  assert.deepEqual(moneyEntries(final), ['reversal', 'settle'])
  assert.partialDeepStrictEqual(final, {
    actual_spent_total_cny: cny('2.100000'),
    account: { available_amount_cny: cny('-2.100000') },
  })
  assert.partialDeepStrictEqual(base.recalculate(usageId), {
    ...matched,
    source: 'actual',
    chargedCny: cny('3.100000'),
    refundedCny: cny('1.000000'),
    netCny: cny('2.100000'),
  })
  assert.equal(base.count(), 1)
})

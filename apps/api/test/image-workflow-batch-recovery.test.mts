import { SIM005_VERSION } from './support/mp-005-simulator-types.mts'
import { withWorkflowGate } from './support/image-workflow-gate.mts'
import { invocationView } from './support/mp-005-simulator-model.mts'
import assert from 'node:assert/strict'
import { startCombinedProxy } from './support/remake-http-proxy.mts'
import { test } from 'node:test'
import { persistBatch, interruptedBatch } from './support/image-workflow-recovery.mts'
import {
  activeHarness as harness,
  createRule,
  FEE,
  putBudget,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'
import {
  assertError,
  imageWorkflowsPath,
  runBody,
  runOf,
  setup,
  startRun,
  type RunView,
  type Setup,
} from './support/ic-006-image-workflow-support.mts'

useBudgetHarness()

function assertUsage(view: Awaited<ReturnType<typeof summary>>, run: RunView) {
  assert.equal(view.reservations.length, 2)
  assert.equal(new Set(view.reservations.map((r) => r.usageId)).size, 2)
  for (const item of run.items) {
    const reservation = view.reservations.find((r) => r.usageId === `usage_${item.invocation!.invocationId}`)
    assert.equal(reservation?.status, 'settled')
    assert.equal(reservation.settledAmount, 80)
  }
}

function submissions() {
  return harness.simulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/models/invocations')
    .length
}

async function budgetedBatch(profileKey = 'image-default') {
  const state = await setup(harness, { profileKey, parameters: {}, aspectRatio: '1:1' })
  const model = `vendor-${profileKey}-${state.projectId}`
  harness.simulator.publish(state.sc.group.namespace, profileKey, {
    modelId: model,
    parameters: { prompt: { type: 'string', required: true } },
  })
  await putBudget(state.sc, model, FEE, 200)
  await createRule(state.sc, 'model_invocation', 'media.generate', model, [
    { unit: FEE, estimateAmount: 100 },
  ])
  return state
}

async function action(state: Setup, run: RunView, suffix: string) {
  const base = imageWorkflowsPath(state.sc, state.projectId)
  return runOf(
    await harness.request(`${base}/runs/${run.runId}/${suffix}`, {
      method: 'POST',
      cookie: state.sc.group.account.cookie,
      body: {},
    }),
  )
}

test('IC-006 限流保留成功项，重放只补缺项并按两个用量结算', async () => {
  const state = await budgetedBatch()
  const start = () => startRun(harness, state, 'ic006-limited')
  harness.simulator.failNextSubmit(429, 'MODEL_RATE_LIMITED')
  const partial = runOf(await start(), 202)
  assert.equal(partial.items[0]!.error?.code, 'MODEL_RATE_LIMITED')
  assert.equal(partial.items[0]!.status, 'pending')
  assert.equal(partial.items[1]!.status, 'succeeded')
  const before = submissions()
  const done = runOf(await start())
  assert.equal(done.status, 'succeeded')
  assert.deepEqual(done.items[1], partial.items[1])
  assert.equal(submissions() - before, 1)
  const view = await summary(state.sc)
  assert.equal(view.totals.reservedAmount, 0)
  assert.equal(view.totals.settledAmount, 160)
  assertUsage(view, done)
  assert.deepEqual(runOf(await start()).items, done.items)
  assert.deepEqual((await summary(state.sc)).ledgerEntries, view.ledgerEntries)
  assert.equal(submissions() - before, 1)
})

test('IC-006 首项回写中断，同键重放找回原单并仅提交未发出的第二项', async () => {
  const state = await budgetedBatch()
  const before = submissions()
  const run = await interruptedBatch(state)
  assert.equal(submissions() - before, 1)
  const first = harness.simulator.operations.filter((op) => op.kind === 'submit').at(-1)!
  const conflict = await startRun(harness, state, 'ic006-stop', [
    { variables: { subject: '甲' } },
    { variables: { subject: '乙' } },
  ])
  assertError(conflict, 409, 'IMAGE_WORKFLOW_IDEMPOTENCY_CONFLICT')
  assert.equal(submissions() - before, 1)
  const response = await startRun(harness, state, 'ic006-stop')
  const done = runOf(response)
  assert.equal(done.runId, run.runId)
  assert.equal(done.status, 'succeeded')
  assert.equal(done.items[0]!.invocation?.invocationId, first.invocationId)
  assert.equal(done.items[0]!.result?.registered.length, 1)
  assert.equal(submissions() - before, 2)
  const view = await summary(state.sc)
  assert.equal(view.totals.settledAmount, 160)
  assertUsage(view, done)
})

test('IC-006 调用号回写中断后取消找回异步原单，不提交未发项', async () => {
  const state = await budgetedBatch('image-async')
  const run = await interruptedBatch(state)
  // 异步取消与平台确认未收费是两条独立回执。
  const usageId = (await summary(state.sc)).reservations[0]!.usageId
  assert.ok(usageId)
  harness.simulator.setUsageOverride(usageId, { state: 'released' })
  const before = submissions()
  const first = await action(state, run, `items/${run.items[0]!.itemId}/cancel`)
  assert.equal(first.items[0]!.invocation?.status, 'cancelled')
  const all = await action(state, run, `items/${run.items[1]!.itemId}/cancel`)
  assert.equal(all.status, 'cancelled')
  assert.equal(submissions(), before)
  const view = await summary(state.sc)
  assert.equal(view.totals.reservedAmount, 0)
  assert.equal(view.totals.settledAmount, 0)
  assert.deepEqual(
    view.reservations.map((r) => r.status),
    ['released'],
  )
})

test('IC-006 确定拒绝形成部分失败，刷新与重放均保留原结果', async () => {
  const state = await budgetedBatch()
  const start = () => startRun(harness, state, 'ic006-denied')
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  const run = runOf(await start(), 202)
  assert.equal(run.status, 'partial')
  assert.deepEqual(
    run.items.map((item) => item.status),
    ['failed', 'succeeded'],
  )
  const before = submissions()
  assert.deepEqual((await action(state, run, 'refresh')).items, run.items)
  assert.deepEqual(runOf(await start()).items, run.items)
  assert.equal(submissions(), before)
  const view = await summary(state.sc)
  assert.deepEqual(view.reservations.map((r) => r.status).sort(), ['released', 'settled'])
  assert.equal(view.totals.settledAmount, 80)
})

test('IC-006 受理后丢失回执且首次查询失败，重启查单补关联用量，不再发生成请求', async () => {
  const state = await budgetedBatch()
  const simulator = harness.simulator
  const proxy = await startCombinedProxy((path) => {
    if (path === '/v1/models/invocations/lookup') simulator.failNext(503, 'INTERNAL_ERROR')
    return simulator.url
  })
  const before = submissions()
  let run: RunView
  try {
    harness.setEnv({ TC_PLATFORM_BASE_URL: proxy.url })
    await harness.restart()
    simulator.loseNextResponseAfterCommit()
    run = runOf(await startRun(harness, state, 'ic006-lost'), 202)
    assert.deepEqual(
      run.items.map((item) => item.status),
      ['pending', 'succeeded'],
    )
    assert.equal((await summary(state.sc)).totals.reservedAmount, 100)
  } finally {
    await proxy.close()
    harness.setEnv({ TC_PLATFORM_BASE_URL: undefined })
    await harness.restart()
  }
  const done = await action(state, run, `items/${run.items[0]!.itemId}/check`)
  assert.equal(done.status, 'succeeded')
  assert.notEqual(
    done.items[0]!.result!.registered[0]!.version.sha256,
    done.items[1]!.result!.registered[0]!.version.sha256,
  )
  assert.deepEqual((await action(state, done, 'refresh')).items, done.items)
  assert.equal(submissions() - before, 2)
  const view = await summary(state.sc)
  assert.equal(view.totals.reservedAmount, 0)
  assert.equal(view.totals.settledAmount, 160)
  assertUsage(view, done)
})

test('IC-006 供应商暂不可用，其他成员不能换人补扣，查单中断不盲发', async () => {
  const state = await budgetedBatch()
  const member = await harness.addMember(state.sc)
  const key = 'ic006-provider'
  harness.simulator.failNextSubmit(502, 'MODEL_PROVIDER_UNAVAILABLE')
  const run = runOf(await startRun(harness, state, key), 202)
  assert.equal(run.items[0]!.error?.code, 'MODEL_PROVIDER_UNAVAILABLE')
  assert.equal(run.items[0]!.status, 'pending')
  const before = submissions()
  const base = imageWorkflowsPath(state.sc, state.projectId)
  const replay = await harness.request(`${base}/runs`, {
    method: 'POST',
    cookie: member.cookie,
    body: runBody(state, key),
  })
  assert.deepEqual(runOf(replay).items, run.items)
  harness.simulator.failNext(503, 'INTERNAL_ERROR')
  assertError(await startRun(harness, state, key), 503, 'PLATFORM_UNAVAILABLE')
  assert.equal(submissions(), before)
  const done = await action(state, run, 'refresh')
  assert.equal(done.status, 'succeeded')
  assert.equal(submissions() - before, 1)
  assertUsage(await summary(state.sc), done)
})

test('IC-006 整批创建后尚未提交即中断，同键重入只执行一次', async () => {
  const state = await budgetedBatch()
  const before = submissions()
  const run = await interruptedBatch(state, false)
  assert.equal(submissions(), before)
  const start = () => startRun(harness, state, 'ic006-stop')
  const done = runOf(await start())
  assert.equal(done.runId, run.runId)
  assert.equal(done.status, 'succeeded')
  assert.deepEqual(runOf(await start()).items, done.items)
  assert.equal(submissions() - before, 2)
  assertUsage(await summary(state.sc), done)
})

async function cancelResponse(state: Setup, id: string, outcome: 'succeeded' | 'failed' | 'running') {
  const invocation = harness.simulator.invocation(state.sc.group.namespace, id)!
  if (outcome === 'succeeded') {
    const completed = await harness.api(state.sc, `/invocations/${id}`)
    assert.equal(completed.status, 200, completed.text)
  } else if (outcome === 'failed') {
    assert.ok(invocation.usageId)
    harness.simulator.setUsageOverride(invocation.usageId, { state: 'released' })
    invocation.status = 'failed'
    invocation.error = { code: 'MODEL_PROVIDER_REJECTED', retryable: false }
    invocation.completedAt = new Date().toISOString()
  } else {
    invocation.cancelRequested = true
  }
  harness.simulator.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-ic006-cancel',
    invocation: invocationView(invocation),
  })
  return invocation.status
}

for (const outcome of ['succeeded', 'failed', 'running'] as const) {
  test(`IC-006 取消回执为 ${outcome} 时保留实际结果与用量`, async () => {
    const state = await budgetedBatch('image-async')
    const run = runOf(await startRun(harness, state, 'ic006-cancel-result'), 202)
    const item = run.items[0]!
    const id = item.invocation!.invocationId
    const expectedStatus = await cancelResponse(state, id, outcome)
    const before = submissions()
    const result = await action(state, run, `items/${item.itemId}/cancel`)
    const current = result.items[0]!
    assert.equal(current.status, outcome)
    assert.equal(current.invocation?.invocationId, id)
    assert.equal(current.invocation?.status, expectedStatus)
    if (outcome === 'failed') {
      assert.equal(current.error?.code, 'MODEL_PROVIDER_REJECTED')
      assert.equal(current.result, null)
    } else {
      assert.equal(current.error, null)
      if (outcome === 'running') {
        assert.equal(current.result, null)
        assert.equal((await summary(state.sc)).totals.reservedAmount, 200)
      } else assert.equal(current.result?.registered.length, 1)
    }
    const checked = await action(state, result, `items/${item.itemId}/check`)
    if (outcome === 'running') assert.equal(checked.items[0]!.result?.registered.length, 1)
    else assert.deepEqual(checked.items[0], current)
    const view = await summary(state.sc)
    assert.equal(view.totals.settledAmount, outcome === 'failed' ? 0 : 80)
    assert.equal(view.totals.reservedAmount, 100)
    assert.equal(submissions(), before)
  })
}

for (const replay of [false, true]) {
  test(`IC-006 闸门阻塞${replay ? '重放' : '首次提交'}首项，后项取消后不生成也不扣费`, async () => {
    const state = await budgetedBatch()
    if (replay) await persistBatch(state, false)
    const before = submissions()
    const response = await withWorkflowGate(
      harness,
      '/v1/models/invocations',
      () => startRun(harness, state, 'ic006-stop'),
      async () => {
        const list = await harness.request(`${imageWorkflowsPath(state.sc, state.projectId)}/runs`, {
          cookie: state.sc.group.account.cookie,
        })
        const current = (list.body as { runs: RunView[] }).runs[0]!
        const cancelled = await action(state, current, `items/${current.items[1]!.itemId}/cancel`)
        assert.equal(cancelled.items[1]!.status, 'cancelled')
      },
    )
    const done = runOf(response, replay ? 200 : 202)
    assert.equal(done.status, 'partial')
    assert.equal(submissions() - before, 1)
    const view = await summary(state.sc)
    assert.equal(view.reservations.length, 1)
    assert.equal(view.totals.settledAmount, 80)
  })
}

test('IC-006 闸门阻塞生成请求，查单和同键重放不能重复提交在途项', async () => {
  const state = await budgetedBatch()
  const run = await interruptedBatch(state, false)
  const before = submissions()
  const start = () => startRun(harness, state, 'ic006-stop')
  const done = runOf(
    await withWorkflowGate(harness, '/v1/models/invocations', start, async () => {
      await action(state, run, `items/${run.items[0]!.itemId}/check`)
      runOf(await start())
    }),
  )
  assert.equal(done.status, 'succeeded')
  assert.equal(submissions() - before, 2)
  assertUsage(await summary(state.sc), done)
})

test('IC-006 闸门暂停查单，期间取消后迟到的未找到不能触发提交', async () => {
  const state = await budgetedBatch()
  const run = await interruptedBatch(state, false)
  const before = submissions()
  const itemPath = `items/${run.items[0]!.itemId}`
  const done = await withWorkflowGate(
    harness,
    '/v1/models/invocations/lookup',
    () => action(state, run, `${itemPath}/check`),
    async () => {
      const cancelled = await action(state, run, `${itemPath}/cancel`)
      assert.equal(cancelled.items[0]!.status, 'cancelled')
    },
  )
  assert.equal(done.items[0]!.status, 'cancelled')
  assert.equal(submissions(), before)
  assert.equal((await summary(state.sc)).reservations.length, 0)
})

test('IC-006 取消前模型已完成，409 后查回成功图并归档', async () => {
  const state = await budgetedBatch()
  const run = await interruptedBatch(state)
  const before = submissions()
  const result = await action(state, run, `items/${run.items[0]!.itemId}/cancel`)
  assert.equal(result.items[0]!.status, 'succeeded')
  assert.equal(result.items[0]!.result?.registered.length, 1)
  assert.equal(submissions(), before)
  assert.equal((await summary(state.sc)).totals.settledAmount, 80)
})

test('IC-006 闸门使提交超时，原单未确认时重放和取消都不新发', async () => {
  const state = await budgetedBatch()
  const before = submissions()
  const start = () => startRun(harness, state, 'ic006-timeout')
  await withWorkflowGate(
    harness,
    '/v1/models/invocations',
    start,
    async (pending) => {
      const run = runOf(await pending, 202)
      assert.equal(run.items[0]!.error?.code, 'PLATFORM_UNAVAILABLE')
      const replay = runOf(await start())
      assert.equal(replay.items[0]!.status, 'pending')
      const base = imageWorkflowsPath(state.sc, state.projectId)
      const cancel = await harness.request(`${base}/runs/${run.runId}/items/${run.items[0]!.itemId}/cancel`, {
        method: 'POST',
        cookie: state.sc.group.account.cookie,
        body: {},
      })
      assertError(cancel, 409, 'IMAGE_WORKFLOW_ITEM_NOT_CANCELLABLE')
    },
    true,
  )
  assert.equal(submissions() - before, 1)
  const view = await summary(state.sc)
  assert.equal(view.totals.reservedAmount, 100)
  assert.equal(view.totals.settledAmount, 80)
})

test('IC-006 未确认的 503 不当作供应商明确拒绝，查不到单时保留预留', async () => {
  const state = await budgetedBatch()
  const start = () => startRun(harness, state, 'ic006-503')
  harness.simulator.failNextSubmit(503, 'MODEL_PROVIDER_UNAVAILABLE')
  const run = runOf(await start(), 202)
  assert.equal(run.items[0]!.error?.code, 'PLATFORM_UNAVAILABLE')
  const before = submissions()
  assert.deepEqual(runOf(await start()).items, run.items)
  assert.equal(submissions(), before)
  assert.equal((await summary(state.sc)).totals.reservedAmount, 100)
})

test('IC-006 撤权后队列恢复可查已受理原单，未提交项不预留也不发送', async () => {
  const state = await budgetedBatch()
  await interruptedBatch(state)
  const before = submissions()
  const first = await summary(state.sc)
  harness.simulator.setAuthorization(state.sc.group.namespace, 'image-default', 'revoked', null)
  const recovered = runOf(await startRun(harness, state, 'ic006-stop'))
  assert.equal(recovered.items[0]!.status, 'succeeded')
  assert.equal(recovered.items[1]!.error?.code, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(submissions(), before)
  assert.deepEqual((await summary(state.sc)).ledgerEntries, first.ledgerEntries)
})

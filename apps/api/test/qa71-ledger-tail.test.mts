import { videoBudget, videoPrice } from './support/ic-video-price.mts'
import { modelRequests } from './support/script-video-http-model-helpers.mts'
import { openingIdFor } from './support/permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { channel } from 'node:diagnostics_channel'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { test } from 'node:test'
import {
  ASYNC_MODEL,
  FEE,
  account,
  activeHarness as h,
  configureModelBudget,
  newModelScenario,
  submit,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'
import { projectModelsPath } from './support/mp-005-harness.mts'
import { holdReceipt } from './support/qa-icsv-receipt.mts'
import { model, seedWorkflow, workflow } from './support/qa-icsv-workflow.mts'
import {
  bodyOf,
  createScriptVideoTarget,
  scriptVideoContextOf,
  scriptVideoRequest,
  seedScriptVideoProfile,
  type ScriptDetail,
} from './support/script-video-http-flow.mts'
import { configureTestModelBudget } from './support/model-budget-test-api.mts'

useBudgetHarness()

// 只让模拟器的受理响应缺号，保留原 Content-Length 和平台查单记录。
function delayProviderId() {
  const events = channel('http.server.request.start')
  const listen = (event: unknown) => {
    const { request, response } = event as { request: IncomingMessage; response: ServerResponse }
    if (
      request.socket.localPort !== Number(new URL(h.simulator.url).port) ||
      request.method !== 'POST' ||
      request.url !== '/v1/models/invocations'
    )
      return
    events.unsubscribe(listen)
    response.end = new Proxy(response.end.bind(response), {
      apply(target, receiver, args) {
        args[0] = Buffer.from(
          String(args[0]).replace(/"providerRequestId":"provider-\d+"/u, (field) =>
            '"providerRequestId":null'.padEnd(field.length),
          ),
        )
        Reflect.apply(target, receiver, args)
        return response
      },
    })
  }
  events.subscribe(listen)
  return () => {
    events.unsubscribe(listen)
  }
}

for (const cancel of [false, true]) {
  test('MP-005 已绑用量，迟到执行号并发查单只' + (cancel ? '释放一次' : '结算一次'), async () => {
    const sc = await newModelScenario({ modelId: ASYNC_MODEL })
    await configureModelBudget(sc, ASYNC_MODEL)
    const restore = delayProviderId()
    const { invocation } = bodyOf<{ invocation: { invocationId: string; usageId: string } }>(
      await submit(sc, 'late-provider-' + cancel).finally(restore),
      202,
    )
    const before = await summary(sc)
    assert.equal(before.reservations.length, 2)
    assert.ok(before.reservations.every((r) => r.executionId === null && r.usageId === invocation.usageId))
    const path = '/invocations/' + invocation.invocationId
    if (cancel) {
      h.simulator.setUsageOverride(invocation.usageId, { state: 'released' })
      assert.equal((await h.api(sc, path + '/cancel', { method: 'POST', body: {} })).status, 202)
    }
    const read = () => h.api(sc, path)
    const [first] = await Promise.all([read(), read()])
    const result = bodyOf<{ invocation: { providerRequestId: string } }>(first, 200)
    assert.ok(result.invocation.providerRequestId)
    const after = await summary(sc)
    assert.deepEqual(
      after.ledgerEntries.map((e) => e.kind).sort(),
      cancel ? ['release', 'release', 'reserve', 'reserve'] : ['reserve', 'reserve', 'settle', 'settle'],
    )
    assert.ok(after.reservations.every((r) => r.executionId === result.invocation.providerRequestId))
  })
}

async function prepareVideoSubmission(named: boolean, label: string) {
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, label)
  const sim = h.simulator
  const modelId = named ? model : 'synthetic-video-async'
  if (named) seedWorkflow(sim, target.group.namespace)
  else
    seedScriptVideoProfile(sim, target.group.namespace, {
      profileKey: 'tail-video',
      modelId,
      purpose: 'media.generate',
    })
  await configureTestModelBudget(h.base, target.group.account, {
    entitlementId: openingIdFor(target.group.namespace),
    workspaceId: target.group.workspaceId,
    workbench: 'ic',
    model: modelId,
    operation: 'media.generate',
    ...(!named && { limitAmountCny: videoBudget.limitAmountCny }),
    terms: [...(named ? [] : videoBudget.terms), { unit: 'total_tokens', estimateAmount: 100 }],
  })
  if (!named) videoPrice(sim, 'tail-video', true)
  const before = modelRequests(sim).length
  const create = async () =>
    bodyOf<ScriptDetail>(
      await scriptVideoRequest(ctx, target, 'POST', '', {
        requestKey: 'tail-video-' + named,
        name: '合成测试',
        scriptsText: '横屏 8 秒\n旁白：早安',
        settings: {
          autoGenerate: true,
          ...(named
            ? { videoProfileKey: 'scene-flow', videoWorkflowRef: workflow }
            : { videoProfileKey: 'tail-video' }),
        },
      }),
      201,
    )
  let submitOrder = create
  if (!named) {
    const pending = await create()
    assert.equal(pending.tasks.length, 1)
    const task = pending.tasks[0]!
    assert.equal(task.status, 'pending')
    const retry = (confirmation?: string) =>
      scriptVideoRequest(ctx, target, 'POST', '/' + pending.copy.copyId + '/tasks/retry', {
        taskId: task.taskId,
        version: task.version,
        videoAction: confirmation ? 'confirm' : 'quote',
        confirmation,
      })
    const { quote } = bodyOf<{ quote: { confirmation: string; estimate: number } }>(await retry(), 200)
    assert.equal(quote.estimate, 100)
    assert.match(quote.confirmation, /^[a-f0-9]{64}$/u)
    assert.equal(modelRequests(sim).length, before)
    assert.deepEqual((await summary(target)).ledgerEntries, [])
    submitOrder = async () => bodyOf<ScriptDetail>(await retry(quote.confirmation), 200)
  }
  return { target, modelId, before, submitOrder }
}

async function prepareVideoOrder(named: boolean, outcome: 'cancelled' | 'failed' | 'unknown') {
  const { target, modelId, before, submitOrder } = await prepareVideoSubmission(
    named,
    'tail-' + named + outcome,
  )
  const sim = h.simulator
  const hold = holdReceipt(sim.url)
  const submitted = submitOrder()
  try {
    await Promise.race([hold.ready, submitted.then(() => assert.fail('模型受理前订单已返回'))])
    const calls = modelRequests(sim).slice(before)
    assert.equal(calls.length, 1)
    if (!named)
      assert.partialDeepStrictEqual(calls[0]!.body, {
        expectedModel: { modelId, configVersion: 1 },
        expectedPriceVersion: 'known-1',
      })
    const id = sim.operations.at(-1)!.invocationId
    const original = sim.invocation(target.group.namespace, id)!
    if (outcome === 'cancelled') {
      sim.setUsageOverride(original.usageId, { state: 'released' })
      assert.equal(
        (await h.api(target, '/invocations/' + id + '/cancel', { method: 'POST', body: {} })).status,
        202,
      )
    } else {
      original.status = outcome
      original.error = { code: 'MODEL_PROVIDER_UNAVAILABLE', retryable: false }
      original.completedAt = new Date().toISOString()
      if (outcome === 'failed')
        original.usage = { inputTokens: 3, outputTokens: 4, totalTokens: 7, providerFeeMicros: 1 }
    }
  } finally {
    hold.close()
    await submitted
  }
  return { target, detail: await submitted }
}

for (const [named, outcome] of [
  [false, 'cancelled'],
  [true, 'cancelled'],
  [false, 'failed'],
  [true, 'unknown'],
] as const) {
  test('SH-004 ' + (named ? '具名工作流' : '普通视频') + '按项目核对异步用量 ' + outcome, async () => {
    const { target, detail } = await prepareVideoOrder(named, outcome)
    const task = detail.tasks[0]!
    const bill = await summary(target)
    const kinds = bill.ledgerEntries
      .filter((e) => e.unit === 'total_tokens')
      .map((e) => e.kind)
      .sort()
    if (!named) {
      assert.deepEqual(
        bill.ledgerEntries
          .filter((e) => e.unit === FEE)
          .map((e) => e.kind)
          .sort(),
        ['reserve', 'review', 'settle'],
      )
      assert.equal(account(bill, FEE).settledAmount, 100)
      assert.equal(bill.totals.reservedAmount, 0)
    }
    assert.equal(bill.ledgerEntries.length, named ? 2 : 5)
    if (outcome === 'cancelled') {
      assert.equal(task.status, 'cancelled')
      assert.deepEqual(kinds, ['release', 'reserve'])
    } else if (outcome === 'failed') {
      assert.equal(task.status, 'failed')
      assert.deepEqual(kinds, ['reserve', 'settle'])
      assert.equal(account(bill, 'total_tokens').settledAmount, 7)
    } else {
      assert.equal(task.errorCode, 'SCRIPT_VIDEO_RECEIPT_UNKNOWN')
      assert.deepEqual(kinds, ['reserve', 'review'])
      assert.equal(bill.totals.reservedAmount, 100)
    }
  })
}

test('分镜丢回执后按工作台原键恢复，未知用量只查一次且不释放', async () => {
  const ctx = scriptVideoContextOf(h)
  const target = await createScriptVideoTarget(ctx, 'tail-board')
  const sim = h.simulator
  const modelId = 'synthetic-tail-board'
  seedScriptVideoProfile(sim, target.group.namespace, {
    profileKey: 'tail-board',
    modelId,
    purpose: 'script.storyboard',
  })
  await configureTestModelBudget(h.base, target.group.account, {
    entitlementId: openingIdFor(target.group.namespace),
    workspaceId: target.group.workspaceId,
    workbench: 'ic',
    model: modelId,
    operation: 'script.storyboard',
    terms: [{ unit: 'total_tokens', estimateAmount: 100 }],
  })
  sim.loseNextResponseAfterCommit()
  sim.setNextUsageOverride({ state: 'unknown' })
  const created = bodyOf<ScriptDetail>(
    await scriptVideoRequest(ctx, target, 'POST', '', {
      requestKey: 'tail-board',
      name: '合成分镜',
      scriptsText: '横屏 8 秒\n旁白：早安',
      settings: { aiStoryboard: true, storyboardProfileKey: 'tail-board' },
    }),
    201,
  )
  assert.equal(created.tasks[0]?.status, 'succeeded')
  const bill = await summary(target)
  const usage = bill.reservations[0]?.usageId
  assert.ok(usage)
  assert.equal(sim.requests.filter((r) => r.path === '/v1/usage/' + usage + '/detail').length, 1)
  const loss = bill.ledgerEntries.filter((e) => e.reason?.startsWith('call_outcome_unknown:'))
  assert.equal(loss.length, 1)
  const usageEntries = bill.ledgerEntries.filter((e) => !loss.includes(e))
  assert.deepEqual(usageEntries.map((e) => e.kind).sort(), ['reserve', 'review'])
  assert.ok(usageEntries.some((e) => e.reason === 'platform_usage_unknown'))
  assert.equal(bill.reservations[0]?.status, 'reserved')
})

test('原项目、命名空间、发起人和已绑定号码均须匹配，异号查单不认领', async () => {
  const sc = await newModelScenario({ modelId: ASYNC_MODEL })
  await configureModelBudget(sc, ASYNC_MODEL)
  const { invocation } = bodyOf<{
    invocation: { invocationId: string; usageId: string; providerRequestId: string }
  }>(await submit(sc, 'tail-bound'), 202)
  const id = invocation.invocationId
  const path = '/invocations/' + id
  const member = await h.addMember(sc)
  const project = await h.createProject(sc)
  const foreign = await h.newScenario()
  const before = await summary(sc)
  assert.equal((await h.api(foreign, path)).status, 404)
  assert.equal((await h.api(sc, path, { cookie: member.cookie })).status, 200)
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
  const sim = h.simulator
  const original = sim.invocation(sc.group.namespace, id)!
  original.status = 'failed'
  original.output = null
  original.error = { code: 'MODEL_PROVIDER_UNAVAILABLE', retryable: false }
  const collect = projectModelsPath(sc, project.id, '/generate/' + id + '?kind=video&count=1')
  assert.equal((await h.request(collect, { cookie: sc.group.account.cookie })).status, 200)
  assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
  for (const key of ['usageId', 'providerRequestId'] as const) {
    original[key] = 'usage_wrong'
    assert.equal((await h.api(sc, path)).status, 200)
    original[key] = invocation[key]
    assert.deepEqual((await summary(sc)).reservations, before.reservations)
    assert.deepEqual((await summary(sc)).ledgerEntries, before.ledgerEntries)
  }
  assert.equal((await h.api(sc, path)).status, 200)
  assert.equal((await summary(sc)).ledgerEntries.filter((e) => e.kind === 'settle').length, 2)
})

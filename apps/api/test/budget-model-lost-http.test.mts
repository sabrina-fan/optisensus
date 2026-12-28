import { openingIdFor } from './support/permissions-http-flow.mts'
import { createServer, request } from 'node:http'
import { EventEmitter, once } from 'node:events'
import { parseModelSse } from './support/mp-005-l-fixtures.mts'
import type * as BudgetOps from '../src/task-budget-call-ops.ts'
import type * as Reconcile from '../src/budgeted-call-reconcile.ts'
import { connectGeneratedClient } from '@optisensus/database'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { submitBody } from './support/mp-005-test-support.mts'
import {
  ASYNC_MODEL,
  budgetApi,
  COMPUTE,
  FEE,
  SYNC_MODEL,
  activeHarness as harness,
  configureModelBudget,
  newModelScenario,
  submit,
  summary,
  useBudgetHarness,
} from './support/budgeted-call-http-fixtures.mts'

useBudgetHarness()

test('受理后丢号，重启换模后仅按原键恢复，并发只结算一次', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const key = 'lost-before-receipt'
  await holdReceipt(() => submit(sc, key))
  const before = await summary(sc)
  assert.equal(before.totals.reservedAmount, 150)
  assert.ok(before.reservations.every((r) => !r.usageId && !r.executionId))
  assert.ok(before.ledgerEntries.every((e) => e.kind === 'reserve'))
  harness.simulator.publish(sc.group.namespace, 'budget-chat', { modelId: ASYNC_MODEL })
  const start = harness.simulator.requests.length
  const changed = await harness.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody(key, { profileKey: 'budget-chat', parameters: { prompt: '合成提示词 ' } }),
  })
  assert.equal(changed.status, 409)
  const [first, second] = await Promise.all([submit(sc, key), submit(sc, key)])
  assert.equal(first.status, 200, first.text)
  assert.equal(second.status, 200, second.text)
  assert.deepEqual(first.body, second.body)
  assert.match(first.text, /vendor-sync-budget-v1/u)
  const after = await summary(sc)
  assert.equal(after.totals.settledAmount, 17)
  assert.equal(after.totals.reservedAmount, 0)
  assert.equal(after.ledgerEntries.filter((e) => e.kind === 'settle').length, 2)
  assert.ok(harness.simulator.requests.slice(start).every((r) => r.method === 'GET'))
})

test('历史预留没有摘要和单号，档案失效和恢复后都只登记待核对', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const key = 'legacy-no-proof'
  const { workspaceId, workbench, namespace: ownerNamespace, account } = sc.group
  const scope = { workspaceId, workbench, ownerNamespace, projectId: '' }
  const request = { taskKind: 'model_invocation', operation: 'text.generate' }
  const userId = account.userId
  const { callTaskIdOf } = (await import(
    new URL('../dist/budgeted-call-reconcile.js', import.meta.url).href
  )) as typeof Reconcile
  const taskId = callTaskIdOf({ scope, userId, ...request, idempotencyKey: key })
  const database = await connectGeneratedClient(
    'business',
    harness.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!,
  )
  try {
    const { taskCallBudgetMethods } = (await import(
      new URL('../dist/task-budget-call-ops.js', import.meta.url).href
    )) as typeof BudgetOps
    await taskCallBudgetMethods(database).reserveCallBudget({
      scope,
      userId,
      taskId,
      request,
      resolveModel: async () => SYNC_MODEL,
      now: new Date(),
    })
  } finally {
    await database.$disconnect()
  }
  const start = harness.simulator.requests.length
  for (const state of ['revoked', 'active'] as const) {
    harness.simulator.setAuthorization(sc.group.namespace, 'budget-chat', state, null)
    const response = await submit(sc, key)
    assert.equal(response.status, 409, response.text)
  }
  const after = await summary(sc)
  assert.equal(after.totals.reservedAmount, 150)
  assert.equal(
    after.ledgerEntries.filter((e) => e.kind === 'review' && e.reason === 'model_request_unverified').length,
    2,
  )
  assert.ok(
    harness.simulator.requests.slice(start).every((r) => r.method === 'GET' && !r.path.includes('/lookup')),
  )
})

// 拦住模拟中台的首个提交回执，等测试决定转发还是在回执送达前停止 API。
async function holdReceipt(send: () => ReturnType<typeof submit>, onRejected?: () => Promise<void>) {
  const gate = new EventEmitter()
  const received = once(gate, 'received')
  const resume = once(gate, 'resume')
  let held = false
  let status: number | undefined
  const proxy = createServer((req, res) => {
    const upstream = request(
      harness.simulator.url + req.url,
      { method: req.method, headers: req.headers },
      (reply) => {
        const forward = () => {
          res.writeHead(reply.statusCode!, reply.headers)
          reply.pipe(res)
        }
        if (req.method !== 'POST' || held) return forward()
        held = true
        status = reply.statusCode
        gate.emit('received')
        if (onRejected) void resume.then(forward)
        else reply.resume()
      },
    )
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  try {
    const address = proxy.address()
    assert.ok(address && typeof address === 'object')
    harness.setEnv({
      TC_PLATFORM_BASE_URL: 'http://127.0.0.1:' + address.port,
      TC_PLATFORM_REQUEST_TIMEOUT_MS: '15000',
    })
    await harness.restart()
    const pending = send().catch(() => null)
    try {
      await Promise.race([received, pending.then((r) => assert.fail(r?.text))])
      if (onRejected) {
        assert.equal(status, 403)
        await onRejected()
      } else {
        assert.ok(status === 200 || status === 202)
      }
    } finally {
      gate.emit('resume')
      if (onRejected) assert.equal((await pending)?.status, 403)
      harness.setEnv({ TC_PLATFORM_BASE_URL: harness.simulator.url })
      await harness.restart()
      await pending
    }
  } finally {
    proxy.closeAllConnections()
    proxy.close()
  }
}

test('流式受理后进程退出，授权过期只读返回原终态', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const send = () =>
    harness.api(sc, '/invocations/stream', {
      method: 'POST',
      headers: { Accept: 'text/event-stream' },
      body: submitBody('stream-lost-key', {
        profileKey: 'budget-chat',
        input: { stream: true, messages: [{ role: 'user', content: '合成输入' }] },
      }),
    })
  await holdReceipt(send)
  const before = await summary(sc)
  assert.equal(before.totals.reservedAmount, 150)
  assert.ok(before.ledgerEntries.every((e) => e.kind === 'reserve'))
  harness.simulator.setAuthorization(sc.group.namespace, 'budget-chat', 'active', '2020-01-01T00:00:00.000Z')
  const start = harness.simulator.requests.length
  const replay = await send()
  assert.equal(replay.status, 200, replay.text)
  const events = parseModelSse(replay.text)
  assert.deepEqual(
    events.map((e) => e.event),
    ['completed'],
  )
  assert.equal(events[0]?.data.replayed, true)
  assert.ok(harness.simulator.requests.slice(start).every((r) => r.method === 'GET'))
  const after = await summary(sc)
  assert.equal(after.totals.reservedAmount, 0)
  assert.equal(after.totals.settledAmount, 26)
})

test('同空间另一个有预算的成员不能借原键取号或重复消费', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const member = await harness.addMember(sc)
  for (const unit of [COMPUTE, FEE]) {
    const response = await budgetApi(sc, '/budgets', {
      method: 'PUT',
      body: {
        entitlementId: openingIdFor(sc.group.namespace),
        userId: member.userId,
        model: SYNC_MODEL,
        unit,
        limitAmount: 1000,
      },
    })
    assert.equal(response.status, 200, response.text)
  }
  const key = 'lost-other-member'
  harness.simulator.loseNextResponseAfterCommit()
  assert.ok((await submit(sc, key)).status >= 500)
  const start = harness.simulator.requests.length
  const replay = await harness.api(sc, '/invocations', {
    method: 'POST',
    cookie: member.cookie,
    body: submitBody(key, { profileKey: 'budget-chat' }),
  })
  assert.equal(replay.status, 409, replay.text)
  assert.ok(
    harness.simulator.requests.slice(start).every((r) => r.method === 'GET' && !r.path.includes('/lookup')),
  )
  const after = await summary(sc)
  assert.equal(after.reservations.length, 2)
  assert.equal(after.totals.settledAmount, 0)
})

test('首发明确被拒，同键换参在本地拦截，不能留下在途尝试阻止退款', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const key = 'changed-while-inflight'
  harness.simulator.failNextSubmit(403, 'MODEL_ACCESS_DENIED')
  await holdReceipt(
    () => submit(sc, key),
    async () => {
      const start = harness.simulator.requests.length
      const changed = await harness.api(sc, '/invocations', {
        method: 'POST',
        body: submitBody(key, { profileKey: 'budget-chat', parameters: { prompt: '换参' } }),
      })
      assert.equal(changed.status, 409)
      assert.ok(harness.simulator.requests.slice(start).every((r) => r.method === 'GET'))
    },
  )
  assert.equal((await summary(sc)).totals.reservedAmount, 0)
})

test('同模型丢回执已有待核对，重启后按原键只查不发', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const key = 'unavailable-recover'
  harness.simulator.loseNextResponseAfterCommit()
  assert.ok((await submit(sc, key)).status >= 500)
  await harness.restart()
  const start = harness.simulator.requests.length
  const result = await submit(sc, key)
  assert.equal(result.status, 200, result.text)
  const requests = harness.simulator.requests.slice(start)
  assert.ok(requests.every((r) => r.method === 'GET'))
  assert.ok(requests.some((r) => r.path.endsWith('/lookup')))
  assert.equal((await summary(sc)).totals.settledAmount, 17)
})

test('下架后原键查无记录保留预留，原单可见后只读补结算', async () => {
  const sc = await newModelScenario({ modelId: SYNC_MODEL })
  await configureModelBudget(sc, SYNC_MODEL)
  const key = 'removed-before-recovery'
  await holdReceipt(() => submit(sc, key))
  const start = harness.simulator.requests.length
  harness.simulator.failNext(404, 'MODEL_PROFILE_NOT_FOUND')
  harness.simulator.failNext(404, 'MODEL_INVOCATION_NOT_FOUND')
  const missing = await submit(sc, key)
  assert.equal(missing.status, 404, missing.text)
  assert.match(missing.text, /MODEL_INVOCATION_NOT_FOUND/u)
  assert.equal((await summary(sc)).totals.reservedAmount, 150)
  harness.simulator.failNext(404, 'MODEL_PROFILE_NOT_FOUND')
  const found = await submit(sc, key)
  assert.equal(found.status, 200, found.text)
  assert.equal((await summary(sc)).totals.settledAmount, 17)
  assert.ok(harness.simulator.requests.slice(start).every((r) => r.method === 'GET'))
})

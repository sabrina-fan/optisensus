import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { waitTask } from './support/worker-task-helpers.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness({ extraEnv: { TC_PLATFORM_REQUEST_TIMEOUT_MS: '1000' } })
})

after(async () => {
  await h?.close()
})

async function assertCancelLimit(sc: TaskScenario, taskId: string) {
  const blocked = await waitTask(h, sc, taskId, (task) => task.cancelState === 'blocked', '取消补偿封顶')
  const cancel = blocked.outbox.find((entry) => entry.operation === 'cancel')
  assert.equal(cancel?.status, 'blocked')
  assert.equal(cancel?.attempts, 2)
}

for (const fault of [403, 503, 'malformed'] as const) {
  test(`持续取消异常 ${fault} 到达上限后继续同步权威终态`, async () => {
    const sc = await h.scenario('cy')
    const created = taskOf(await h.createTask(sc, jpegBody(`cancel-failure-${fault}`)), 201)
    const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    assert.ok(accepted.executionId)
    h.simulator.faults.cancelAlways = fault
    try {
      const initial = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
      assert.equal(initial.cancelState, fault === 503 ? 'requested' : 'blocked')
      await h.startWorker()
      const blocked = await waitTask(h, sc, created.id, (t) => t.cancelState === 'blocked', '取消停止重试')
      const cancel = blocked.outbox.find((entry) => entry.operation === 'cancel')
      const limit = fault === 503 ? 2 : 1
      assert.equal(cancel?.attempts, limit)
      assert.equal(cancel?.status, 'blocked')
      h.simulator.progress(accepted.executionId, 40)
      await waitTask(h, sc, created.id, (t) => t.progress === 40, '阻塞后仍同步进度')
      h.simulator.complete(accepted.executionId)
      const done = await waitTask(h, sc, created.id, (t) => t.status === 'succeeded', '阻塞后仍同步终态')
      assert.equal(done.cancelState, 'superseded')
      const calls = h.simulator.requests.filter((r) => r.path.endsWith(`/${accepted.executionId}/cancel`))
      assert.equal(calls.length, limit)
    } finally {
      await h.stopWorker()
      delete h.simulator.faults.cancelAlways
    }
  })
}

test('取消补偿耗尽后，新的明确取消请求重新开始一轮而不是自动复活重试', async () => {
  const sc = await h.scenario('cy')
  const created = taskOf(await h.createTask(sc, jpegBody('cancel-manual-reopen')), 201)
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.ok(accepted.executionId)
  h.simulator.faults.cancelAlways = 503
  try {
    const first = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
    assert.equal(first.cancelState, 'requested')
    const exhausted = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
    assert.equal(exhausted.cancelState, 'blocked')
    const blocked = exhausted.outbox.find((entry) => entry.operation === 'cancel')
    assert.equal(blocked?.status, 'blocked')
    assert.equal(blocked?.attempts, 2)

    delete h.simulator.faults.cancelAlways
    const reopened = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
    assert.equal(reopened.status, 'cancelled')
    assert.equal(reopened.cancelState, 'completed')
    const done = reopened.outbox.find((entry) => entry.operation === 'cancel')
    assert.equal(done?.status, 'done')
    assert.equal(done?.attempts, 1)
    const calls = h.simulator.requests.filter((r) => r.path.endsWith(`/${accepted.executionId}/cancel`))
    assert.equal(calls.length, 3)
  } finally {
    delete h.simulator.faults.cancelAlways
  }
})

test('首次取消后并发对账只占用有限补偿次数，不会向中台重复发送取消', async () => {
  const sc = await h.scenario('cy')
  const created = taskOf(await h.createTask(sc, jpegBody('cancel-concurrent-retry')), 201)
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.ok(accepted.executionId)
  h.simulator.faults.cancelAlways = 503
  for (let index = 0; index < 9; index += 1) h.simulator.delayNextCancel(150)
  try {
    const first = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
    assert.equal(first.cancelState, 'requested')
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => h.postAction(sc, created.id, 'reconcile')),
    )
    for (const response of responses) assert.equal(response.status, 200)
    const calls = h.simulator.requests.filter((r) => r.path.endsWith(`/${accepted.executionId}/cancel`))
    assert.equal(calls.length, 2)
    await assertCancelLimit(sc, created.id)
  } finally {
    delete h.simulator.faults.cancelAlways
    h.simulator.faults.cancelDelays.length = 0
  }
})

test('取消请求在途时并发明确取消与对账不得重开补偿轮次', async () => {
  const sc = await h.scenario('cy')
  const created = taskOf(await h.createTask(sc, jpegBody('cancel-inflight-single-flight')), 201)
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.ok(accepted.executionId)
  h.simulator.faults.cancelAlways = 503
  for (let index = 0; index < 16; index += 1) h.simulator.delayNextCancel(300)
  try {
    const inFlight = h.postAction(sc, created.id, 'cancel')
    const first = await waitTask(
      h,
      sc,
      created.id,
      (task) => task.outbox.find((entry) => entry.operation === 'cancel')?.attempts === 1,
      '首次取消请求进入在途状态',
    )
    assert.equal(first.cancelState, 'requested')

    const concurrentCancels = await Promise.all(
      Array.from({ length: 12 }, () => h.postAction(sc, created.id, 'cancel')),
    )
    assert.ok(concurrentCancels.every((response) => response.status === 200))
    const afterCancels = taskOf(await inFlight, 200)
    assert.equal(afterCancels.cancelState, 'requested')
    const calls = () =>
      h.simulator.requests.filter((request) => request.path.endsWith(`/${accepted.executionId}/cancel`))
    assert.equal(calls().length, 1, '在途取消只允许占用一次补偿次数')

    const reconciles = await Promise.all(
      Array.from({ length: 8 }, () => h.postAction(sc, created.id, 'reconcile')),
    )
    assert.ok(reconciles.every((response) => response.status === 200))
    assert.equal(calls().length, 2, '后续对账最多补齐剩余一次补偿')
    await assertCancelLimit(sc, created.id)
  } finally {
    delete h.simulator.faults.cancelAlways
    h.simulator.faults.cancelDelays.length = 0
  }
})

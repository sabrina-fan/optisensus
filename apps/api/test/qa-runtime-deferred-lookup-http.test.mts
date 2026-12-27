import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { usageClient, type UsageClient } from './support/usage-http-harness.mts'
import {
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { waitFor } from './support/worker-process.mts'
import { beginHeldSubmit, lookupKey, sleep } from './support/worker-task-helpers.mts'

let h: TaskHarness
let u: UsageClient
let sc: TaskScenario

before(async () => {
  h = await startTaskHarness({ extraEnv: { TC_PLATFORM_REQUEST_TIMEOUT_MS: '1000' } })
  u = usageClient(h)
  sc = await h.scenario('cy')
  await u.configure(sc, {
    model: 'r5-deferred-204-model',
    taskKind: 'clip_frame',
    limits: { fee: 10_000, duration: 10_000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
})

after(async () => {
  await h?.close()
})

function lookupCount(): number {
  return h.simulator.requests.filter((request) => request.path.endsWith('/executions/lookup')).length
}

async function assertBackedOffPending(taskId: string, lookupsBefore: number): Promise<void> {
  const worker = await h.startWorker()
  try {
    await sleep(6_000)
    const pending = taskOf(await h.getTask(sc, taskId), 200)
    assert.equal(pending.status, 'dispatching')
    assert.equal(pending.cancelRequested, true)
    assert.equal(pending.cancelState, 'requested')
    assert.equal(pending.executionId, null)
    assert.equal(pending.attempts, 1)
    assert.ok(lookupCount() - lookupsBefore <= 5, '持续204后应按非零退避查单')
    const events = await h.events(sc, taskId)
    const deferred = events.filter((event) => event.type === 'task.lookup_deferred')
    assert.equal(deferred.length, 1, '原因和状态未变化时不得重复写延迟事件')
    assert.equal(deferred[0]?.payload.cause, 'cancel_requested')
    assert.ok(!events.some((event) => event.type === 'task.cancelled'))
    assert.ok(!events.some((event) => event.type === 'task.budget_released'))
    const pendingUsage = await u.summary(sc, `?taskId=${taskId}`)
    assert.ok(pendingUsage.reservations.length > 0)
    assert.ok(pendingUsage.reservations.every((entry) => entry.status === 'reserved'))
    assert.equal(pendingUsage.ledgerEntries.filter((entry) => entry.kind === 'release').length, 0)
  } finally {
    await h.stopWorker(worker)
  }
}

async function assertLateExecutionCancelled(taskId: string, intentKey: string): Promise<void> {
  const persisted = await waitFor(() => lookupKey(h, sc, intentKey), {
    label: '迟到提交被中台受理',
  })
  assert.equal(h.simulator.submissionsFor(intentKey).length, 1)
  const cancelled = taskOf(await h.postAction(sc, taskId, 'reconcile'), 200)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.executionId, persisted.executionId)
  assert.equal(cancelled.cancelState, 'completed')
  assert.equal(h.simulator.submissionsFor(intentKey).length, 1)
  assert.equal(
    h.simulator.requests.filter((request) => request.path.endsWith(`/${persisted.executionId}/cancel`))
      .length,
    1,
  )
  const finalUsage = await u.summary(sc, `?taskId=${taskId}`)
  assert.ok(finalUsage.reservations.every((entry) => entry.status === 'released'))
  assert.equal(finalUsage.ledgerEntries.filter((entry) => entry.kind === 'release').length, 2)
}

test('取消后的持续权威204按独立退避查单并合并事件，迟到原单仍可取消且预算不提前释放', async () => {
  const intentKey = 'r5-deferred-204-backoff'
  const body = jpegBody(intentKey, {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const created = taskOf(await h.createTask(sc, body), 201)
  const held = await beginHeldSubmit(h, sc, created.id)
  try {
    const lost = taskOf(await held.request, 200)
    assert.equal(lost.status, 'dispatching')
    assert.equal(lost.error?.code, 'SUBMIT_TIMEOUT')
    const requested = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
    assert.equal(requested.status, 'dispatching')
    assert.equal(requested.cancelRequested, true)
    assert.equal(requested.cancelState, 'requested')
    assert.equal(requested.executionId, null)
    const lookupsBefore = lookupCount()
    await assertBackedOffPending(created.id, lookupsBefore)
    held.release()
    await assertLateExecutionCancelled(created.id, intentKey)
  } finally {
    held.release()
  }
})

test('相同延迟原因合并重复204事件，人工查单仍可核对且取消原因变化保留新事件', async () => {
  const intentKey = 'r5-deferred-204-cause-change'
  const body = jpegBody(intentKey, {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const created = taskOf(await h.createTask(sc, body), 201)
  h.simulator.dropNextBeforePersist()
  const lost = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(lost.status, 'dispatching')

  const first = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(first.status, 'dispatching')
  assert.equal(first.error?.code, 'SUBMIT_UNAVAILABLE')
  const repeated = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(repeated.status, 'dispatching')
  assert.equal(repeated.executionId, null)
  const firstEvents = await h.events(sc, created.id)
  assert.equal(firstEvents.filter((event) => event.type === 'task.lookup_deferred').length, 1)

  const requested = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
  assert.equal(requested.status, 'dispatching')
  assert.equal(requested.cancelRequested, true)
  assert.equal(requested.executionId, null)
  const events = await h.events(sc, created.id)
  const deferred = events.filter((event) => event.type === 'task.lookup_deferred')
  assert.deepEqual(
    deferred.map((event) => event.payload.cause),
    ['retry_not_allowed', 'cancel_requested'],
  )
  assert.ok(!events.some((event) => event.type === 'task.cancelled'))
  assert.ok(!events.some((event) => event.type === 'task.budget_released'))
  assert.equal(h.simulator.submissionsFor(intentKey).length, 1)
})

test('在途提交尚未失败时，并发查单的204不得消耗 UNAVAILABLE 重试或重复核销', async () => {
  const intentKey = 'r6-inflight-unavailable'
  const body = jpegBody(intentKey, {
    retryPolicy: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0, retryOn: ['UNAVAILABLE'] },
  })
  const { id } = taskOf(await h.createTask(sc, body), 201)
  const held = await beginHeldSubmit(h, sc, id)
  const reconcile = async () => taskOf(await h.postAction(sc, id, 'reconcile'), 200)
  const during = await reconcile().finally(held.release)
  const accepted = taskOf(await held.request, 200)
  assert.equal(h.simulator.submissionsFor(intentKey).length, 1)
  assert.equal(during.attempts, 1)
  assert.equal(during.status, 'dispatching')
  assert.ok(accepted.executionId)
  assert.equal(accepted.executionId, lookupKey(h, sc, intentKey)?.executionId)
  h.simulator.complete(accepted.executionId)
  assert.equal((await reconcile()).status, 'succeeded')
  await reconcile()
  const usage = await u.summary(sc, `?taskId=${id}`)
  assert.equal(usage.ledgerEntries.filter((entry) => entry.kind === 'reserve').length, 2)
  assert.equal(usage.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  assert.equal(usage.ledgerEntries.filter((entry) => entry.kind === 'release').length, 0)
})

test('授权失效后 Worker 继续查找已受理的原单，禁止新派发', async () => {
  const key = 'r7-expired-worker-lookup'
  const { id } = taskOf(await h.createTask(sc, jpegBody(key)), 201)
  h.simulator.dropNextReceiptAfterPersist()
  const lost = taskOf(await h.postAction(sc, id, 'reconcile'), 200)
  assert.equal(lost.executionId, null)
  const original = lookupKey(h, sc, key)
  assert.ok(original)
  const response = await h.postAction(sc, id, 'authorization', {
    authorizationExpiresAt: new Date(Date.now() - 1000).toISOString(),
  })
  assert.equal(response.status, 200, response.text)
  assert.equal(taskOf(await h.getTask(sc, id), 200).status, 'authorization_blocked')
  const worker = await h.startWorker()
  try {
    await waitFor(async () => taskOf(await h.getTask(sc, id), 200).executionId === original.executionId, {
      label: '授权过期时按键找回原单',
      timeoutMs: 8_000,
    })
    assert.equal(h.simulator.submissionsFor(key).length, 1)
    assert.ok((await h.events(sc, id)).some((event) => event.type === 'task.lookup_found'))
  } finally {
    await h.stopWorker(worker)
  }
})

test('已受理但回执丢失时，过期后续签仍先查原单且不突破提交上限', async () => {
  const intentKey = 'r7-lost-then-reauthorize'
  const body = jpegBody(intentKey, {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const { id } = taskOf(await h.createTask(sc, body), 201)
  h.simulator.dropNextReceiptAfterPersist()
  const reconcile = async () => taskOf(await h.postAction(sc, id, 'reconcile'), 200)
  const lost = await reconcile()
  assert.equal(lost.executionId, null)
  const original = lookupKey(h, sc, intentKey)
  assert.ok(original)
  for (const offset of [-1000, 600_000]) {
    const response = await h.postAction(sc, id, 'authorization', {
      authorizationExpiresAt: new Date(Date.now() + offset).toISOString(),
    })
    assert.equal(response.status, 200, response.text)
  }
  const recovered = await reconcile()
  assert.equal(h.simulator.submissionsFor(intentKey).length, 1)
  assert.equal(recovered.executionId, original.executionId)
  assert.equal(recovered.attempts, 1)
  assert.ok((await h.events(sc, id)).some((event) => event.type === 'task.lookup_found'))
})

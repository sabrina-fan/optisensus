import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  futureIso,
  jpegBody,
  pngBoxBody,
  pngSourceBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
} from './support/tasks-http-harness.mts'
import { eventTypes, sleep, submissionsFor, taskState, waitTask } from './support/worker-task-helpers.mts'
import { runLostReceiptFlow } from './support/worker-tasks-flow.mts'
import { setTaskCancelRequested } from '../../../infrastructure/database/support/worker-probe.mts'
import { assertRenewalGrants, overlappingRenewal, failedRenewal } from './support/worker-authorization.mts'
import { waitFor } from './support/worker-process.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

test('创建任务后不调用人工对账或浏览器轮询，独立 Worker 自动提交并推进到终态', async () => {
  const sc = await h.scenario('ic')
  const body = jpegBody('worker-auto-terminal-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  assert.equal(created.status, 'ready')
  assert.equal(created.attempts, 0)
  assert.equal(submissionsFor(h, body), 0)
  const worker = await h.startWorker()
  try {
    const accepted = await waitTask(
      h,
      sc,
      created.id,
      (task) => task.status === 'accepted',
      '任务被 Worker 提交',
    )
    assert.ok(accepted.executionId)
    assert.equal(accepted.attempts, 1)
    assert.equal(accepted.outbox.find((entry) => entry.operation === 'submit')?.status, 'done')
    assert.equal(submissionsFor(h, body), 1)
    assert.equal(h.simulator.executions.size, 1)
    assert.equal(h.simulator.executionOf(accepted.executionId)?.status, 'queued')
    h.simulator.progress(accepted.executionId, 40)
    const running = await waitTask(h, sc, created.id, (task) => task.progress === 40, '任务进度更新')
    assert.ok(running.status === 'accepted' || running.status === 'running')
    h.simulator.complete(accepted.executionId)
    const done = await waitTask(h, sc, created.id, (task) => task.status === 'succeeded', '任务终态')
    assert.equal(done.progress, 100)
    assert.equal(done.executionStatus, 'succeeded')
    assert.ok(done.output)
    assert.equal(done.outbox.find((entry) => entry.operation === 'submit')?.status, 'done')
    const types = eventTypes(await h.events(sc, created.id))
    assert.equal(types.filter((type) => type === 'task.submitted').length, 1)
    assert.equal(types.filter((type) => type === 'task.terminal').length, 1)
    assert.equal(submissionsFor(h, body), 1)
    assert.equal(h.simulator.executions.size, 1)
  } finally {
    await h.stopWorker(worker)
  }
})

test('禁用重试后 Worker 仍查原单，204不提前失败，已受理只找回一次', async () => {
  const sc = await h.scenario('ic')
  const retryPolicy = { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] }
  const absent = jpegBody('worker-no-retry-absent', { taskKind: 'node_frame', retryPolicy })
  const found = jpegBody('worker-no-retry-found', { taskKind: 'node_frame', retryPolicy })
  const first = taskOf(await h.createTask(sc, absent), 201)
  const second = taskOf(await h.createTask(sc, found), 201)
  h.simulator.dropNextBeforePersist()
  const lost = taskOf(await h.postAction(sc, first.id, 'reconcile'), 200)
  assert.equal(lost.outbox[0]?.status, 'blocked')
  h.simulator.dropNextReceiptAfterPersist()
  taskOf(await h.postAction(sc, second.id, 'reconcile'), 200)
  const worker = await h.startWorker()
  try {
    await waitFor(
      async () =>
        (await h.events(sc, first.id)).some((event) => event.type === 'task.lookup_deferred')
          ? true
          : undefined,
      { label: '204保留待核对' },
    )
    const pending = taskOf(await h.getTask(sc, first.id), 200)
    assert.equal(pending.status, 'dispatching')
    assert.equal(pending.error?.code, 'SUBMIT_UNAVAILABLE')
    const recovered = await waitTask(h, sc, second.id, (task) => task.status === 'accepted', '找回原单')
    assert.equal(pending.attempts, 1)
    assert.equal(recovered.attempts, 1)
    assert.equal(submissionsFor(h, absent), 1)
    assert.equal(submissionsFor(h, found), 1)
    h.simulator.cancel(recovered.executionId!)
    await waitTask(h, sc, second.id, (task) => task.status === 'cancelled', '原单取消')
  } finally {
    await h.stopWorker(worker)
  }
})

test('审批等待阶段 Worker 不自动提交，批准后自动推进，拒绝终态不提交', async () => {
  const sc = await h.scenario('ic')
  const waitingBody = jpegBody('worker-approval-wait-1', {
    taskKind: 'node_frame',
    requiresApproval: true,
  })
  const rejectBody = jpegBody('worker-approval-reject-1', {
    taskKind: 'node_frame',
    requiresApproval: true,
  })
  const waitingTask = taskOf(await h.createTask(sc, waitingBody), 201)
  const rejectTask = taskOf(await h.createTask(sc, rejectBody), 201)
  assert.equal(waitingTask.status, 'awaiting_approval')
  const worker = await h.startWorker()
  try {
    await sleep(400)
    assert.equal((await taskState(h, sc, waitingTask.id)).status, 'awaiting_approval')
    assert.equal(submissionsFor(h, waitingBody), 0)
    const rejected = taskOf(await h.postAction(sc, rejectTask.id, 'approve', { decision: 'reject' }), 200)
    assert.equal(rejected.status, 'failed')
    await sleep(400)
    assert.equal(submissionsFor(h, rejectBody), 0)
    const approved = taskOf(await h.postAction(sc, waitingTask.id, 'approve', { decision: 'approve' }), 200)
    assert.equal(approved.status, 'ready')
    const accepted = await waitTask(
      h,
      sc,
      waitingTask.id,
      (task) => task.status === 'accepted',
      '批准后自动提交',
    )
    assert.equal(accepted.attempts, 1)
    assert.equal(submissionsFor(h, waitingBody), 1)
    h.simulator.complete(accepted.executionId!)
    const done = await waitTask(
      h,
      sc,
      waitingTask.id,
      (task) => task.status === 'succeeded',
      '批准任务自动终态',
    )
    assert.equal(done.progress, 100)
    assert.equal(done.approvalStatus, 'approved')
  } finally {
    await h.stopWorker(worker)
  }
})

test('授权过期 Worker 标记阻塞不提交，更新授权后自动提交并续签', async () => {
  const sc = await h.scenario('ic')
  const expiredBody = pngBoxBody('worker-auth-expired-1', {
    source: {
      ...jpegBody('tmp').source,
      authorizationExpiresAt: new Date(Date.now() - 1000).toISOString(),
    },
  })
  const created = taskOf(await h.createTask(sc, expiredBody), 201)
  assert.equal(created.status, 'ready')
  const worker = await h.startWorker()
  try {
    const blocked = await waitTask(
      h,
      sc,
      created.id,
      (task) => task.status === 'authorization_blocked',
      '授权过期阻塞',
    )
    assert.equal(blocked.error?.code, 'AUTHORIZATION_EXPIRED')
    assert.equal(blocked.outbox.find((entry) => entry.operation === 'submit')?.status, 'blocked')
    assert.equal(submissionsFor(h, expiredBody), 0)
    const refreshed = taskOf(
      await h.postAction(sc, created.id, 'authorization', { authorizationExpiresAt: futureIso() }),
      200,
    )
    assert.equal(refreshed.status, 'ready')
    const accepted = await waitTask(
      h,
      sc,
      created.id,
      (task) => task.status === 'accepted',
      '恢复授权后自动提交',
    )
    assert.equal(submissionsFor(h, expiredBody), 1)
    assert.ok(accepted.executionId)
    const newExpiry = futureIso(600_000)
    const renewed = taskOf(
      await h.postAction(sc, created.id, 'authorization', { authorizationExpiresAt: newExpiry }),
      200,
    )
    assert.equal(renewed.source.authorizationExpiresAt, newExpiry)
    const renewEvents = await h.events(sc, created.id)
    assert.ok(renewEvents.some((event) => event.type === 'task.authorization_renewed'))
    const execution = h.simulator.executionOf(accepted.executionId)
    assert.ok(execution)
    assert.ok(Date.parse(execution.authorizationExpiresAt) > Date.now())
    assert.ok(Date.parse(execution.authorizationExpiresAt) <= Date.parse(newExpiry))
    assertRenewalGrants(h.simulator.requests, execution, renewEvents)
    assert.equal(submissionsFor(h, expiredBody), 1)
    h.simulator.complete(accepted.executionId)
    await waitTask(h, sc, created.id, (task) => task.status === 'succeeded', '续签任务终态')
  } finally {
    await h.stopWorker(worker)
  }
})

test('Worker 在后台完成取消，取消与完成竞态以成功为准且迟到终态不覆盖', async () => {
  const sc = await h.scenario('cy')
  const body = jpegBody('worker-cancel-1')
  const created = taskOf(await h.createTask(sc, body), 201)
  const worker = await h.startWorker()
  try {
    const accepted = await waitTask(h, sc, created.id, (task) => task.status === 'accepted', '任务受理')
    h.simulator.progress(accepted.executionId!, 30)
    await waitTask(h, sc, created.id, (task) => task.progress === 30, '任务进度更新')
    await setTaskCancelRequested(h.adminUrl, created.id)
    const cancelled = await waitTask(
      h,
      sc,
      created.id,
      (task) => task.status === 'cancelled',
      'Worker 完成取消',
    )
    assert.equal(cancelled.cancelState, 'completed')
    assert.equal(cancelled.executionStatus, 'cancelled')
    assert.equal(h.simulator.executionOf(accepted.executionId!)?.status, 'cancelled')
    const cancelEvents = await h.events(sc, created.id)
    assert.ok(cancelEvents.some((event) => event.type === 'task.cancel_accepted'))
    assert.ok(cancelEvents.some((event) => event.type === 'task.terminal'))
    h.simulator.complete(accepted.executionId!)
    await sleep(300)
    const late = await taskState(h, sc, created.id)
    assert.equal(late.status, 'cancelled')
    assert.equal(late.output, null)
    const raceBody = pngSourceBody('worker-cancel-race-1')
    const raceTask = taskOf(await h.createTask(sc, raceBody), 201)
    const raceAccepted = await waitTask(
      h,
      sc,
      raceTask.id,
      (task) => task.status === 'accepted',
      '竞态任务受理',
    )
    h.simulator.complete(raceAccepted.executionId!)
    await setTaskCancelRequested(h.adminUrl, raceTask.id)
    const superseded = await waitTask(
      h,
      sc,
      raceTask.id,
      (task) => task.status === 'succeeded',
      '竞态以成功为准',
    )
    assert.equal(superseded.cancelState, 'superseded')
    assert.ok(superseded.output)
    const raceEvents = await h.events(sc, raceTask.id)
    assert.ok(raceEvents.some((event) => event.type === 'task.cancel_superseded'))
  } finally {
    await h.stopWorker(worker)
  }
})

test('限流重试由 Worker 自动调度，耗尽后不无限重试且人工对账仍可恢复', async () => {
  const sc = await h.scenario('cy')
  const retryBody = jpegBody('worker-rate-retry-1', {
    retryPolicy: { maxAttempts: 2, baseDelayMs: 600, maxDelayMs: 600, retryOn: ['RATE_LIMITED'] },
  })
  const retryTask = taskOf(await h.createTask(sc, retryBody), 201)
  h.simulator.rateLimitNextSubmits(1)
  const worker = await h.startWorker()
  try {
    const limited = await waitTask(h, sc, retryTask.id, (task) => task.status === 'rate_limited', '限流退避')
    assert.equal(limited.attempts, 1)
    assert.equal(submissionsFor(h, retryBody), 1)
    const accepted = await waitTask(
      h,
      sc,
      retryTask.id,
      (task) => task.status === 'accepted',
      'Worker 自动重试提交',
    )
    assert.equal(accepted.attempts, 2)
    assert.equal(submissionsFor(h, retryBody), 2)
    const events = await h.events(sc, retryTask.id)
    assert.ok(events.some((event) => event.type === 'task.retry_scheduled'))
    assert.equal(events.filter((event) => event.type === 'task.dispatch_started').length, 2)
    const exhaustedBody = pngSourceBody('worker-rate-exhausted-1', {
      retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
    })
    const exhaustedTask = taskOf(await h.createTask(sc, exhaustedBody), 201)
    h.simulator.rateLimitNextSubmits(1)
    const exhausted = await waitTask(
      h,
      sc,
      exhaustedTask.id,
      (task) => task.status === 'rate_limited',
      '限流耗尽',
    )
    await sleep(300)
    const still = await taskState(h, sc, exhaustedTask.id)
    assert.equal(still.status, 'rate_limited')
    assert.equal(still.attempts, 1)
    assert.equal(still.outbox.find((entry) => entry.operation === 'submit')?.status, 'blocked')
    assert.equal(submissionsFor(h, exhaustedBody), 1)
    assert.ok((await h.events(sc, exhaustedTask.id)).some((event) => event.type === 'task.retry_exhausted'))
    assert.equal(exhausted.status, 'rate_limited')
    const recovered = taskOf(await h.postAction(sc, exhaustedTask.id, 'reconcile'), 200)
    assert.equal(recovered.status, 'accepted')
    assert.equal(submissionsFor(h, exhaustedBody), 2)
  } finally {
    await h.stopWorker(worker)
  }
})

test('丢回执后 Worker 自动查单接管，丢请求时权威未受理才同键补交', async () => {
  await runLostReceiptFlow(h)
})

test('业务 API 与 Worker 重启后自动继续未完成任务且不重复提交', async () => {
  const sc = await h.scenario('jm')
  const body = jpegBody('worker-restart-1', { taskKind: 'node_frame' })
  const created = taskOf(await h.createTask(sc, body), 201)
  let worker = await h.startWorker()
  let current: typeof worker | undefined = worker
  try {
    const accepted = await waitTask(h, sc, created.id, (task) => task.status === 'accepted', '首次受理')
    const executionId = accepted.executionId!
    await h.stopWorker(worker)
    worker = undefined as unknown as typeof worker
    await h.restart()
    h.simulator.progress(executionId, 55)
    current = await h.startWorker()
    await waitTask(h, sc, created.id, (task) => task.progress === 55, '重启后进度继续')
    h.simulator.complete(executionId)
    const done = await waitTask(h, sc, created.id, (task) => task.status === 'succeeded', '重启后终态')
    assert.equal(done.progress, 100)
    assert.equal(done.executionId, executionId)
    assert.equal(submissionsFor(h, body), 1)
    const events = await h.events(sc, created.id)
    assert.equal(events.filter((event) => event.type === 'task.submitted').length, 1)
    assert.equal(events.filter((event) => event.type === 'task.terminal').length, 1)
  } finally {
    if (current !== undefined) await h.stopWorker(current)
  }
})

test('续签回执晚于下一次续签，不可覆盖新授权', () => overlappingRenewal(h, 'newer'))
test('续签回执晚于进度更新，应保留新进度并确认有效期', () => overlappingRenewal(h, 'progress'))
test('续签回执晚于终态，不可再记续签成功', () => overlappingRenewal(h, 'terminal'))
test('中台已结束导致续签被拒时保留失败事件，不返回假成功', () => failedRenewal(h))

test('续签回执晚于取消申请，不可覆盖或记成功', () => overlappingRenewal(h, 'cancel'))

test('Worker 查单退避期间不为旧提交出箱反复抢租约，到期仍可调度查单', async () => {
  const { TaskWorkerService } = (await import(
    new URL('../dist/task-worker.service.js', import.meta.url).href
  )) as {
    TaskWorkerService: new (
      db: object,
      runtimes: object,
      config: object,
    ) => {
      tick(stop: () => boolean): Promise<void>
    }
  }
  const later = futureIso(60_000)
  const past = new Date(0).toISOString()
  const rows = [
    ['pending', 'pending', later, 'cancel_requested'],
    ['sending', 'sending', later, 'authorization_invalid'],
    ['done', 'done', later, 'retry_not_allowed'],
    ['blocked', 'blocked', later, 'retry_not_allowed'],
    ['cancel-due', 'pending', past, 'cancel_requested'],
    ['expired-due', 'blocked', past, 'authorization_invalid'],
    ['expired-wait', 'pending', later, 'authorization_invalid'],
    ['unscheduled', 'sending', undefined, 'retry_not_allowed'],
    ['no-time-blocked', 'blocked', undefined, 'retry_not_allowed'],
    ['bad-time', 'pending', 'invalid', 'retry_not_allowed'],
  ].map(([id, status, nextLookupAt, cause]) => ({
    task: {
      id,
      status: id?.startsWith('expired-') ? 'authorization_blocked' : 'dispatching',
      submissionUnknown: true,
      cancelRequested: cause === 'cancel_requested',
      authorizationState: cause === 'authorization_invalid' ? 'expired' : 'active',
      errorJson: { retryable: false, nextLookupAt, deferredLookup: { cause, attempts: 1 } },
    },
    outbox: [{ operation: 'submit', status, nextAttemptAt: new Date(0) }],
  }))
  const claims: string[] = []
  const store = {
    async listWorkerCandidates() {
      return rows.map(({ task }) => task)
    },
    async listOutbox(id: string) {
      return rows.find(({ task }) => task.id === id)!.outbox
    },
    async claimTaskLease(id: string) {
      claims.push(id)
      return null
    },
  }
  const worker = new TaskWorkerService(
    { store: async () => store },
    {},
    { taskConcurrency: 1, leaseMs: 5000 },
  )
  await worker.tick(() => false)
  await worker.tick(() => false)
  const due = ['cancel-due', 'expired-due', 'unscheduled', 'bad-time']
  assert.deepEqual(claims, [...due, ...due])
})

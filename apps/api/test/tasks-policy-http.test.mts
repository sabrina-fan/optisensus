import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { waitFor } from './support/worker-process.mts'
import { beginHeldSubmit, lookupKey, waitTask } from './support/worker-task-helpers.mts'
import {
  futureIso,
  jpegBody,
  pngBoxBody,
  pngSourceBody,
  startTaskHarness,
  taskOf,
  type TaskEvent,
  type TaskHarness,
} from './support/tasks-http-harness.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness({ extraEnv: { TC_PLATFORM_REQUEST_TIMEOUT_MS: '1000' } })
})

after(async () => {
  await h?.close()
})

function timeoutExpectation(maxAttempts: number, allowed: boolean) {
  if (allowed) {
    return {
      attempts: 2,
      status: 'accepted',
      submissions: 2,
      outboxStatus: 'pending',
      event: 'task.lookup_not_accepted',
    } as const
  }
  if (maxAttempts > 1) {
    return {
      attempts: 1,
      status: 'awaiting_verification',
      submissions: 1,
      outboxStatus: 'blocked',
      event: 'task.lookup_deferred',
    } as const
  }
  return {
    attempts: 1,
    status: 'dispatching',
    submissions: 1,
    outboxStatus: 'blocked',
    event: 'task.lookup_deferred',
  } as const
}

function hasTimeoutRecoveryEvent(events: readonly TaskEvent[], expected: string): boolean {
  if (expected === 'task.lookup_not_accepted') {
    return events.some(
      (event) => event.type === 'task.lookup_not_accepted' && event.payload.autoResubmit === true,
    )
  }
  return events.some(
    (event) => event.type === 'task.lookup_deferred' && event.payload.submissionUnknown === true,
  )
}

for (const [maxAttempts, retryOn, allowed] of [
  [1, ['TIMEOUT'], false],
  [2, [], false],
  [2, ['UNAVAILABLE'], false],
  [2, ['TIMEOUT'], true],
] as const) {
  test(`提交超时后权威204不越过重试策略，次数 ${maxAttempts}，允许 ${retryOn.join(',')}`, async () => {
    const expected = timeoutExpectation(maxAttempts, allowed)
    const sc = await h.scenario('cy')
    const body = jpegBody(`timeout-${maxAttempts}-${retryOn.join('') || 'none'}`, {
      retryPolicy: { maxAttempts, baseDelayMs: 0, maxDelayMs: 0, retryOn },
    })
    const created = taskOf(await h.createTask(sc, body), 201)
    h.simulator.faults.submitDrop.push('timeout-before-persist')
    const lost = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    assert.equal(lost.error?.code, 'SUBMIT_TIMEOUT')
    assert.equal(lost.error?.retryable, allowed)
    assert.equal(lost.outbox[0]?.status, expected.outboxStatus)
    if (maxAttempts > 1) {
      h.simulator.failNextLookup('503')
      const review = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
      assert.equal(review.status, 'awaiting_verification')
    }
    const recovered = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    assert.equal(recovered.attempts, expected.attempts)
    assert.equal(recovered.status, expected.status)
    assert.notEqual(recovered.status, 'failed')
    assert.notEqual(recovered.status, 'cancelled')
    assert.equal(h.simulator.submissionsFor(body.intentKey).length, expected.submissions)
    const events = await h.events(sc, created.id)
    assert.ok(hasTimeoutRecoveryEvent(events, expected.event))
    assert.ok(!events.some((event) => event.type === 'task.failed'))
    assert.ok(!events.some((event) => event.type === 'task.budget_released'))
  })
}

test('提交断连后权威204保留待核对，不提前失败', async () => {
  const sc = await h.scenario('cy')
  const body = jpegBody('unavailable-before-persist', {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const created = taskOf(await h.createTask(sc, body), 201)
  h.simulator.dropNextBeforePersist()
  const lost = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(lost.status, 'dispatching')
  assert.equal(lost.error?.code, 'SUBMIT_UNAVAILABLE')

  const checked = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(checked.status, 'dispatching')
  assert.equal(checked.executionId, null)
  assert.equal(checked.error?.code, 'SUBMIT_UNAVAILABLE')
  assert.equal(lookupKey(h, sc, body.intentKey), undefined)
  assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
})

test('提交仍在途中时，另一实例的权威204不得提前把任务判失败', async () => {
  const sc = await h.scenario('cy')
  const body = jpegBody('submit-held-before-persist', {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const created = taskOf(await h.createTask(sc, body), 201)
  const { request, release } = await beginHeldSubmit(h, sc, created.id)
  const second = await h.postAction(sc, created.id, 'reconcile').finally(release)
  assert.equal(second.status, 200, second.text)
  taskOf(await request, 200)
  const accepted = await waitTask(h, sc, created.id, (task) => task.status === 'accepted', '原提交回执恢复')
  assert.ok(accepted.executionId)
  assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
})

test('提交超时9秒后权威204仍保留待核，重启后找回迟到执行', async () => {
  const sc = await h.scenario('cy')
  const body = jpegBody('submit-late-accept-after-timeout', {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const created = taskOf(await h.createTask(sc, body), 201)
  const { request, release } = await beginHeldSubmit(h, sc, created.id)
  try {
    const lost = taskOf(await request, 200)
    assert.equal(lost.status, 'dispatching')
    assert.equal(lost.error?.code, 'SUBMIT_TIMEOUT')
    assert.equal(lost.outbox[0]?.status, 'blocked')

    const checked = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    assert.equal(checked.status, 'dispatching')
    assert.equal(checked.executionId, null)
    assert.equal(checked.error?.code, 'SUBMIT_TIMEOUT')
    assert.equal(lookupKey(h, sc, body.intentKey), undefined)

    await new Promise((resolve) => setTimeout(resolve, 9_200))
    const lateCheck = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    assert.equal(lateCheck.status, 'dispatching')
    assert.equal(lateCheck.executionId, null)
    assert.equal(lateCheck.error?.code, 'SUBMIT_TIMEOUT')

    await h.restart()
    release()
    const persisted = await waitFor(() => lookupKey(h, sc, body.intentKey), {
      label: '迟到提交被中台受理',
    })

    const recovered = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    assert.equal(recovered.status, 'accepted')
    assert.equal(recovered.executionId, persisted.executionId)
    assert.equal(recovered.attempts, 1)
    assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
  } finally {
    release()
  }
})

test('提交超时后权威204不得取消待核任务，找回原单后补发取消', async () => {
  const sc = await h.scenario('cy')
  const body = jpegBody('submit-late-accept-after-cancel', {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const created = taskOf(await h.createTask(sc, body), 201)
  const { request, release } = await beginHeldSubmit(h, sc, created.id)
  try {
    const lost = taskOf(await request, 200)
    assert.equal(lost.status, 'dispatching')

    const requested = taskOf(await h.postAction(sc, created.id, 'cancel'), 200)
    assert.equal(requested.status, 'dispatching')
    assert.equal(requested.executionId, null)
    assert.equal(requested.cancelRequested, true)
    assert.equal(requested.cancelState, 'requested')
    assert.equal(lookupKey(h, sc, body.intentKey), undefined)
    const pendingEvents = await h.events(sc, created.id)
    assert.ok(!pendingEvents.some((event) => event.type === 'task.cancelled'))
    assert.ok(!pendingEvents.some((event) => event.type === 'task.budget_released'))

    release()
    const persisted = await waitFor(() => lookupKey(h, sc, body.intentKey), {
      label: '取消待核期间中台迟到受理',
    })

    const cancelled = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
    assert.equal(cancelled.executionId, persisted.executionId)
    assert.equal(cancelled.status, 'cancelled')
    assert.equal(cancelled.cancelState, 'completed')
    assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
    assert.equal(
      h.simulator.requests.filter((request) => request.path.endsWith(`/${persisted.executionId}/cancel`))
        .length,
      1,
    )
  } finally {
    release()
  }
})

test('审批：必审任务不派发，批准后派发，拒绝终态不可再批，取消待审任务', async () => {
  const ic = await h.scenario('ic')
  const approvalBody = jpegBody('approval-ic-1', { taskKind: 'node_frame', requiresApproval: true })
  const approvalTask = taskOf(await h.createTask(ic, approvalBody), 201)
  assert.equal(approvalTask.status, 'awaiting_approval')
  assert.equal(approvalTask.approvalStatus, 'pending')
  assert.equal(taskOf(await h.postAction(ic, approvalTask.id, 'reconcile'), 200).status, 'awaiting_approval')
  assert.equal(h.simulator.submissionsFor(approvalBody.intentKey).length, 0)
  const approved = taskOf(await h.postAction(ic, approvalTask.id, 'approve', { decision: 'approve' }), 200)
  assert.equal(approved.status, 'ready')
  assert.equal(approved.approvalStatus, 'approved')
  const approvedRun = taskOf(await h.postAction(ic, approvalTask.id, 'reconcile'), 200)
  assert.equal(approvedRun.status, 'accepted')
  assert.equal(h.simulator.submissionsFor(approvalBody.intentKey).length, 1)

  const rejectedBody = jpegBody('reject-ic-1', { taskKind: 'node_frame', requiresApproval: true })
  const rejectedTask = taskOf(await h.createTask(ic, rejectedBody), 201)
  const rejected = taskOf(await h.postAction(ic, rejectedTask.id, 'approve', { decision: 'reject' }), 200)
  assert.equal(rejected.status, 'failed')
  assert.equal(rejected.approvalStatus, 'rejected')
  assert.equal(rejected.error?.code, 'APPROVAL_REJECTED')
  assert.ok(rejected.terminalAt)
  assert.equal(taskOf(await h.postAction(ic, rejectedTask.id, 'reconcile'), 200).status, 'failed')
  assert.equal(h.simulator.submissionsFor(rejectedBody.intentKey).length, 0)
  const lateApprove = await h.postAction(ic, rejectedTask.id, 'approve', { decision: 'approve' })
  assert.equal(lateApprove.status, 409)
  assert.equal((lateApprove.body as { code: string }).code, 'APPROVAL_NOT_PENDING')

  const cancelApprovalBody = jpegBody('cancel-approval-ic-1', {
    taskKind: 'node_frame',
    requiresApproval: true,
  })
  const cancelApprovalTask = taskOf(await h.createTask(ic, cancelApprovalBody), 201)
  const cancelledApproval = taskOf(await h.postAction(ic, cancelApprovalTask.id, 'cancel'), 200)
  assert.equal(cancelledApproval.status, 'cancelled')
  assert.equal(cancelledApproval.cancelState, 'completed')
  assert.equal(h.simulator.submissionsFor(cancelApprovalBody.intentKey).length, 0)
})

test('授权过期不得派发，更新授权恢复派发，执行中续签同步有效期', async () => {
  const ic = await h.scenario('ic')
  const expiredBody = pngBoxBody('auth-expired-ic-1', {
    source: {
      ...jpegBody('tmp').source,
      authorizationExpiresAt: new Date(Date.now() - 1000).toISOString(),
    },
  })
  const expiredTask = taskOf(await h.createTask(ic, expiredBody), 201)
  const blocked = taskOf(await h.postAction(ic, expiredTask.id, 'reconcile'), 200)
  assert.equal(blocked.status, 'authorization_blocked')
  assert.equal(blocked.error?.code, 'AUTHORIZATION_EXPIRED')
  assert.equal(h.simulator.submissionsFor(expiredBody.intentKey).length, 0)
  const refreshed = taskOf(
    await h.postAction(ic, expiredTask.id, 'authorization', {
      authorizationExpiresAt: futureIso(),
    }),
    200,
  )
  assert.equal(refreshed.status, 'ready')
  assert.equal(refreshed.source.authorizationState, 'active')
  const resumed = taskOf(await h.postAction(ic, expiredTask.id, 'reconcile'), 200)
  assert.equal(resumed.status, 'accepted')
  assert.equal(h.simulator.submissionsFor(expiredBody.intentKey).length, 1)
  const newExpiry = futureIso(600_000)
  const renewed = taskOf(
    await h.postAction(ic, expiredTask.id, 'authorization', {
      authorizationExpiresAt: newExpiry,
    }),
    200,
  )
  assert.equal(renewed.source.authorizationExpiresAt, newExpiry)
  const renewEvents = await h.events(ic, expiredTask.id)
  assert.ok(renewEvents.some((event) => event.type === 'task.authorization_renewed'))
  const renewedExecution = h.simulator.executionOf(resumed.executionId!)
  assert.ok(renewedExecution)
  assert.ok(Date.parse(renewedExecution.authorizationExpiresAt) > Date.now())
  assert.ok(Date.parse(renewedExecution.authorizationExpiresAt) <= Date.parse(newExpiry))
})

test('模拟限流拒绝按策略重试，耗尽后阻塞并可恢复执行', async () => {
  const cy = await h.scenario('cy')
  const retryBody = jpegBody('rate-retry-cy-1', {
    retryPolicy: { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0, retryOn: ['RATE_LIMITED'] },
  })
  const retryTask = taskOf(await h.createTask(cy, retryBody), 201)
  h.simulator.rateLimitNextSubmits(1)
  const limited = taskOf(await h.postAction(cy, retryTask.id, 'reconcile'), 200)
  assert.equal(limited.status, 'rate_limited')
  assert.equal(limited.error?.code, 'RATE_LIMITED')
  assert.equal(limited.outbox[0]!.status, 'pending')
  assert.ok(limited.outbox[0]!.nextAttemptAt)
  assert.equal(h.simulator.submissionsFor(retryBody.intentKey).length, 1)
  const retryEvents = await h.events(cy, retryTask.id)
  assert.ok(
    retryEvents.some(
      (event) => event.type === 'task.retry_scheduled' && event.payload.code === 'RATE_LIMITED',
    ),
  )
  const retried = taskOf(await h.postAction(cy, retryTask.id, 'reconcile'), 200)
  assert.equal(retried.status, 'accepted')
  assert.equal(h.simulator.submissionsFor(retryBody.intentKey).length, 2)

  const jm = await h.scenario('jm')
  const exhaustedBody = pngSourceBody('rate-exhausted-jm-1', {
    retryPolicy: { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0, retryOn: [] },
  })
  const exhaustedTask = taskOf(await h.createTask(jm, exhaustedBody), 201)
  h.simulator.rateLimitNextSubmits(1)
  const exhausted = taskOf(await h.postAction(jm, exhaustedTask.id, 'reconcile'), 200)
  assert.equal(exhausted.status, 'rate_limited')
  assert.equal(exhausted.outbox[0]!.status, 'blocked')
  const exhaustedEvents = await h.events(jm, exhaustedTask.id)
  assert.ok(exhaustedEvents.some((event) => event.type === 'task.retry_exhausted'))
  const manualRecovered = taskOf(await h.postAction(jm, exhaustedTask.id, 'reconcile'), 200)
  assert.equal(manualRecovered.status, 'accepted')
})

test('取消已受理任务保留权威终态，取消与完成竞态以成功为准', async () => {
  const cy = await h.scenario('cy')
  const cancelBody = jpegBody('cancel-running-cy-1')
  const cancelTask = taskOf(await h.createTask(cy, cancelBody), 201)
  const cancelAccepted = taskOf(await h.postAction(cy, cancelTask.id, 'reconcile'), 200)
  assert.equal(cancelAccepted.status, 'accepted')
  h.simulator.progress(cancelAccepted.executionId!, 30)
  const progressed = taskOf(await h.postAction(cy, cancelTask.id, 'reconcile'), 200)
  assert.equal(progressed.progress, 30)
  const cancelled = taskOf(await h.postAction(cy, cancelTask.id, 'cancel'), 200)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.cancelRequested, true)
  assert.equal(cancelled.cancelState, 'completed')
  assert.equal(cancelled.executionStatus, 'cancelled')
  assert.ok(cancelled.terminalAt)
  assert.equal(cancelled.outbox.find((entry) => entry.operation === 'cancel')?.status, 'done')
  const unchanged = taskOf(await h.postAction(cy, cancelTask.id, 'reconcile'), 200)
  assert.equal(unchanged.status, 'cancelled')
  assert.equal(unchanged.progress, 30)

  const jm = await h.scenario('jm')
  const raceBody = pngSourceBody('cancel-race-jm-1')
  const raceTask = taskOf(await h.createTask(jm, raceBody), 201)
  const raceAccepted = taskOf(await h.postAction(jm, raceTask.id, 'reconcile'), 200)
  assert.equal(raceAccepted.status, 'accepted')
  h.simulator.complete(raceAccepted.executionId!)
  const raced = taskOf(await h.postAction(jm, raceTask.id, 'cancel'), 200)
  assert.equal(raced.status, 'succeeded')
  assert.equal(raced.cancelRequested, true)
  assert.equal(raced.cancelState, 'superseded')
  assert.equal(raced.executionStatus, 'succeeded')
  assert.ok(raced.output)
  assert.equal(raced.error, null)
  const raceEvents = await h.events(jm, raceTask.id)
  assert.ok(raceEvents.some((event) => event.type === 'task.cancel_superseded'))
  const ignored = taskOf(await h.postAction(jm, raceTask.id, 'cancel'), 200)
  assert.equal(ignored.status, 'succeeded')
  assert.equal(ignored.cancelState, 'superseded')
})

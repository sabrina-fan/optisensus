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

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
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

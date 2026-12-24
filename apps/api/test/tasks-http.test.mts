import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  assertNoGrantLinks,
  executionFor,
  executionsForKey,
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

test('重复投递、同键换参冲突与丢回执重启恢复找回同一次执行', async () => {
  const sc = await h.scenario('ic')
  const body = jpegBody('receipt-ic-1', { taskKind: 'node_frame' })
  const createdResponse = await h.createTask(sc, body)
  const created = taskOf(createdResponse, 201)
  assert.equal(created.status, 'ready')
  assert.equal(created.approvalStatus, 'not_required')
  assert.equal(created.outbox.length, 1)
  assert.equal(created.outbox[0]!.operation, 'submit')
  assert.equal(created.outbox[0]!.status, 'pending')
  assertNoGrantLinks(createdResponse.body, '创建响应')

  const duplicateResponse = await h.createTask(sc, body)
  const duplicate = taskOf(duplicateResponse, 200)
  assert.equal(duplicate.id, created.id)
  assert.equal((duplicateResponse.body as { replayed?: boolean }).replayed, true)
  assert.equal(executionsForKey(body.intentKey).length, 0)

  const conflictedBody = jpegBody(body.intentKey, {
    taskKind: 'node_frame',
    output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 80 },
  })
  const conflict = await h.createTask(sc, conflictedBody)
  assert.equal(conflict.status, 409)
  assert.equal((conflict.body as { code: string }).code, 'INTENT_CONFLICT')

  h.simulator.dropNextReceiptAfterPersist()
  const lost = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(lost.status, 'dispatching')
  assert.equal(lost.attempts, 1)
  assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
  const persisted = executionFor(sc, body.intentKey)
  assert.ok(persisted, '丢回执后中台应已持久受理')
  const executionId = persisted.executionId

  await h.restart()
  const reopened = taskOf(await h.getTask(sc, created.id), 200)
  assert.equal(reopened.id, created.id)
  assert.equal(reopened.status, 'dispatching')
  assert.equal(reopened.attempts, 1)
  const recovered = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  assert.equal(recovered.status, 'accepted')
  assert.equal(recovered.executionId, executionId)
  assert.equal(h.simulator.submissionsFor(body.intentKey).length, 1)
  assert.equal(executionsForKey(body.intentKey).length, 1)
  assert.equal(recovered.outbox.find((entry) => entry.operation === 'submit')?.status, 'done')
  const recoveredEvents = await h.events(sc, created.id)
  assert.ok(recoveredEvents.some((event) => event.type === 'task.receipt_lost'))
  assert.ok(recoveredEvents.some((event) => event.type === 'task.lookup_found'))
})

test('不同调用方按原键找回各自执行，创建请求拒绝明文授权链接', async () => {
  const ic = await h.scenario('ic')
  const icBody = jpegBody('receipt-ic-other-1', { taskKind: 'node_frame' })
  const icTask = taskOf(await h.createTask(ic, icBody), 201)
  h.simulator.dropNextReceiptAfterPersist()
  assert.equal(taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200).status, 'dispatching')
  const icRecovered = taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200)
  assert.equal(icRecovered.status, 'accepted')
  assert.ok(icRecovered.executionId)
  const other = await h.scenario('jm')
  const otherBody = pngSourceBody('receipt-jm-1')
  const otherTask = taskOf(await h.createTask(other, otherBody), 201)
  h.simulator.dropNextReceiptAfterPersist()
  assert.equal(taskOf(await h.postAction(other, otherTask.id, 'reconcile'), 200).status, 'dispatching')
  const otherRecovered = taskOf(await h.postAction(other, otherTask.id, 'reconcile'), 200)
  assert.equal(otherRecovered.status, 'accepted')
  assert.ok(otherRecovered.executionId)
  assert.notEqual(otherRecovered.executionId, icRecovered.executionId)
  assert.equal(h.simulator.submissionsFor(otherBody.intentKey).length, 1)
  assert.equal(executionFor(other, otherBody.intentKey)?.executionId, otherRecovered.executionId)
  assertNoGrantLinks(otherRecovered, '丢回执恢复结果')

  const rejectedLink = await h.createTask(other, {
    ...otherBody,
    intentKey: 'reject-url-1',
    readGrantUrl: 'https://leak.invalid/secret',
  })
  assert.equal(rejectedLink.status, 400)
  const scanned = JSON.stringify(otherRecovered)
  assert.ok(!scanned.includes('leak.invalid'))
})

test('权威 204 才自动同键补交，404 与超时保留待核对且不补交', async () => {
  const sc = await h.scenario('ic')

  const neverReached = jpegBody('never-reached-ic-1', { taskKind: 'node_frame' })
  const neverTask = taskOf(await h.createTask(sc, neverReached), 201)
  h.simulator.dropNextBeforePersist()
  assert.equal(taskOf(await h.postAction(sc, neverTask.id, 'reconcile'), 200).status, 'dispatching')
  assert.equal(executionFor(sc, neverReached.intentKey), undefined)
  assert.equal(h.simulator.submissionsFor(neverReached.intentKey).length, 1)
  const resubmitted = taskOf(await h.postAction(sc, neverTask.id, 'reconcile'), 200)
  assert.equal(resubmitted.status, 'accepted')
  assert.equal(h.simulator.submissionsFor(neverReached.intentKey).length, 2)
  assert.equal(executionsForKey(neverReached.intentKey).length, 1)
  const events204 = await h.events(sc, neverTask.id)
  assert.ok(
    events204.some(
      (event) => event.type === 'task.lookup_not_accepted' && event.payload.autoResubmit === true,
    ),
  )

  const notFoundBody = pngBoxBody('lookup-404-ic-1')
  const notFoundTask = taskOf(await h.createTask(sc, notFoundBody), 201)
  h.simulator.dropNextBeforePersist()
  assert.equal(taskOf(await h.postAction(sc, notFoundTask.id, 'reconcile'), 200).status, 'dispatching')
  h.simulator.failNextLookup('404')
  const review = taskOf(await h.postAction(sc, notFoundTask.id, 'reconcile'), 200)
  assert.equal(review.status, 'awaiting_verification')
  assert.equal(review.error?.code, 'LOOKUP_NOT_FOUND')
  assert.equal(h.simulator.submissionsFor(notFoundBody.intentKey).length, 1)
  const reviewEvents = await h.events(sc, notFoundTask.id)
  assert.ok(
    reviewEvents.some(
      (event) =>
        event.type === 'task.review_required' &&
        event.payload.reason === 'lookup_404' &&
        event.payload.autoResubmit === false,
    ),
  )
  const recovered404 = taskOf(await h.postAction(sc, notFoundTask.id, 'reconcile'), 200)
  assert.equal(recovered404.status, 'accepted')
  assert.equal(h.simulator.submissionsFor(notFoundBody.intentKey).length, 2)

  const timeoutBody = jpegBody('lookup-timeout-ic-1', { taskKind: 'node_frame' })
  const timeoutTask = taskOf(await h.createTask(sc, timeoutBody), 201)
  h.simulator.dropNextBeforePersist()
  assert.equal(taskOf(await h.postAction(sc, timeoutTask.id, 'reconcile'), 200).status, 'dispatching')
  h.simulator.failNextLookup('timeout')
  const timeoutReview = taskOf(await h.postAction(sc, timeoutTask.id, 'reconcile'), 200)
  assert.equal(timeoutReview.status, 'awaiting_verification')
  assert.equal(timeoutReview.error?.code, 'LOOKUP_UNAVAILABLE')
  assert.equal(h.simulator.submissionsFor(timeoutBody.intentKey).length, 1)
  h.simulator.failNextLookup('503')
  const errorReview = taskOf(await h.postAction(sc, timeoutTask.id, 'reconcile'), 200)
  assert.equal(errorReview.status, 'awaiting_verification')
  assert.equal(h.simulator.submissionsFor(timeoutBody.intentKey).length, 1)
  const timeoutRecovered = taskOf(await h.postAction(sc, timeoutTask.id, 'reconcile'), 200)
  assert.equal(timeoutRecovered.status, 'accepted')
  assert.equal(h.simulator.submissionsFor(timeoutBody.intentKey).length, 2)
})

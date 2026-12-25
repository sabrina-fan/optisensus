import assert from 'node:assert/strict'
import { jpegBody, pngBoxBody, taskOf, type TaskHarness, type TaskScenario } from './tasks-http-harness.mts'
import { lookupKey, submissionsFor, waitTask } from './worker-task-helpers.mts'

async function assertLostReceiptTakeover(
  h: TaskHarness,
  sc: TaskScenario,
  body: ReturnType<typeof pngBoxBody>,
  taskId: string,
): Promise<string> {
  const accepted = await waitTask(h, sc, taskId, (task) => task.status === 'accepted', '丢回执后查单接管')
  assert.ok(accepted.executionId)
  assert.equal(accepted.attempts, 1)
  assert.equal(submissionsFor(h, body), 1)
  assert.equal(h.simulator.executions.size >= 1, true)
  const persisted = lookupKey(h, sc, body.intentKey)
  assert.equal(persisted?.executionId, accepted.executionId)
  const events = await h.events(sc, taskId)
  assert.ok(events.some((event) => event.type === 'task.receipt_lost'))
  assert.ok(events.some((event) => event.type === 'task.lookup_found'))
  return accepted.executionId
}

async function assertNeverReachedResubmit(h: TaskHarness, sc: TaskScenario): Promise<void> {
  const neverBody = jpegBody('worker-never-reached-1', { taskKind: 'node_frame' })
  const neverTask = taskOf(await h.createTask(sc, neverBody), 201)
  h.simulator.dropNextBeforePersist()
  const resubmitted = await waitTask(
    h,
    sc,
    neverTask.id,
    (task) => task.status === 'accepted',
    '权威 204 后自动同键补交',
  )
  assert.equal(resubmitted.attempts, 2)
  assert.equal(submissionsFor(h, neverBody), 2)
  const found = lookupKey(h, sc, neverBody.intentKey)
  assert.equal(found?.executionId, resubmitted.executionId)
  const neverEvents = await h.events(sc, neverTask.id)
  assert.ok(
    neverEvents.some(
      (event) => event.type === 'task.lookup_not_accepted' && event.payload.autoResubmit === true,
    ),
  )
}

export async function runLostReceiptFlow(h: TaskHarness): Promise<void> {
  const sc = await h.scenario('ic')
  const body = pngBoxBody('worker-lost-receipt-1')
  const created = taskOf(await h.createTask(sc, body), 201)
  h.simulator.dropNextReceiptAfterPersist()
  const worker = await h.startWorker()
  try {
    const executionId = await assertLostReceiptTakeover(h, sc, body, created.id)
    h.simulator.complete(executionId)
    await waitTask(h, sc, created.id, (task) => task.status === 'succeeded', '丢回执任务终态')
    await assertNeverReachedResubmit(h, sc)
  } finally {
    await h.stopWorker(worker)
  }
}

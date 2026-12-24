import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { businessTaskTableDump } from '../../../infrastructure/database/support/task-queue-scan.mts'
import {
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
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

function assertEventOrder(events: TaskEvent[]): void {
  const seqs = events.map((event) => event.seq)
  assert.deepEqual(
    seqs,
    [...seqs].sort((a, b) => a - b),
  )
  assert.equal(new Set(seqs).size, seqs.length)
}

test('SH-003 节点任务：进度断线补发、乱序不倒退与终态事件历史', async () => {
  const ic = await h.scenario('ic')
  const icBody = pngBoxBody('sh003-ic-node-1')
  const icTask = taskOf(await h.createTask(ic, icBody), 201)
  const icAccepted = taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200)
  assert.equal(icAccepted.status, 'accepted')
  const executionId = icAccepted.executionId!
  h.simulator.progress(executionId, 20)
  assert.equal(taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200).progress, 20)
  h.simulator.progress(executionId, 65)
  const afterProgress = taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200)
  assert.equal(afterProgress.status, 'running')
  assert.equal(afterProgress.progress, 65)
  h.simulator.progress(executionId, 35)
  const afterOutOfOrder = taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200)
  assert.equal(afterOutOfOrder.progress, 65)
  const icEvents = await h.events(ic, icTask.id)
  assert.ok(
    icEvents.some(
      (event) =>
        event.type === 'task.platform_event_ignored' && event.payload.reason === 'non_monotonic_progress',
    ),
  )
  assertEventOrder(icEvents)
  const cutSeq = icEvents[Math.max(0, icEvents.length - 2)]!.seq
  const replayedPartial = await h.events(ic, icTask.id, cutSeq)
  assert.ok(replayedPartial.every((event) => event.seq > cutSeq))
  const lastBeforeTerminal = icEvents.at(-1)!.seq

  h.simulator.complete(executionId)
  const icDone = taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200)
  assert.equal(icDone.status, 'succeeded')
  assert.equal(icDone.progress, 100)
  assert.equal(icDone.output?.contentType, 'image/png')
  assert.equal(icDone.output?.width, 1920)
  assert.equal(icDone.output?.height, 1080)
  assert.deepEqual(icDone.output?.actual, { pts: 4500, timeBaseNumerator: 1, timeBaseDenominator: 90000 })
  assert.ok(icDone.usageId)
  const afterReconnect = await h.events(ic, icTask.id, lastBeforeTerminal)
  assert.ok(afterReconnect.some((event) => event.type === 'task.terminal'))
  assert.ok(afterReconnect.every((event) => event.seq > lastBeforeTerminal))
  const fullHistory = await h.events(ic, icTask.id)
  assert.equal(fullHistory[0]!.type, 'task.created')
  assert.ok(fullHistory.some((event) => event.type === 'task.submitted'))
  assert.ok(fullHistory.some((event) => event.type === 'task.progress'))
  assert.ok(fullHistory.some((event) => event.type === 'task.terminal'))
  assert.equal(fullHistory.at(-1)!.type, 'task.terminal')
  h.simulator.appendRawEvent(executionId, 'progress', { progress: 5 })
  h.simulator.appendRawEvent(executionId, 'failed', { error: { code: 'LATE_FAILURE', retryable: false } })
  const afterLate = taskOf(await h.postAction(ic, icTask.id, 'reconcile'), 200)
  assert.equal(afterLate.status, 'succeeded')
  assert.equal(afterLate.progress, 100)
  assert.ok(afterLate.output)
})

test('SH-003 剪辑任务：重复投递、逆序事件和终态历史', async () => {
  const cy = await h.scenario('cy')
  const cyBody = jpegBody('sh003-cy-clip-1')
  const cyTask = taskOf(await h.createTask(cy, cyBody), 201)
  const cyDuplicate = taskOf(await h.createTask(cy, cyBody), 200)
  assert.equal(cyDuplicate.id, cyTask.id)
  const cyAccepted = taskOf(await h.postAction(cy, cyTask.id, 'reconcile'), 200)
  assert.equal(cyAccepted.status, 'accepted')
  h.simulator.progress(cyAccepted.executionId!, 40)
  h.simulator.setReverseEvents(true)
  const cyProgressed = taskOf(await h.postAction(cy, cyTask.id, 'reconcile'), 200)
  assert.equal(cyProgressed.progress, 40)
  h.simulator.complete(cyAccepted.executionId!)
  const cyDone = taskOf(await h.postAction(cy, cyTask.id, 'reconcile'), 200)
  h.simulator.setReverseEvents(false)
  assert.equal(cyDone.status, 'succeeded')
  assert.equal(cyDone.progress, 100)
  assert.equal(cyDone.output?.contentType, 'image/jpeg')
  assert.equal(cyDone.output?.width, 1280)
  assert.equal(cyDone.output?.height, 720)
  assert.deepEqual(cyDone.output?.actual, { pts: 1500, timeBaseNumerator: 1, timeBaseDenominator: 1000 })
  assert.equal(h.simulator.submissionsFor(cyBody.intentKey).length, 1)
  const cyHistory = await h.events(cy, cyTask.id)
  assertEventOrder(cyHistory)
  assert.ok(cyHistory.some((event) => event.type === 'task.terminal'))
  assert.equal(cyHistory.at(-1)!.type, 'task.terminal')
})

test('SH-003 口播任务：取消意图、重连补发与重开后的历史', async () => {
  const jm = await h.scenario('jm')
  const jmBody = pngSourceBody('sh003-jm-tail-1')
  const jmTask = taskOf(await h.createTask(jm, jmBody), 201)
  const jmAccepted = taskOf(await h.postAction(jm, jmTask.id, 'reconcile'), 200)
  assert.equal(jmAccepted.status, 'accepted')
  h.simulator.progress(jmAccepted.executionId!, 50)
  const jmProgressed = taskOf(await h.postAction(jm, jmTask.id, 'reconcile'), 200)
  assert.equal(jmProgressed.progress, 50)
  const jmSeen = await h.events(jm, jmTask.id)
  const jmLastBeforeCancel = jmSeen.at(-1)!.seq
  const jmCancelled = taskOf(await h.postAction(jm, jmTask.id, 'cancel'), 200)
  assert.equal(jmCancelled.status, 'cancelled')
  assert.equal(jmCancelled.cancelState, 'completed')
  assert.equal(jmCancelled.executionStatus, 'cancelled')
  assert.ok(jmCancelled.terminalAt)
  const jmReplay = await h.events(jm, jmTask.id, jmLastBeforeCancel)
  assert.ok(jmReplay.some((event) => event.type === 'task.cancel_requested'))
  assert.ok(jmReplay.some((event) => event.type === 'task.cancel_accepted'))
  assert.ok(jmReplay.some((event) => event.type === 'task.terminal'))
  assert.ok(jmReplay.every((event) => event.seq > jmLastBeforeCancel))
  const reopenedEvents = await h.events(jm, jmTask.id)
  const reopened = taskOf(await h.getTask(jm, jmTask.id), 200)
  assertEventOrder(reopenedEvents)
  assert.equal(reopened.status, 'cancelled')
  const types = reopenedEvents.map((event) => event.type)
  assert.ok(types.includes('task.created'))
  assert.ok(types.includes('task.progress'))
})

test('任务队列与业务表不保存授权链接，中台请求仅在派发时临时携带授权', async () => {
  const assetsUrl = h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!
  const serialized = await businessTaskTableDump(assetsUrl)
  assert.ok(serialized.length > 0)
  assert.ok(!serialized.includes('http://'))
  assert.ok(!serialized.includes('https://'))
  assert.ok(!serialized.includes('media-grants.optisensus.invalid'))
  assert.ok(!serialized.includes('synthetic.local'))
  const submissions = h.simulator.requests.filter(
    (entry) =>
      entry.method === 'POST' &&
      (entry.path === '/v2/media/frame-jobs' || entry.path === '/v1/media/frame-jobs'),
  )
  assert.ok(submissions.length > 0)
  const submitted = submissions.find((entry) => hasTemporaryGrants(entry.body))
  assert.ok(submitted, '中台派发请求应临时携带授权链接')
})

function hasTemporaryGrants(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false
  const transfer = (body as { transfer?: { readGrants?: { url?: string }[]; writeGrant?: { url?: string } } })
    .transfer
  return (
    transfer?.readGrants?.[0]?.url?.startsWith('https://media-grants.optisensus.invalid/') === true &&
    transfer.writeGrant?.url?.startsWith('https://media-grants.optisensus.invalid/') === true
  )
}

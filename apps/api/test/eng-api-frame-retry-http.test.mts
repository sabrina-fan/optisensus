import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createFrameJob,
  frameBody,
  frameEvents,
  frameJobPath,
  getFrameJob,
  jobOf,
  jobOfBody,
  reconcileFrameJob,
} from './support/frame-jobs-http.mts'
import { createApiClient } from './support/identity-http-client.mts'
import { startTaskHarness, type TaskHarness, type TaskScenario } from './support/tasks-http-harness.mts'
import { usageClient } from './support/usage-http-harness.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

async function verifyCancellation(sc: TaskScenario, id: string) {
  const client = createApiClient(h.base)
  const cookie = sc.group.account.cookie
  const path = frameJobPath(sc)
  const usage = usageClient(h)
  const summary = () => usage.summary(sc, `?taskId=${id}`)
  const reserved = await summary()
  assert.deepEqual(
    reserved.ledgerEntries.map((entry) => entry.reservedDelta).sort((a, b) => a - b),
    [300, 1000],
  )
  const cancel = () => client.request(`${path}/${id}/cancel`, { method: 'POST', cookie })
  assert.equal(jobOf(await cancel(), 200).status, 'cancelled')
  const released = await summary()
  assert.deepEqual(released.ledgerEntries.map((entry) => entry.kind).sort(), [
    'release',
    'release',
    'reserve',
    'reserve',
  ])
  assert.equal(released.totals.reservedAmount, 0)
  assert.equal(released.totals.settledAmount, 0)
  assert.equal(jobOf(await cancel(), 200).status, 'cancelled')
  assert.equal(jobOf(await reconcileFrameJob(h, sc, id), 200).status, 'cancelled')
  assert.deepEqual((await summary()).ledgerEntries, released.ledgerEntries)
}

test('CY-007 失败后手动重试丢回执只占一份，取消未派发的新单后原单和两笔释放可追溯', async () => {
  const sc = await h.scenario('cy')
  const usage = usageClient(h)
  await usage.configure(sc, {
    model: 'frame-retry',
    taskKind: 'clip_frame',
    limits: { fee: 10000, duration: 10000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const client = createApiClient(h.base)
  const cookie = sc.group.account.cookie
  const path = frameJobPath(sc)
  const original = jobOf(await createFrameJob(h, sc, frameBody('original-frame')), 201)
  const active = jobOf(await reconcileFrameJob(h, sc, original.jobId), 200)
  assert.ok(active.executionId)
  const body = {
    intentKey: 'retry-frame',
    authorizationExpiresAt: new Date(Date.now() + 600000).toISOString(),
  }
  const retry = () => client.request(`${path}/${original.jobId}/retry`, { method: 'POST', cookie, body })
  const blocked = await retry()
  assert.equal(blocked.status, 409)
  assert.equal((blocked.body as { code: string }).code, 'TASK_NOT_FAILED')
  h.simulator.fail(active.executionId, 'INVALID_MEDIA', false)
  const failed = jobOf(await reconcileFrameJob(h, sc, original.jobId), 200)
  assert.equal(failed.status, 'failed')
  const first = jobOfBody(await retry(), 201)
  assert.equal(first.replayed, false)
  const id = first.job.jobId
  assert.notEqual(id, original.jobId)
  const replay = jobOfBody(await retry(), 200)
  assert.equal(replay.replayed, true)
  assert.equal(replay.job.jobId, id)
  assert.equal(replay.job.source.versionId, original.source.versionId)
  await verifyCancellation(sc, id)
  assert.equal(jobOf(await getFrameJob(h, sc, original.jobId), 200).status, 'failed')
  const events = await frameEvents(h, sc, original.jobId)
  assert.deepEqual(
    events.filter((e) => e.type === 'frame.manual_retry_requested').map((e) => e.payload.newJobId),
    [id],
  )
  assert.equal(h.simulator.submissionsFor('original-frame').length, 1)
  assert.equal(h.simulator.submissionsFor('retry-frame').length, 0)
})

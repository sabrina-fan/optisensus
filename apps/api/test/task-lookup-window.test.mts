import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createFrameJob,
  frameBody,
  jobOf,
  reconcileFrameJob,
  type FrameJobView,
} from './support/frame-jobs-http.mts'
import { executionsForKey, startTaskHarness, type TaskHarness } from './support/tasks-http-harness.mts'

let h: TaskHarness

before(async () => {
  const clock = new URL('./support/task-lookup-clock.mts', import.meta.url)
  h = await startTaskHarness({ extraEnv: { NODE_OPTIONS: `--import=${clock.href}` } })
})

after(async () => {
  await h?.close()
})

async function setClock(ms: number) {
  const response = await fetch(`${h.base}/health`, { headers: { 'x-test-clock-ms': String(ms) } })
  await response.text()
  assert.equal(response.status, 200)
}

function assertLookupBackoff(
  failed: FrameJobView,
  via: 'key' | 'execution',
  status: '404' | '503',
  attempt: number,
  retryAt: number,
) {
  assert.equal(failed.status, 'awaiting_verification')
  assert.equal(failed.error?.code, status === '404' ? 'LOOKUP_NOT_FOUND' : 'LOOKUP_UNAVAILABLE')
  assert.equal(failed.error?.lookupVia, via)
  assert.equal(failed.error?.lookupAttempts, attempt)
  const deadline = new Date(retryAt).toISOString()
  assert.equal(failed.error?.nextLookupAt, deadline)
  if (via === 'key') assert.equal(failed.outbox[0]?.nextAttemptAt, deadline)
}

for (const via of ['execution', 'key'] as const) {
  test(`MP-003 按 ${via} 慢查单 404/503 从响应后完整退避，到期只恢复原单`, async () => {
    const sc = await h.scenario('ic')
    const intent = `slow-lookup-${via}`
    const job = jobOf(await createFrameJob(h, sc, frameBody(intent)), 201)
    const reconcile = async () => jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
    const byKey = via === 'key'
    const count = () =>
      h.simulator.requests.filter(({ method, path }) =>
        byKey ? path === '/v2/executions/lookup' : method === 'GET' && /^\/v2\/executions\/[^/]+$/.test(path),
      ).length
    const baseline = count()
    let now = Date.now()
    await setClock(now)
    if (byKey) {
      h.simulator.dropNextReceiptAfterPersist()
      const lost = await reconcile()
      assert.equal(lost.status, 'dispatching')
      now += 100
      await setClock(now)
    }
    for (const [status, attempt, elapsed, delay] of [
      ['404', 1, 150, 100],
      ['503', 2, 250, 200],
    ] as const) {
      if (byKey) h.simulator.failNextLookup(status)
      else h.simulator.failNextGet(status)
      const failed = await reconcile()
      now += elapsed + delay
      assertLookupBackoff(failed, via, status, attempt, now)
      await setClock(now - 1)
      assert.equal((await reconcile()).status, 'awaiting_verification')
      assert.equal(count(), baseline + attempt)
      await setClock(attempt === 1 ? now : now + 1)
    }
    const recovered = await reconcile()
    assert.equal(recovered.status, 'accepted')
    assert.equal(recovered.error, null)
    assert.ok(recovered.executionId)
    assert.deepEqual(
      executionsForKey(intent).map((entry) => entry.executionId),
      [recovered.executionId],
    )
    assert.equal(count(), baseline + 3)
    assert.equal(h.simulator.submissionsFor(intent).length, 1)
  })
}

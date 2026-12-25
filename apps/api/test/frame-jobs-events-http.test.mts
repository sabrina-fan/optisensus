import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createFrameJob,
  frameBody,
  frameEvents,
  getFrameJob,
  jobOf,
  jobOfBody,
  listFrameEvents,
  openFrameSse,
  reconcileFrameJob,
  type SseEvent,
} from './support/frame-jobs-http.mts'
import { startTaskHarness, type TaskHarness, type TaskScenario } from './support/tasks-http-harness.mts'
import { usageClient } from './support/usage-http-harness.mts'

let h: TaskHarness

before(async () => {
  h = await startTaskHarness()
})

after(async () => {
  await h?.close()
})

function eventData(event: SseEvent): { seq: number; type: string; payload: Record<string, unknown> } {
  assert.ok(event.data)
  return JSON.parse(event.data) as { seq: number; type: string; payload: Record<string, unknown> }
}

async function readUntilEnd(
  reader: Awaited<ReturnType<typeof openFrameSse>>,
): Promise<{ tasks: SseEvent[]; end: SseEvent | null }> {
  const tasks: SseEvent[] = []
  for (;;) {
    const event = await reader.next()
    if (event.event === 'end') return { tasks, end: event }
    if (event.event === 'task') tasks.push(event)
    if (tasks.length > 100) throw new Error('SSE 事件过多')
  }
}

async function createAndOpenFirst(sc: TaskScenario, intentKey: string) {
  const created = jobOfBody(await createFrameJob(h, sc, frameBody(intentKey)), 201).job
  const reader = await openFrameSse(h, sc, created.jobId, { after: 0 })
  assert.equal(reader.status, 200)
  assert.match(reader.contentType, /text\/event-stream/u)
  const first = await reader.next()
  assert.equal(first.event, 'task')
  const firstData = eventData(first)
  assert.equal(firstData.type, 'task.created')
  assert.equal(first.id, String(firstData.seq))
  await reader.close()
  return { created, first, firstData }
}

async function driveToSucceeded(sc: TaskScenario, jobId: string) {
  const accepted = jobOf(await reconcileFrameJob(h, sc, jobId), 200)
  assert.equal(accepted.status, 'accepted')
  const executionId = accepted.executionId!
  assert.equal(accepted.reconciliation.registration, 'unknown')
  assert.equal(accepted.reconciliation.platformAttempts, 'unknown')
  h.simulator.progress(executionId, 60)
  assert.equal(jobOf(await reconcileFrameJob(h, sc, jobId), 200).progress, 60)
  h.simulator.setReverseEvents(true)
  h.simulator.progress(executionId, 20)
  const reversed = jobOf(await reconcileFrameJob(h, sc, jobId), 200)
  assert.equal(reversed.progress, 60)
  const midEvents = await frameEvents(h, sc, jobId)
  assert.ok(midEvents.some((event) => event.type === 'task.platform_event_ignored'))
  const midLast = midEvents.at(-1)!.seq
  h.simulator.complete(executionId)
  const done = jobOf(await reconcileFrameJob(h, sc, jobId), 200)
  h.simulator.setReverseEvents(false)
  assert.equal(done.status, 'succeeded')
  assert.equal(done.progress, 100)
  assert.equal(done.output?.contentType, 'image/jpeg')
  assert.equal(done.output?.width, 1280)
  assert.equal(done.output?.height, 720)
  assert.deepEqual(done.output?.actual, { pts: 9000, timeBaseNumerator: 1, timeBaseDenominator: 12000 })
  assert.equal(done.reconciliation.registration, 'recorded')
  return { executionId, midLast }
}

async function assertOrderedHistory(
  sc: TaskScenario,
  jobId: string,
): Promise<{ full: Awaited<ReturnType<typeof frameEvents>>; fullIds: number[] }> {
  const full = await frameEvents(h, sc, jobId)
  const ids = full.map((event) => event.seq)
  assert.deepEqual(
    ids,
    [...ids].sort((a, b) => a - b),
  )
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(full[0]!.type, 'task.created')
  assert.equal(full.at(-1)!.type, 'task.terminal')
  return { full, fullIds: ids }
}

async function assertCursorAndReplay(
  sc: TaskScenario,
  jobId: string,
  firstSeq: number,
  midLast: number,
  full: Awaited<ReturnType<typeof frameEvents>>,
): Promise<void> {
  const byHeader = await listFrameEvents(h, sc, jobId, { lastEventId: String(midLast) })
  assert.equal(byHeader.status, 200, byHeader.text)
  const headerEvents = (byHeader.body as { events: { seq: number }[] }).events
  assert.ok(headerEvents.length > 0)
  assert.ok(headerEvents.every((event) => event.seq > midLast))
  const queryWins = await listFrameEvents(h, sc, jobId, { query: '?after=0', lastEventId: String(midLast) })
  assert.equal((queryWins.body as { events: unknown[] }).events.length, full.length)
  const resume = await openFrameSse(h, sc, jobId, { lastEventId: String(firstSeq) })
  const replay = await readUntilEnd(resume)
  await resume.close()
  assert.ok(replay.end)
  const replayIds = replay.tasks.map((event) => eventData(event).seq)
  const expectedIds = full.filter((event) => event.seq > firstSeq).map((event) => event.seq)
  assert.deepEqual(replayIds, expectedIds)
  assert.equal(eventData(replay.tasks.at(-1)!).type, 'task.terminal')
  const endData = JSON.parse(replay.end!.data ?? '{}') as { status?: string; nextAfter?: number }
  assert.equal(endData.status, 'succeeded')
  assert.equal(endData.nextAfter, full.at(-1)!.seq)
}

test('SSE 断线后按 Last-Event-ID 补齐，乱序不回退终态与事件历史', async () => {
  const sc = await h.scenario('cy')
  const { created, firstData } = await createAndOpenFirst(sc, 'sse-reconnect')
  const { midLast } = await driveToSucceeded(sc, created.jobId)
  const { full } = await assertOrderedHistory(sc, created.jobId)
  await assertCursorAndReplay(sc, created.jobId, firstData.seq, midLast, full)
})

test('终态后延迟乱序事件不回退，终端结束帧按游标只发 end', async () => {
  const sc = await h.scenario('jm')
  const { created } = await createAndOpenFirst(sc, 'sse-terminal-late')
  const { executionId } = await driveToSucceeded(sc, created.jobId)
  const { full } = await assertOrderedHistory(sc, created.jobId)
  const terminalSeq = full.at(-1)!.seq
  h.simulator.appendRawEvent(executionId, 'progress', { progress: 5 })
  h.simulator.appendRawEvent(executionId, 'failed', { error: { code: 'LATE_FAILURE', retryable: false } })
  const late = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  assert.equal(late.status, 'succeeded')
  assert.equal(late.progress, 100)
  assert.ok(late.output)
  const afterLate = await frameEvents(h, sc, created.jobId)
  assert.equal(afterLate.at(-1)!.seq, terminalSeq)
  const replayTerminal = await openFrameSse(h, sc, created.jobId, { after: terminalSeq })
  const onlyEnd = await replayTerminal.next()
  await replayTerminal.close()
  assert.equal(onlyEnd.event, 'end')
})

test('SSE 等待成功任务的预算终态，避免页面在实测结算写入前收到 end', async () => {
  const sc = await h.scenario('cy')
  const usage = usageClient(h)
  await usage.configure(sc, {
    model: 'frame-model-stream-settle',
    taskKind: 'clip_frame',
    limits: { fee: 10_000, duration: 10_000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const created = jobOfBody(await createFrameJob(h, sc, frameBody('sse-budget-settle')), 201).job
  assert.equal(created.reconciliation.settlement, 'reserved')
  const accepted = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  const executionId = accepted.executionId
  assert.ok(executionId)
  const reader = await openFrameSse(h, sc, created.jobId)
  h.simulator.setUsageDetailDelay(600)
  h.simulator.complete(executionId)
  const completion = reconcileFrameJob(h, sc, created.jobId)
  let terminalVisible = false
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const current = jobOf(await getFrameJob(h, sc, created.jobId), 200)
    if (current.status === 'succeeded') {
      terminalVisible = true
      break
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 15))
  }
  assert.ok(terminalVisible, '业务终态应在实测用量返回前可见')
  const beforeSettlement = await frameEvents(h, sc, created.jobId)
  assert.ok(beforeSettlement.some((event) => event.type === 'task.terminal'))
  assert.ok(!beforeSettlement.some((event) => event.type === 'task.budget_settled'))
  const replay = await readUntilEnd(reader)
  await reader.close()
  assert.equal((await completion).status, 200)
  const replayTypes = replay.tasks.map((event) => eventData(event).type)
  assert.ok(replayTypes.includes('task.budget_settled'), 'SSE 应补发结算事件后再结束')
  assert.equal(replayTypes.at(-1), 'task.budget_settled')
})

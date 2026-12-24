import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  createFrameJob,
  frameBody,
  frameEvents,
  jobOf,
  jobOfBody,
  reconcileFrameJob,
} from './support/frame-jobs-http.mts'
import {
  executionsForKey,
  startTaskHarness,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { accountOf, usageClient, type UsageClient } from './support/usage-http-harness.mts'

const FEE = 'provider_fee_micros'
const DURATION = 'compute_ms'
const MODEL = 'frame-model-settle'

let h: TaskHarness
let u: UsageClient

before(async () => {
  h = await startTaskHarness()
  u = usageClient(h)
})

after(async () => {
  await h?.close()
})

async function configure(): Promise<void> {
  const sc = await h.scenario('cy')
  await u.configure(sc, {
    model: MODEL,
    taskKind: 'clip_frame',
    limits: { fee: 10_000, duration: 10_000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
}

function reservationByUnit(job: ReturnType<typeof jobOf>, unit: string): Record<string, unknown> {
  const reservation = job.budget.reservations.find((entry) => entry.unit === unit)
  assert.ok(reservation, `缺少 ${unit} 预留`)
  return reservation
}

async function settleOnce(h: TaskHarness, sc: TaskScenario, body: Record<string, unknown>) {
  const created = jobOfBody(await createFrameJob(h, sc, body), 201).job
  assert.equal(created.reconciliation.settlement, 'reserved')
  assert.equal(created.reconciliation.registration, 'unknown')
  const accepted = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  assert.equal(accepted.status, 'accepted')
  const executionId = accepted.executionId!
  assert.equal(accepted.reconciliation.platformExecution, 'recorded')
  assert.equal(accepted.reconciliation.registration, 'unknown')
  assert.equal(accepted.reconciliation.platformAttempts, 'unknown')
  h.simulator.progress(executionId, 30)
  assert.equal(jobOf(await reconcileFrameJob(h, sc, created.jobId), 200).progress, 30)
  h.simulator.complete(executionId)
  const done = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  return { created, done, executionId }
}

function assertSettledView(done: ReturnType<typeof jobOf>): void {
  assert.equal(done.status, 'succeeded')
  assert.equal(done.progress, 100)
  assert.equal(done.attempts, 1)
  assert.ok(done.usageId)
  assert.equal(done.reconciliation.businessTask, 'recorded')
  assert.equal(done.reconciliation.businessAttempts, 1)
  assert.equal(done.reconciliation.platformExecution, 'recorded')
  assert.equal(done.reconciliation.platformAttempts, 'unknown')
  assert.equal(done.reconciliation.registration, 'recorded')
  assert.equal(done.reconciliation.settlement, 'settled')
  assert.equal(done.reconciliation.attachments.total, 1)
  assert.equal(reservationByUnit(done, FEE).status, 'settled')
  assert.equal(reservationByUnit(done, FEE).measuredQuantity, 360)
  assert.equal(reservationByUnit(done, FEE).settledAmount, 360)
  assert.equal(reservationByUnit(done, DURATION).status, 'settled')
  assert.equal(reservationByUnit(done, DURATION).measuredQuantity, 1200)
  assert.equal(reservationByUnit(done, DURATION).settledAmount, 1200)
}

async function assertSettlementSummary(u: UsageClient, sc: TaskScenario, jobId: string): Promise<string> {
  const settledSummary = await u.summary(sc, `?taskId=${jobId}`)
  assert.equal(accountOf(settledSummary, FEE).settledAmount, 360)
  assert.equal(accountOf(settledSummary, DURATION).settledAmount, 1200)
  assert.equal(settledSummary.ledgerEntries.length, 4)
  assert.deepEqual(settledSummary.ledgerEntries.map((entry) => entry.kind).sort(), [
    'reserve',
    'reserve',
    'settle',
    'settle',
  ])
  return settledSummary.ledgerEntries.map((entry) => entry.id).join(',')
}

async function assertSingleEffects(
  h: TaskHarness,
  sc: TaskScenario,
  jobId: string,
  executionId: string,
): Promise<Awaited<ReturnType<typeof frameEvents>>> {
  const events = await frameEvents(h, sc, jobId)
  assert.equal(events.filter((event) => event.type === 'task.budget_reserved').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.budget_settled').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.submitted').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.terminal').length, 1)
  assert.equal(h.simulator.submissionsFor('settle-once').length, 1)
  assert.equal(executionsForKey('settle-once').length, 1)
  assert.equal(h.simulator.executionOf(executionId)?.status, 'succeeded')
  return events
}

type NoExtraInput = {
  readonly sc: TaskScenario
  readonly body: Record<string, unknown>
  readonly created: ReturnType<typeof jobOf>
  readonly events: Awaited<ReturnType<typeof frameEvents>>
  readonly ledgerIds: string
}

async function assertNoExtraEffects(input: NoExtraInput): Promise<void> {
  const { sc, body, created, events, ledgerIds } = input
  jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  const repeated = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  assert.equal(repeated.status, 'succeeded')
  assert.equal(repeated.output?.contentType, 'image/jpeg')
  const replayed = jobOfBody(await createFrameJob(h, sc, body), 200)
  assert.equal(replayed.replayed, true)
  assert.equal(replayed.job.jobId, created.jobId)
  const summaryAfter = await u.summary(sc, `?taskId=${created.jobId}`)
  assert.equal(summaryAfter.ledgerEntries.map((entry) => entry.id).join(','), ledgerIds)
  const eventsAfter = await frameEvents(h, sc, created.jobId)
  assert.equal(eventsAfter.length, events.length)
  assert.equal(eventsAfter.filter((event) => event.type === 'task.budget_settled').length, 1)
  assert.equal(h.simulator.submissionsFor('settle-once').length, 1)
  assert.equal(executionsForKey('settle-once').length, 1)
}

test('成功取帧仅一次有效执行、一次登记与一次结算，重复对账与重放不增副作用', async () => {
  await configure()
  const sc = await h.scenario('cy')
  const body = frameBody('settle-once')
  const { created, done, executionId } = await settleOnce(h, sc, body)
  assertSettledView(done)
  const ledgerIds = await assertSettlementSummary(u, sc, created.jobId)
  const events = await assertSingleEffects(h, sc, created.jobId, executionId)
  await assertNoExtraEffects({ sc, body, created, events, ledgerIds })
})

test('实测缺失保留预留待核对并只记一次，补齐后一次性结算', async () => {
  const sc = await h.scenario('cy')
  const baseline = await u.summary(sc)
  const baselineFee = accountOf(baseline, FEE).settledAmount
  const baselineDuration = accountOf(baseline, DURATION).settledAmount
  const created = jobOfBody(await createFrameJob(h, sc, frameBody('settle-review')), 201).job
  const accepted = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  assert.equal(accepted.status, 'accepted')
  const executionId = accepted.executionId!
  h.simulator.setUsageTotals(executionId, [
    { unit: FEE, measured: null, estimated: 360, unknownCount: 1 },
    { unit: DURATION, measured: null, estimated: 1000, unknownCount: 1 },
  ])
  h.simulator.complete(executionId)
  const review = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  assert.equal(review.status, 'succeeded')
  assert.equal(review.reconciliation.registration, 'recorded')
  assert.equal(review.reconciliation.settlement, 'reserved')
  assert.ok(review.budget.reservations.every((entry) => entry.status === 'reserved'))
  const pending = await u.summary(sc, `?taskId=${created.jobId}`)
  assert.equal(accountOf(pending, FEE).settledAmount, baselineFee)
  assert.equal(accountOf(pending, DURATION).settledAmount, baselineDuration)
  assert.equal(pending.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  const reviewEvents = (await frameEvents(h, sc, created.jobId)).filter(
    (event) => event.type === 'task.budget_review_required',
  )
  assert.equal(reviewEvents.length, 1)
  assert.match(
    String(reviewEvents[0]!.payload.reason),
    /^measured_usage_missing:(compute_ms|provider_fee_micros)$/u,
  )
  jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  const repeatedReview = (await frameEvents(h, sc, created.jobId)).filter(
    (event) => event.type === 'task.budget_review_required',
  )
  assert.equal(repeatedReview.length, 1)

  h.simulator.setUsageTotals(executionId, [
    { unit: FEE, measured: 360, estimated: null, unknownCount: 0 },
    { unit: DURATION, measured: 1200, estimated: null, unknownCount: 0 },
  ])
  const settled = jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  assert.equal(settled.reconciliation.settlement, 'settled')
  assert.equal(reservationByUnit(settled, FEE).settledAmount, 360)
  assert.equal(reservationByUnit(settled, DURATION).settledAmount, 1200)
  const settledSummary = await u.summary(sc, `?taskId=${created.jobId}`)
  assert.equal(accountOf(settledSummary, FEE).settledAmount, baselineFee + 360)
  assert.equal(accountOf(settledSummary, DURATION).settledAmount, baselineDuration + 1200)
  assert.equal(settledSummary.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  const settleEvents = (await frameEvents(h, sc, created.jobId)).filter(
    (event) => event.type === 'task.budget_settled',
  )
  assert.equal(settleEvents.length, 1)
  jobOf(await reconcileFrameJob(h, sc, created.jobId), 200)
  const finalSummary = await u.summary(sc, `?taskId=${created.jobId}`)
  assert.equal(finalSummary.ledgerEntries.length, settledSummary.ledgerEntries.length)
  const finalSettleEvents = (await frameEvents(h, sc, created.jobId)).filter(
    (event) => event.type === 'task.budget_settled',
  )
  assert.equal(finalSettleEvents.length, 1)
})

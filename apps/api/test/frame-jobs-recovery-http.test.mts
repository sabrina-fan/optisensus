import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import {
  createFrameJob,
  frameBody,
  frameEvents,
  getFrameJob,
  jobOf,
  jobOfBody,
  reconcileFrameJob,
  waitForIso,
} from './support/frame-jobs-http.mts'
import {
  executionFor,
  executionsForKey,
  startTaskHarness,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { accountOf, usageClient, type UsageClient } from './support/usage-http-harness.mts'

const FEE = 'provider_fee_micros'
const DURATION = 'compute_ms'
const MODEL = 'frame-model-v1'

let h: TaskHarness
let u: UsageClient

before(async () => {
  h = await startTaskHarness()
  u = usageClient(h)
})

after(async () => {
  await h?.close()
})

function lookupRequests(): number {
  return h.simulator.requests.filter((entry) => entry.path === '/v2/executions/lookup').length
}

function getRequests(): number {
  return h.simulator.requests.filter(
    (entry) =>
      entry.method === 'GET' && entry.path.startsWith('/v2/executions/') && !entry.path.includes('/events'),
  ).length
}

function errorOf(job: ReturnType<typeof jobOf>): Record<string, unknown> {
  assert.ok(job.error)
  return job.error
}

async function dispatchWithoutPersist(
  h: TaskHarness,
  sc: TaskScenario,
  intentKey: string,
): Promise<ReturnType<typeof jobOf>> {
  const job = jobOfBody(await createFrameJob(h, sc, frameBody(intentKey)), 201).job
  h.simulator.dropNextBeforePersist()
  const lost = jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
  assert.equal(lost.status, 'dispatching')
  assert.equal(lost.attempts, 1)
  return lost
}

function taskActionPath(sc: TaskScenario, taskId: string, action: string): string {
  return `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/tasks/${taskId}/${action}`
}

async function assertBackoffFirstTwo(
  h: TaskHarness,
  sc: TaskScenario,
  lost: ReturnType<typeof jobOf>,
  scKey: string,
): Promise<ReturnType<typeof jobOf>> {
  assert.equal(h.simulator.submissionsFor(scKey).length, 1)
  const firstNext = lost.outbox[0]!.nextAttemptAt
  assert.ok(firstNext)
  await waitForIso(firstNext!)
  h.simulator.failNextLookup('404')
  const first = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(first.status, 'awaiting_verification')
  assert.equal(errorOf(first).code, 'LOOKUP_NOT_FOUND')
  assert.equal(errorOf(first).retryable, true)
  assert.equal(errorOf(first).lookupAttempts, 1)
  assert.equal(errorOf(first).maxLookupAttempts, 4)
  assert.ok(typeof errorOf(first).nextLookupAt === 'string')
  assert.equal(h.simulator.submissionsFor(scKey).length, 1)
  const eventsFirst = await frameEvents(h, sc, lost.jobId)
  const reviewEvents = eventsFirst.filter((event) => event.type === 'task.review_required')
  assert.equal(reviewEvents.length, 1)
  assert.equal(reviewEvents[0]!.payload.reason, 'lookup_404')
  assert.equal(reviewEvents[0]!.payload.autoResubmit, false)
  assert.equal(reviewEvents[0]!.payload.retryable, true)
  const lookupsBefore = lookupRequests()
  const early = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(early.status, 'awaiting_verification')
  assert.equal(lookupRequests(), lookupsBefore)
  return first
}

async function assertBackoffExhausted(
  h: TaskHarness,
  sc: TaskScenario,
  lost: ReturnType<typeof jobOf>,
  first: ReturnType<typeof jobOf>,
  scKey: string,
): Promise<void> {
  await waitForIso(String(errorOf(first).nextLookupAt))
  h.simulator.failNextLookup('503')
  const second = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(second.status, 'awaiting_verification')
  assert.equal(errorOf(second).code, 'LOOKUP_UNAVAILABLE')
  assert.equal(errorOf(second).lookupAttempts, 2)
  assert.equal(errorOf(second).retryable, true)
  assert.equal(h.simulator.submissionsFor(scKey).length, 1)
  await waitForIso(String(errorOf(second).nextLookupAt))
  h.simulator.failNextLookup('timeout')
  const third = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(errorOf(third).lookupAttempts, 3)
  assert.equal(errorOf(third).retryable, true)
  await waitForIso(String(errorOf(third).nextLookupAt))
  h.simulator.failNextLookup('404')
  const exhausted = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(exhausted.status, 'awaiting_verification')
  assert.equal(errorOf(exhausted).code, 'LOOKUP_NOT_FOUND')
  assert.equal(errorOf(exhausted).retryable, false)
  assert.equal(errorOf(exhausted).lookupAttempts, 4)
  assert.equal(exhausted.outbox[0]!.status, 'blocked')
  assert.equal(exhausted.outbox[0]!.lastErrorCode, 'LOOKUP_NOT_FOUND')
  assert.equal(h.simulator.submissionsFor(scKey).length, 1)
  assert.equal(executionsForKey(scKey).length, 0)
}

async function assertBackoffRecovered(
  h: TaskHarness,
  sc: TaskScenario,
  lost: ReturnType<typeof jobOf>,
  scKey: string,
): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 150))
  const stillPending = jobOf(await getFrameJob(h, sc, lost.jobId), 200)
  assert.equal(stillPending.status, 'awaiting_verification')
  assert.equal(h.simulator.submissionsFor(scKey).length, 1)
  const recovered = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(recovered.status, 'accepted')
  assert.ok(recovered.executionId)
  assert.equal(h.simulator.submissionsFor(scKey).length, 2)
  assert.equal(executionsForKey(scKey).length, 1)
  assert.equal(executionFor(sc, scKey)?.executionId, recovered.executionId)
  const events = await frameEvents(h, sc, lost.jobId)
  assert.ok(
    events.some((event) => event.type === 'task.lookup_not_accepted' && event.payload.autoResubmit === true),
  )
  assert.ok(events.filter((event) => event.type === 'task.review_required').length >= 2)
}

async function assertTimeoutPath(h: TaskHarness, sc: TaskScenario): Promise<void> {
  const timeoutLost = await dispatchWithoutPersist(h, sc, 'timeout-503')
  await waitForIso(timeoutLost.outbox[0]!.nextAttemptAt!)
  h.simulator.failNextLookup('timeout')
  const timeoutReview = jobOf(await reconcileFrameJob(h, sc, timeoutLost.jobId), 200)
  assert.equal(timeoutReview.status, 'awaiting_verification')
  assert.equal(errorOf(timeoutReview).code, 'LOOKUP_UNAVAILABLE')
  assert.equal(errorOf(timeoutReview).retryable, true)
  assert.equal(h.simulator.submissionsFor('timeout-503').length, 1)
  const timeoutEvents = await frameEvents(h, sc, timeoutLost.jobId)
  const timeoutReviewEvent = timeoutEvents.find((event) => event.type === 'task.review_required')
  assert.equal(timeoutReviewEvent?.payload.reason, 'timeout-or-unavailable')
  assert.equal(timeoutReviewEvent?.payload.autoResubmit, false)
  await waitForIso(String(errorOf(timeoutReview).nextLookupAt))
  const timeoutRecovered = jobOf(await reconcileFrameJob(h, sc, timeoutLost.jobId), 200)
  assert.equal(timeoutRecovered.status, 'accepted')
  assert.equal(h.simulator.submissionsFor('timeout-503').length, 2)
}

async function postAuthorization(h: TaskHarness, sc: TaskScenario, taskId: string, expiresAt: string) {
  return createApiClient(h.base).request(taskActionPath(sc, taskId, 'authorization'), {
    method: 'POST',
    cookie: sc.group.account.cookie,
    body: { authorizationExpiresAt: expiresAt },
  })
}

async function assertAuthBlockedAndRenewed(
  h: TaskHarness,
  sc: TaskScenario,
  lost: ReturnType<typeof jobOf>,
): Promise<void> {
  const expired = await postAuthorization(h, sc, lost.jobId, new Date(Date.now() - 1000).toISOString())
  assert.equal(expired.status, 200, expired.text)
  const blocked = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(blocked.status, 'authorization_blocked')
  assert.equal(errorOf(blocked).code, 'AUTHORIZATION_EXPIRED')
  assert.equal(h.simulator.submissionsFor('auth-204').length, 1)
  assert.equal(executionsForKey('auth-204').length, 0)
  const blockedEvents = await frameEvents(h, sc, lost.jobId)
  assert.ok(
    blockedEvents.some(
      (event) => event.type === 'task.lookup_deferred' && event.payload.cause === 'authorization_invalid',
    ),
  )
  assert.ok(!blockedEvents.some((event) => event.type === 'task.lookup_not_accepted'))
  const renewedExpiry = new Date(Date.now() + 600_000).toISOString()
  const renewed = await postAuthorization(h, sc, lost.jobId, renewedExpiry)
  assert.equal(renewed.status, 200, renewed.text)
  const resumed = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(resumed.status, 'accepted')
  assert.equal(resumed.intentKey, 'auth-204')
  assert.equal(resumed.source.authorizationExpiresAt, renewedExpiry)
  assert.equal(h.simulator.submissionsFor('auth-204').length, 2)
  assert.equal(executionsForKey('auth-204').length, 1)
  assertSameIdempotencyKey(h, 'auth-204')
}

function assertSameIdempotencyKey(h: TaskHarness, intentKey: string): void {
  const submitLogs = h.simulator.submissionsFor(intentKey)
  const traceOf = (log: (typeof submitLogs)[number]): string =>
    (log.body as { context: { traceId: string } }).context.traceId
  assert.equal(traceOf(submitLogs[0]!), traceOf(submitLogs[1]!))
  assert.equal(
    (submitLogs[0]!.body as { idempotencyKey: string }).idempotencyKey,
    (submitLogs[1]!.body as { idempotencyKey: string }).idempotencyKey,
  )
}

async function assertRenewalAfterAccepted(
  h: TaskHarness,
  sc: TaskScenario,
  lost: ReturnType<typeof jobOf>,
): Promise<void> {
  const resumed = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  const executionId = resumed.executionId!
  const renewalAfterAccepted = new Date(Date.now() + 900_000).toISOString()
  const renewedAgain = await postAuthorization(h, sc, lost.jobId, renewalAfterAccepted)
  assert.equal(renewedAgain.status, 200, renewedAgain.text)
  const afterRenew = jobOf(await reconcileFrameJob(h, sc, lost.jobId), 200)
  assert.equal(afterRenew.executionId, executionId)
  const renewedExecution = h.simulator.executionOf(executionId)
  assert.ok(renewedExecution)
  assert.ok(Date.parse(renewedExecution.authorizationExpiresAt) > Date.now())
  assert.ok(Date.parse(renewedExecution.authorizationExpiresAt) <= Date.parse(renewalAfterAccepted))
  assert.equal(h.simulator.submissionsFor('auth-204').length, 2)
}

async function assertCancel204(h: TaskHarness, sc: TaskScenario, u: UsageClient): Promise<void> {
  const cancelLost = await dispatchWithoutPersist(h, sc, 'cancel-204')
  const cancelBaseline = await u.summary(sc)
  await waitForIso(cancelLost.outbox[0]!.nextAttemptAt!)
  const cancelledResponse = await createApiClient(h.base).request(
    taskActionPath(sc, cancelLost.jobId, 'cancel'),
    {
      method: 'POST',
      cookie: sc.group.account.cookie,
    },
  )
  assert.equal(cancelledResponse.status, 200, cancelledResponse.text)
  const cancelled = jobOf(await getFrameJob(h, sc, cancelLost.jobId), 200)
  assert.equal(cancelled.status, 'dispatching')
  assert.equal(cancelled.cancelRequested, true)
  assert.equal(cancelled.cancelState, 'requested')
  assert.equal(cancelled.executionId, null)
  assert.equal(h.simulator.submissionsFor('cancel-204').length, 1)
  assert.equal(executionsForKey('cancel-204').length, 0)
  assert.equal(cancelled.reconciliation.settlement, 'reserved')
  assert.ok(cancelled.budget.reservations.every((entry) => entry.status === 'reserved'))
  const accounting = await u.summary(sc, `?taskId=${cancelLost.jobId}`)
  for (const [unit, field] of [
    [FEE, 'reservedAmount'],
    [DURATION, 'reservedAmount'],
    [FEE, 'settledAmount'],
    [DURATION, 'settledAmount'],
  ] as const) {
    assert.equal(accountOf(accounting, unit)[field], accountOf(cancelBaseline, unit)[field])
  }
  assert.equal(accounting.ledgerEntries.filter((entry) => entry.kind === 'release').length, 0)
  assert.equal(accounting.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  const cancelledEvents = await frameEvents(h, sc, cancelLost.jobId)
  assert.ok(
    cancelledEvents.some(
      (event) => event.type === 'task.lookup_deferred' && event.payload.cause === 'cancel_requested',
    ),
  )
  assert.ok(!cancelledEvents.some((event) => event.type === 'task.cancelled'))
  assert.ok(!cancelledEvents.some((event) => event.type === 'task.budget_released'))
}

test('404 与超时按有限退避保留待核对，不因超时另发新单，权威 204 后同键补交', async () => {
  const sc = await h.scenario('cy')
  const lost = await dispatchWithoutPersist(h, sc, 'backoff-404')
  const first = await assertBackoffFirstTwo(h, sc, lost, 'backoff-404')
  await assertBackoffExhausted(h, sc, lost, first, 'backoff-404')
  await assertBackoffRecovered(h, sc, lost, 'backoff-404')
  await assertTimeoutPath(h, sc)
})

test('提交不明后的204不提前终态：授权续签可同键派发，取消保留预留待核对', async () => {
  const sc = await h.scenario('jm')
  await u.configure(sc, {
    model: MODEL,
    taskKind: 'clip_frame',
    limits: { fee: 10_000, duration: 10_000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const lost = await dispatchWithoutPersist(h, sc, 'auth-204')
  await waitForIso(lost.outbox[0]!.nextAttemptAt!)
  await assertAuthBlockedAndRenewed(h, sc, lost)
  await assertRenewalAfterAccepted(h, sc, lost)
  await assertCancel204(h, sc, u)
})

test('执行查询 404/503 有限退避后保留待核对，恢复后同步且不重复提交', async () => {
  const sc = await h.scenario('ic')
  const job = jobOfBody(await createFrameJob(h, sc, frameBody('execution-backoff')), 201).job
  h.simulator.failNextGet('404')
  const acceptedWithUnknown = jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
  assert.equal(acceptedWithUnknown.status, 'awaiting_verification')
  assert.equal(errorOf(acceptedWithUnknown).code, 'LOOKUP_NOT_FOUND')
  assert.equal(errorOf(acceptedWithUnknown).retryable, true)
  assert.equal(errorOf(acceptedWithUnknown).lookupVia, 'execution')
  assert.ok(acceptedWithUnknown.executionId)
  assert.equal(acceptedWithUnknown.reconciliation.platformExecution, 'recorded')
  assert.equal(h.simulator.submissionsFor('execution-backoff').length, 1)
  const getsBefore = getRequests()
  const early = jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
  assert.equal(early.status, 'awaiting_verification')
  assert.equal(getRequests(), getsBefore)
  const events = await frameEvents(h, sc, job.jobId)
  const execReview = events.find(
    (event) => event.type === 'task.review_required' && event.payload.reason === 'execution_get_404',
  )
  assert.ok(execReview)
  assert.equal(execReview?.payload.autoResubmit, false)

  await waitForIso(String(errorOf(acceptedWithUnknown).nextLookupAt))
  h.simulator.failNextGet('503')
  const second = jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
  assert.equal(second.status, 'awaiting_verification')
  assert.equal(errorOf(second).code, 'LOOKUP_UNAVAILABLE')
  assert.equal(errorOf(second).lookupAttempts, 2)
  await waitForIso(String(errorOf(second).nextLookupAt))
  const recovered = jobOf(await reconcileFrameJob(h, sc, job.jobId), 200)
  assert.equal(recovered.status, 'accepted')
  assert.equal(recovered.executionId, acceptedWithUnknown.executionId)
  assert.equal(recovered.error, null)
  assert.equal(h.simulator.submissionsFor('execution-backoff').length, 1)
  assert.equal(executionsForKey('execution-backoff').length, 1)
})

import assert from 'node:assert/strict'
import { deferred } from './worker-platform-proxy.mts'
import { createApiClient } from './identity-http-client.mts'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import {
  assetsPath,
  client,
  codeOf,
  configure,
  createJob,
  eventsOf,
  futureIso,
  get,
  harness,
  jobBody,
  post,
  reservationsOf,
  sourceOf,
  waitTerminal,
} from './frame-studio-http-helpers.mts'
import { addStudioMember } from './frame-studio-auth-helpers.mts'
import { getJob } from './frame-studio-http-cancel-helpers.mts'
import { waitForIso } from './frame-jobs-http.mts'
import { waitFor } from './worker-process.mts'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function postJson(sc: StudioScenario, path: string, body: unknown, cookie = sc.group.account.cookie) {
  return createApiClient(harness().base).request(path, { method: 'POST', cookie, body })
}

async function reconcile(sc: StudioScenario, jobId: string): Promise<Record<string, unknown>> {
  const response = await post(sc, `${harness().jobPath(sc)}/${jobId}/reconcile`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { job: Record<string, unknown> }).job
}

async function postAuthorization(sc: StudioScenario, jobId: string, body: unknown) {
  return postJson(sc, `${harness().jobPath(sc)}/${jobId}/authorization`, body)
}

async function prepareFrameRenewal(intentKey: string, ttlMs: number) {
  const sc = await harness().scenario(intentKey)
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const authorizationExpiresAt = futureIso(ttlMs)
  const body = jobBody(intentKey, uploaded, 0, 12498, {
    source: sourceOf(uploaded, { authorizationExpiresAt }),
  })
  const created = await createJob(sc, body)
  assert.equal(created.status, 201, created.text)
  const { jobId } = (created.body as { job: { jobId: string } }).job
  return { sc, jobId, authorizationExpiresAt }
}

export async function renewUnknownAfterExpiry() {
  const key = 'r7-frame-expired-after-lost'
  const { sc, jobId, authorizationExpiresAt } = await prepareFrameRenewal(key, 2_000)
  const { platform } = harness()
  platform.dropNextSubmit()
  assert.equal((await reconcile(sc, jobId)).status, 'dispatching')
  await waitForIso(authorizationExpiresAt)
  const renewedExpiry = futureIso()
  const renewed = await postAuthorization(sc, jobId, { authorizationExpiresAt: renewedExpiry })
  assert.equal(renewed.status, 200, renewed.text)
  assert.ok(platform.lookupKeys.includes(key))
  assert.equal(platform.submittedKeys.filter((k) => k === key).length, 1)
  const resumed = await reconcile(sc, jobId)
  assert.ok(typeof resumed.executionId === 'string')
  assert.equal((resumed.source as Record<string, unknown>).authorizationExpiresAt, renewedExpiry)
  assert.equal(platform.submittedKeys.filter((k) => k === key).length, 2)
  assert.equal(platform.executions.get(resumed.executionId)?.idempotencyKey, key)
  assert.equal((await waitTerminal(sc, jobId)).status, 'succeeded')
}

export async function renewWhileWorkerSubmitting() {
  const key = 'r6-worker-renew-inflight'
  const { sc, jobId } = await prepareFrameRenewal(key, 300_000)
  const { platform } = harness()
  const entered = deferred()
  const held = deferred()
  platform.holdNextSubmit(() => {
    entered.resolve()
    return held.promise
  })
  const worker = await harness().startWorker()
  try {
    await entered.promise
    const renewed = await postAuthorization(sc, jobId, { authorizationExpiresAt: futureIso() })
    assert.equal(renewed.status, 409, renewed.text)
    assert.equal(codeOf(renewed), 'AUTHORIZATION_CONFLICT')
    assert.ok(platform.lookupKeys.includes(key))
    held.resolve()
    await waitFor(async () => (await getJob(sc, jobId)).executionId || undefined, {
      label: 'Worker 原提交回执恢复',
    })
    assert.equal(platform.submittedKeys.filter((k) => k === key).length, 1)
  } finally {
    held.resolve()
    await harness().stopWorker(worker)
  }
}

async function assertInvalidRenewRequests(sc: StudioScenario, jobId: string): Promise<void> {
  const past = await postAuthorization(sc, jobId, {
    authorizationExpiresAt: new Date(Date.now() - 1000).toISOString(),
  })
  assert.equal(past.status, 409, past.text)
  assert.equal(codeOf(past), 'SOURCE_AUTHORIZATION_INVALID')
  const tampered = await postAuthorization(sc, jobId, {
    authorizationExpiresAt: futureIso(),
    actorId: 'forged-actor',
  })
  assert.equal(tampered.status, 400, tampered.text)
  assert.equal(codeOf(tampered), 'INVALID_INPUT')
}

async function assertTerminalRenewRejected(sc: StudioScenario, jobId: string, fresh: string): Promise<void> {
  const terminalRenew = await postAuthorization(sc, jobId, { authorizationExpiresAt: futureIso(900_000) })
  assert.equal(terminalRenew.status, 409, terminalRenew.text)
  assert.equal(codeOf(terminalRenew), 'TASK_ALREADY_TERMINAL')
  const after = await get(sc, `${harness().jobPath(sc)}/${jobId}`)
  const afterJob = (after.body as { job: Record<string, unknown> }).job
  assert.equal((afterJob.source as Record<string, unknown>).authorizationExpiresAt, fresh)
}

async function localRenewalFlow(): Promise<void> {
  const sc = await harness().scenario('renew-local')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const executedBefore = harness().platform.executions.size
  const body = jobBody('renew-local-job', uploaded, 0, 12498, {
    source: sourceOf(uploaded, { authorizationExpiresAt: futureIso(250) }),
  })
  const created = await createJob(sc, body)
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  await delay(300)
  const blocked = await reconcile(sc, jobId)
  assert.equal(blocked.status, 'authorization_blocked', JSON.stringify(blocked))
  assert.equal((blocked.error as Record<string, unknown>).code, 'AUTHORIZATION_EXPIRED')
  assert.equal(harness().platform.executions.size, executedBefore)
  await assertInvalidRenewRequests(sc, jobId)

  const fresh = futureIso(600_000)
  const renewed = await postAuthorization(sc, jobId, { authorizationExpiresAt: fresh })
  assert.equal(renewed.status, 200, renewed.text)
  const renewedJob = (renewed.body as { job: Record<string, unknown> }).job
  assert.equal(renewedJob.jobId, jobId)
  assert.equal(renewedJob.intentKey, 'renew-local-job')
  assert.equal(renewedJob.status, 'ready')
  assert.equal((renewedJob.source as Record<string, unknown>).authorizationState, 'active')
  assert.equal((renewedJob.source as Record<string, unknown>).authorizationExpiresAt, fresh)
  assert.equal(harness().platform.executions.size, executedBefore)
  const events = await eventsOf(sc, jobId)
  assert.ok(
    events.some(
      (event) =>
        event.type === 'task.authorization_renewed' &&
        event.payload.authorizationExpiresAt === fresh &&
        event.payload.sameIntentKey === true,
    ),
  )

  const done = await waitTerminal(sc, jobId)
  assert.equal(done.status, 'succeeded', JSON.stringify(done))
  assert.equal(harness().platform.executions.size, executedBefore + 1)
  const executions = [...harness().platform.executions.values()].filter(
    (entry) => entry.idempotencyKey === 'renew-local-job',
  )
  assert.equal(executions.length, 1)
  assert.equal(executions[0]!.executionId, done.executionId)
  await assertTerminalRenewRejected(sc, jobId, fresh)
}

async function inflightRenewalFlow(): Promise<void> {
  const sc = await harness().scenario('renew-inflight')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  harness().platform.setExecutionDelay(700)
  const created = await createJob(sc, jobBody('renew-inflight-job', uploaded, 1, 12501))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const accepted = await reconcile(sc, jobId)
  const executionId = String(accepted.executionId)
  assert.ok(executionId && executionId !== 'null', JSON.stringify(accepted))
  const executionsBefore = harness().platform.executions.size
  const beforeGrantUrl = harness().platform.executions.get(executionId)!.request.transfer.writeGrant.url
  const newExpiry = new Date(Date.now() + 900_000).toISOString()
  const renewed = await postJson(sc, `${harness().jobPath(sc)}/${jobId}/authorization`, {
    authorizationExpiresAt: newExpiry,
  })
  assert.equal(renewed.status, 200, renewed.text)
  const job = (renewed.body as { job: Record<string, unknown> }).job
  assert.equal(job.executionId, executionId)
  assert.equal((job.source as Record<string, unknown>).authorizationExpiresAt, newExpiry)
  assert.equal(harness().platform.executions.size, executionsBefore)
  const execution = harness().platform.executions.get(executionId)!
  const grantExpiry = Date.parse(execution.request.transfer.writeGrant.expiresAt)
  assert.ok(grantExpiry > Date.now(), '续签应签发未过期的平台写授权')
  assert.ok(grantExpiry <= Date.parse(newExpiry), '平台写授权有效期不得超过业务授权到期')
  assert.notEqual(execution.request.transfer.writeGrant.url, beforeGrantUrl, '续签应重新签发平台写授权')
  assert.equal(
    [...harness().platform.executions.values()].filter(
      (entry) => entry.idempotencyKey === 'renew-inflight-job',
    ).length,
    1,
  )
  const events = await eventsOf(sc, jobId)
  assert.ok(events.some((event) => event.type === 'task.authorization_renewed'))
  const done = await waitTerminal(sc, jobId)
  harness().platform.setExecutionDelay(0)
  assert.equal(done.status, 'succeeded', JSON.stringify(done))
  assert.equal(done.executionId, executionId)
  assert.equal(
    [...harness().platform.executions.values()].filter(
      (entry) => entry.idempotencyKey === 'renew-inflight-job',
    ).length,
    1,
  )
}

async function failedGrantJob(label: string, intentKey: string) {
  const sc = await harness().scenario(label)
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  harness().platform.queueExecutionFault({ code: 'GRANT_EXPIRED', retryable: false })
  const created = await createJob(sc, jobBody(intentKey, uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const oldJobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const failed = await waitTerminal(sc, oldJobId)
  assert.equal(failed.status, 'failed', JSON.stringify(failed))
  assert.equal((failed.error as Record<string, unknown>).code, 'GRANT_EXPIRED')
  assert.equal((failed.error as Record<string, unknown>).retryable, false)
  assert.equal(failed.output, null)
  assert.ok(reservationsOf(failed).every((entry) => entry.status === 'released'))
  const executionsAfterFail = harness().platform.executions.size
  const oldEventsBefore = await eventsOf(sc, oldJobId)
  const reconciledAgain = await reconcile(sc, oldJobId)
  assert.equal(reconciledAgain.status, 'failed')
  assert.equal(harness().platform.executions.size, executionsAfterFail)
  const startsBefore = oldEventsBefore.filter((event) => event.type === 'task.dispatch_started').length
  const startsAfter = (await eventsOf(sc, oldJobId)).filter(
    (event) => event.type === 'task.dispatch_started',
  ).length
  assert.equal(startsAfter, startsBefore)
  return { sc, oldJobId, failed, executionsAfterFail }
}

async function assertMemberRetryForbidden(sc: StudioScenario, oldJobId: string): Promise<void> {
  const member = await addStudioMember(harness(), sc, `retry-member-${Date.now()}@example.test`)
  const memberRetry = await postJson(
    sc,
    `${harness().jobPath(sc)}/${oldJobId}/retry`,
    { intentKey: `retry-member-${Date.now()}`, authorizationExpiresAt: futureIso() },
    member.cookie,
  )
  assert.equal(memberRetry.status, 403, memberRetry.text)
  assert.equal(codeOf(memberRetry), 'TASK_ACTION_FORBIDDEN')
  const jobsAfterMember = await get(sc, harness().jobPath(sc))
  assert.equal((jobsAfterMember.body as { jobs: unknown[] }).jobs.length, 1)
}

async function createValidRetry(sc: StudioScenario, oldJobId: string) {
  const fresh = futureIso(600_000)
  const retryKey = `retry-valid-${Date.now()}`
  const retried = await postJson(sc, `${harness().jobPath(sc)}/${oldJobId}/retry`, {
    intentKey: retryKey,
    authorizationExpiresAt: fresh,
  })
  assert.equal(retried.status, 201, retried.text)
  const newJob = (retried.body as { job: Record<string, unknown> }).job
  const newJobId = String(newJob.jobId)
  assert.notEqual(newJobId, oldJobId)
  assert.equal(newJob.intentKey, retryKey)
  assert.equal(newJob.status, 'ready')
  assert.equal((newJob.source as Record<string, unknown>).authorizationExpiresAt, fresh)
  assert.equal((newJob.source as Record<string, unknown>).authorizationState, 'active')
  assert.equal(newJob.output, null)
  return { newJobId, fresh }
}

async function assertOldJobPreserved(
  sc: StudioScenario,
  oldJobId: string,
  newJobId: string,
  failed: Record<string, unknown>,
): Promise<void> {
  const oldAfterRetry = (await get(sc, `${harness().jobPath(sc)}/${oldJobId}`)).body as {
    job: Record<string, unknown>
  }
  assert.equal(oldAfterRetry.job.status, 'failed')
  assert.equal((oldAfterRetry.job.error as Record<string, unknown>).code, 'GRANT_EXPIRED')
  assert.equal(oldAfterRetry.job.output, null)
  assert.equal(oldAfterRetry.job.executionId, failed.executionId)
  assert.equal(oldAfterRetry.job.terminalAt, failed.terminalAt)
  const oldEventsAfter = await eventsOf(sc, oldJobId)
  assert.ok(
    oldEventsAfter.some(
      (event) =>
        event.type === 'frame.manual_retry_requested' &&
        event.payload.newJobId === newJobId &&
        event.payload.previousJobId === oldJobId &&
        event.payload.oldOutputPreserved === false,
    ),
  )
}

async function failedRetryFlow(): Promise<void> {
  const { sc, oldJobId, failed, executionsAfterFail } = await failedGrantJob('renew-retry', 'retry-old-job')
  await assertMemberRetryForbidden(sc, oldJobId)
  const pastRetry = await postJson(sc, `${harness().jobPath(sc)}/${oldJobId}/retry`, {
    intentKey: `retry-past-${Date.now()}`,
    authorizationExpiresAt: new Date(Date.now() - 1000).toISOString(),
  })
  assert.equal(pastRetry.status, 409, pastRetry.text)
  assert.equal(codeOf(pastRetry), 'SOURCE_AUTHORIZATION_INVALID')
  const { newJobId } = await createValidRetry(sc, oldJobId)
  await assertOldJobPreserved(sc, oldJobId, newJobId, failed)
  const notFailed = await postJson(sc, `${harness().jobPath(sc)}/${newJobId}/retry`, {
    intentKey: `retry-not-failed-${Date.now()}`,
    authorizationExpiresAt: futureIso(),
  })
  assert.equal(notFailed.status, 409, notFailed.text)
  assert.equal(codeOf(notFailed), 'TASK_NOT_FAILED')
  const finished = await waitTerminal(sc, newJobId)
  assert.equal(finished.status, 'succeeded', JSON.stringify(finished))
  assert.ok(finished.output)
  const oldFinal = (await get(sc, `${harness().jobPath(sc)}/${oldJobId}`)).body as {
    job: Record<string, unknown>
  }
  assert.equal(oldFinal.job.status, 'failed')
  assert.equal(oldFinal.job.output, null)
  assert.equal(harness().platform.executions.size, executionsAfterFail + 1)
}

async function revokedSourceRetryFlow(): Promise<void> {
  const sc = await harness().scenario('renew-retry-revoked')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  harness().platform.queueExecutionFault({ code: 'GRANT_EXPIRED', retryable: false })
  const created = await createJob(sc, jobBody('retry-revoked-source', uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const failed = await waitTerminal(sc, jobId)
  assert.equal(failed.status, 'failed')
  const removed = await client().request(
    `${assetsPath(sc)}/${uploaded.assetId}/references/${uploaded.reference.id}`,
    { method: 'DELETE', cookie: sc.group.account.cookie },
  )
  assert.ok(removed.status >= 200 && removed.status < 300, removed.text)
  const before = harness().platform.executions.size
  const retried = await postJson(sc, `${harness().jobPath(sc)}/${jobId}/retry`, {
    intentKey: `retry-source-gone-${Date.now()}`,
    authorizationExpiresAt: futureIso(),
  })
  assert.equal(retried.status, 409, retried.text)
  assert.ok(['SOURCE_NOT_READY', 'SOURCE_AUTHORIZATION_INVALID'].includes(codeOf(retried)), retried.text)
  assert.equal(harness().platform.executions.size, before)
  const jobs = await get(sc, harness().jobPath(sc))
  assert.equal((jobs.body as { jobs: unknown[] }).jobs.length, 1)
}

export async function runRenewHttpFlow(): Promise<void> {
  await localRenewalFlow()
  await inflightRenewalFlow()
  await failedRetryFlow()
  await revokedSourceRetryFlow()
}

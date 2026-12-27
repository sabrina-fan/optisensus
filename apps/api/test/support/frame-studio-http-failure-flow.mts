import assert from 'node:assert/strict'
import type { StudioScenario, UploadedVideo } from './frame-studio-http-harness.mts'
import { accountOf } from './usage-http-harness.mts'
import {
  DURATION,
  FEE,
  assetsPath,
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
  waitForStudioExpiry,
  usage,
  waitTerminal,
} from './frame-studio-http-helpers.mts'

async function assertRejectedMutation(
  sc: StudioScenario,
  uploaded: UploadedVideo,
  mutation: string,
  expectedCode: string,
): Promise<void> {
  harness().platform.setOutputMutation(mutation as never)
  const intentKey = `reject-${mutation}`
  const created = await createJob(sc, jobBody(intentKey, uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const job = await waitTerminal(sc, jobId)
  assert.equal(job.status, 'failed', `${mutation}: ${JSON.stringify(job)}`)
  assert.equal((job.error as Record<string, unknown>).code, expectedCode, mutation)
  assert.equal((job.error as Record<string, unknown>).retryable, false)
  assert.equal(job.output, null)
  assert.equal((job.reconciliation as Record<string, unknown>).registration, 'not_executed')
  assert.equal((job.reconciliation as Record<string, unknown>).settlement, 'released')
  const reservations = reservationsOf(job)
  assert.equal(reservations.length, 2)
  assert.ok(reservations.every((entry) => entry.status === 'released' && entry.settledAmount === 0))
  const events = await eventsOf(sc, jobId)
  const rejected = events.filter((event) => event.type === 'frame.output_rejected')
  assert.equal(rejected.length, 1, mutation)
  assert.equal(rejected[0]!.payload.code, expectedCode)
  assert.ok(
    typeof rejected[0]!.payload.message === 'string' && String(rejected[0]!.payload.message).length > 0,
  )
  assert.ok(!events.some((event) => event.type === 'frame.output_verified'))
  assert.ok(!events.some((event) => event.type === 'frame.output_registered'))
  assert.ok(!events.some((event) => event.type === 'task.budget_settled'))
  const terminal = events.find((event) => event.type === 'task.terminal')
  assert.ok(terminal)
  assert.equal(terminal.payload.status, 'failed')
  const summary = await usage().summary(sc, `?taskId=${jobId}`)
  assert.equal(accountOf(summary, FEE).settledAmount, 0)
  assert.equal(accountOf(summary, DURATION).settledAmount, 0)
  assert.ok(summary.ledgerEntries.every((entry) => entry.kind !== 'settle'))
  const previewLink = await post(sc, `${harness().jobPath(sc)}/${jobId}/preview-links`)
  assert.equal(previewLink.status, 404, previewLink.text)
  assert.equal(codeOf(previewLink), 'FRAME_JOB_NOT_FOUND')
}

async function assertAllMutationRejections(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  const mutationCases: [string, string][] = [
    ['wrong_frame', 'WRONG_FRAME'],
    ['wrong_source', 'WRONG_SOURCE'],
    ['unproven_actual', 'ACTUAL_PTS_UNPROVEN'],
    ['wrong_sha', 'DIGEST_MISMATCH'],
    ['wrong_size', 'SIZE_MISMATCH'],
    ['wrong_dims', 'DIMENSIONS_MISMATCH'],
    ['undecodable', 'OUTPUT_UNDECODABLE'],
    ['oversize', 'OUTPUT_OVERSIZE'],
    ['missing_output', 'OUTPUT_MISSING'],
    ['format_invalid', 'FORMAT_INVALID'],
  ]
  let createdCount = 0
  for (const [mutation, expectedCode] of mutationCases) {
    await assertRejectedMutation(sc, uploaded, mutation, expectedCode)
    createdCount += 1
  }
  assert.equal(createdCount, mutationCases.length)
  harness().platform.setOutputMutation('none')
}

async function assertExecutionFaultRejections(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  for (const fault of ['DISK_FULL', 'TIMEOUT']) {
    harness().platform.queueExecutionFault({ code: fault, retryable: false })
    const created = await createJob(sc, jobBody(`fault-${fault}`, uploaded, 0, 12498))
    assert.equal(created.status, 201, created.text)
    const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
    const job = await waitTerminal(sc, jobId)
    assert.equal(job.status, 'failed', `${fault}: ${JSON.stringify(job)}`)
    assert.equal((job.error as Record<string, unknown>).code, fault)
    assert.equal(job.output, null)
    assert.equal((job.reconciliation as Record<string, unknown>).settlement, 'released')
    assert.ok(reservationsOf(job).every((entry) => entry.status === 'released' && entry.settledAmount === 0))
    const events = await eventsOf(sc, jobId)
    assert.ok(!events.some((event) => event.type === 'frame.output_registered'))
    const summary = await usage().summary(sc, `?taskId=${jobId}`)
    assert.equal(accountOf(summary, FEE).settledAmount, 0)
    assert.ok(summary.ledgerEntries.every((entry) => entry.kind !== 'settle'))
  }
}

async function assertHoldAttemptFailure(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  harness().platform.assets.failNext('hold', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const holdJobCreated = await createJob(sc, jobBody('reject-hold-missing', uploaded, 0, 12498))
  assert.equal(holdJobCreated.status, 201, holdJobCreated.text)
  const holdJobId = String((holdJobCreated.body as { job: { jobId: string } }).job.jobId)
  const holdJob = await waitTerminal(sc, holdJobId)
  assert.equal(holdJob.status, 'failed', JSON.stringify(holdJob))
  assert.equal((holdJob.error as Record<string, unknown>).code, 'EVIDENCE_MISSING')
  assert.equal(holdJob.output, null)
  const holdEvents = await eventsOf(sc, holdJobId)
  const holdRejected = holdEvents.find((event) => event.type === 'frame.output_rejected')
  assert.ok(holdRejected)
  assert.equal((holdRejected.payload.detail as Record<string, unknown>).reason, 'hold_acquisition_failed')
  assert.ok(reservationsOf(holdJob).every((entry) => entry.status === 'released'))
}

async function assertExpiredAttemptFailure(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  const intentKey = 'reject-expired-attempt'
  const created = await createJob(sc, jobBody(intentKey, uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const { jobId } = (created.body as { job: { jobId: string } }).job
  const path = `${harness().jobPath(sc)}/${jobId}`
  const { platform } = harness()
  const release = platform.holdExecution(intentKey)
  let executionId: string
  try {
    // 本组由 reconcile 派发。先确认已受理，再让这次执行的授权在回执前过期。
    const accepted = await post(sc, path + '/reconcile')
    assert.equal(accepted.status, 200)
    executionId = (accepted.body as { job: { executionId: string } }).job.executionId
    assert.equal(platform.executions.get(executionId)?.idempotencyKey, intentKey)
    const authorizationExpiresAt = futureIso(350)
    const updated = await post(sc, path + '/authorization', { authorizationExpiresAt })
    assert.equal(updated.status, 200)
    const { job } = updated.body as {
      job: { executionId: string; source: { authorizationExpiresAt: string } }
    }
    assert.equal(job.executionId, executionId)
    assert.equal(job.source.authorizationExpiresAt, authorizationExpiresAt)
    await waitForStudioExpiry(authorizationExpiresAt)
  } finally {
    release()
  }
  const expiredJob = await waitTerminal(sc, jobId)
  assert.equal(expiredJob.executionId, executionId)
  assert.equal(platform.executions.get(executionId)?.status, 'succeeded')
  assert.equal(expiredJob.status, 'failed', JSON.stringify(expiredJob))
  assert.equal((expiredJob.error as Record<string, unknown>).code, 'ATTEMPT_EXPIRED')
  assert.equal(expiredJob.output, null)
  assert.equal(platform.submittedKeys.filter((key) => key === intentKey).length, 1)
  const reservations = reservationsOf(expiredJob)
  assert.equal(reservations.length, 2)
  assert.ok(reservations.every((entry) => entry.status === 'released' && entry.settledAmount === 0))
  assert.ok(!(await eventsOf(sc, jobId)).some((event) => event.type === 'frame.output_registered'))
}

async function assertFailureSummary(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  const versionId = uploaded.version.versionId
  const assetsList = await get(sc, assetsPath(sc))
  assert.equal(assetsList.status, 200)
  const assets = (assetsList.body as { assets: { id: string; category: string; purpose: string }[] }).assets
  assert.equal(assets.length, 1)
  assert.equal(assets[0]!.category, 'video')
  assert.equal(assets[0]!.purpose, 'source')
  const totalSummary = await usage().summary(sc)
  const settledFee = accountOf(totalSummary, FEE).settledAmount
  const settledDuration = accountOf(totalSummary, DURATION).settledAmount
  assert.equal(settledFee, 0)
  assert.equal(settledDuration, 0)
  assert.equal(totalSummary.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  assert.equal(versionId, uploaded.version.versionId)
}

export async function runFailureHttpFlow(): Promise<void> {
  const sc = await harness().scenario('failures')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  await assertAllMutationRejections(sc, uploaded)
  await assertExecutionFaultRejections(sc, uploaded)
  await assertHoldAttemptFailure(sc, uploaded)
  await assertExpiredAttemptFailure(sc, uploaded)
  await assertFailureSummary(sc, uploaded)
}

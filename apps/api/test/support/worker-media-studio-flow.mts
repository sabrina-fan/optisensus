import assert from 'node:assert/strict'
import {
  configure,
  createJob,
  eventsOf,
  get,
  harness,
  jobBody,
  post,
  reservationsOf,
  usage,
} from './frame-studio-http-helpers.mts'
import type { StudioScenario, UploadedVideo } from './frame-studio-http-harness.mts'
import { accountOf } from './usage-http-harness.mts'
import { waitFor } from './worker-process.mts'

type Job = Record<string, unknown>

async function getStudioJob(sc: StudioScenario, jobId: string): Promise<Job> {
  const response = await get(sc, `${harness().jobPath(sc)}/${jobId}`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { job: Job }).job
}

async function waitStudioJob(
  sc: StudioScenario,
  jobId: string,
  predicate: (job: Job) => boolean,
  label: string,
): Promise<Job> {
  return waitFor(
    async () => {
      const job = await getStudioJob(sc, jobId)
      return predicate(job) ? job : undefined
    },
    { label, timeoutMs: 30_000 },
  )
}

async function createStudioJob(
  sc: StudioScenario,
  intentKey: string,
  uploaded: UploadedVideo,
  index: number,
  pointPts: number,
): Promise<string> {
  const created = await createJob(sc, jobBody(intentKey, uploaded, index, pointPts))
  assert.equal(created.status, 201, created.text)
  return String((created.body as { job: { jobId: string } }).job.jobId)
}

function assertVerifiedOutput(job: Job): Record<string, unknown> {
  const output = job.output as Record<string, unknown>
  const verification = output.verification as Record<string, unknown>
  assert.equal(verification.verified, true)
  assert.equal(verification.format, 'jpeg')
  assert.equal(verification.width, 1280)
  assert.equal(verification.height, 720)
  assert.equal(verification.savedSeconds, '0.042')
  assert.equal(verification.sha256, output.sha256)
  const registration = output.registration as Record<string, unknown>
  assert.equal(registration.registered, true)
  assert.equal(registration.category, 'image')
  assert.equal(registration.purpose, 'output')
  assert.equal(registration.platformVersionId, output.objectVersion)
  assert.match(String(registration.assetId), /^ast_tsk_/u)
  return output
}

async function assertStudioSuccessEvents(sc: StudioScenario, jobId: string, job: Job): Promise<void> {
  const events = await eventsOf(sc, jobId)
  assert.equal(events.filter((event) => event.type === 'frame.output_verified').length, 1)
  assert.equal(events.filter((event) => event.type === 'frame.output_registered').length, 1)
  assert.equal(events.filter((event) => event.type === 'frame.output_rejected').length, 0)
  assert.equal(events.filter((event) => event.type === 'task.terminal').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.budget_settled').length, 1)
  assert.ok(events.some((event) => event.type === 'task.terminal' && event.payload.status === 'succeeded'))
  const uploads = harness().platform.uploads.filter((entry) => entry.executionId === job.executionId)
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0]!.versionId, (job.output as Record<string, unknown>).objectVersion)
  const summary = await usage().summary(sc, `?taskId=${jobId}`)
  assert.equal(accountOf(summary, 'provider_fee_micros').settledAmount, 360)
  assert.equal(accountOf(summary, 'compute_ms').settledAmount, 1200)
  assert.equal(summary.reservations.length, 2)
  assert.ok(summary.reservations.every((entry) => entry.status === 'settled'))
  assert.equal(summary.ledgerEntries.length, 4)
}

async function assertStudioSuccess(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  const jobId = await createStudioJob(sc, 'worker-media-frame-1', uploaded, 0, 12498)
  const job = await waitStudioJob(
    sc,
    jobId,
    (value) =>
      value.status === 'succeeded' &&
      (value.reconciliation as Record<string, unknown>).settlement === 'settled',
    'Worker 取帧终态',
  )
  assert.equal(job.status, 'succeeded', JSON.stringify(job))
  assert.equal(job.progress, 100)
  assert.equal(job.attempts, 1)
  assert.ok(job.executionId)
  const reconciliation = job.reconciliation as Record<string, unknown>
  assert.equal(reconciliation.registration, 'recorded')
  assert.equal(reconciliation.settlement, 'settled')
  assertVerifiedOutput(job)
  await assertStudioSuccessEvents(sc, jobId, job)
}

async function assertStudioRejectionEvents(sc: StudioScenario, rejectedId: string): Promise<void> {
  const events = await eventsOf(sc, rejectedId)
  assert.equal(events.filter((event) => event.type === 'frame.output_rejected').length, 1)
  assert.equal(
    events.find((event) => event.type === 'frame.output_rejected')?.payload.code,
    'DIMENSIONS_MISMATCH',
  )
  assert.equal(
    events.some((event) => event.type === 'frame.output_verified'),
    false,
  )
  assert.equal(
    events.some((event) => event.type === 'frame.output_registered'),
    false,
  )
  assert.equal(
    events.some((event) => event.type === 'task.budget_settled'),
    false,
  )
}

async function assertStudioRejection(sc: StudioScenario, uploaded: UploadedVideo): Promise<void> {
  const baseline = await usage().summary(sc)
  harness().platform.setOutputMutation('wrong_dims')
  const rejectedId = await createStudioJob(sc, 'worker-media-reject-1', uploaded, 1, 12501)
  const rejected = await waitStudioJob(
    sc,
    rejectedId,
    (value) =>
      value.status === 'failed' &&
      (value.reconciliation as Record<string, unknown>).settlement === 'released',
    'Worker 拒绝异常输出',
  )
  assert.equal(rejected.status, 'failed', JSON.stringify(rejected))
  assert.equal((rejected.error as Record<string, unknown>).code, 'DIMENSIONS_MISMATCH')
  assert.equal((rejected.error as Record<string, unknown>).retryable, false)
  assert.equal(rejected.output, null)
  const reconciliation = rejected.reconciliation as Record<string, unknown>
  assert.equal(reconciliation.registration, 'not_executed')
  assert.equal(reconciliation.settlement, 'released')
  assert.ok(
    reservationsOf(rejected).every((entry) => entry.status === 'released' && entry.settledAmount === 0),
  )
  await assertStudioRejectionEvents(sc, rejectedId)
  const rejectedSummary = await usage().summary(sc, `?taskId=${rejectedId}`)
  assert.equal(
    accountOf(rejectedSummary, 'provider_fee_micros').settledAmount,
    accountOf(baseline, 'provider_fee_micros').settledAmount,
  )
  assert.equal(
    rejectedSummary.ledgerEntries.some((entry) => entry.kind === 'settle'),
    false,
  )
}

export async function runStudioFrameWorkerFlow(): Promise<void> {
  const sc = await harness().scenario('worker-media')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const worker = await harness().startWorker()
  try {
    await assertStudioSuccess(sc, uploaded)
    await assertStudioRejection(sc, uploaded)
  } finally {
    await harness().stopWorker(worker)
  }
}

async function assertStudioCancelEvents(sc: StudioScenario, jobId: string): Promise<void> {
  await waitFor(
    async () => {
      const events = await eventsOf(sc, jobId)
      return events.some((event) => event.type === 'frame.cleanup_recorded') ? true : undefined
    },
    { label: '取消清理清单', timeoutMs: 10_000 },
  )
  const events = await eventsOf(sc, jobId)
  assert.ok(events.some((event) => event.type === 'task.cancel_accepted'))
  assert.ok(events.some((event) => event.type === 'task.budget_released'))
  assert.ok(events.some((event) => event.type === 'task.terminal' && event.payload.status === 'cancelled'))
  assert.equal(
    events.some((event) => event.type === 'frame.output_registered'),
    false,
  )
}

export async function runStudioCancelWorkerFlow(): Promise<void> {
  const sc = await harness().scenario('worker-media-cancel')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const worker = await harness().startWorker()
  try {
    harness().platform.setExecutionDelay(900)
    harness().platform.setCancelHold(true)
    const jobId = await createStudioJob(sc, 'worker-media-cancel-1', uploaded, 0, 12498)
    const accepted = await waitStudioJob(
      sc,
      jobId,
      (value) => typeof value.executionId === 'string' && value.executionId.length > 0,
      'Worker 提交取帧任务',
    )
    const executionId = accepted.executionId as string
    const cancelledRequest = await post(sc, `${harness().jobPath(sc)}/${jobId}/cancel`)
    assert.equal(cancelledRequest.status, 200, cancelledRequest.text)
    assert.equal((cancelledRequest.body as { job: Job }).job.cancelRequested, true)
    assert.equal(harness().platform.finishCancellation(executionId), true)
    const cancelled = await waitStudioJob(
      sc,
      jobId,
      (value) => value.status === 'cancelled',
      'Worker 完成取帧取消',
    )
    assert.equal(cancelled.cancelState, 'completed')
    assert.equal(cancelled.output, null)
    await assertStudioCancelEvents(sc, jobId)
    assert.ok(reservationsOf(cancelled).every((entry) => entry.status === 'released'))
    assert.equal(harness().platform.finishCancellation(executionId), false)
  } finally {
    harness().platform.setCancelHold(false)
    harness().platform.setExecutionDelay(0)
    await harness().stopWorker(worker)
  }
}

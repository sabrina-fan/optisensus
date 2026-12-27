import assert from 'node:assert/strict'
import { deferred } from './worker-platform-proxy.mts'
import {
  DURATION,
  FEE,
  configure,
  createJob,
  eventsOf,
  harness,
  jobBody,
  reservationsOf,
  sha256Hex,
  usage,
} from './frame-studio-http-helpers.mts'
import { createMinimalJpeg } from './frame-studio-image-fixtures.mts'
import { waitForIso } from './frame-jobs-http.mts'
import {
  accountView,
  assertLedgerZero,
  cancelJob,
  reconcile,
  solvePendingCancel,
} from './frame-studio-http-cancel-helpers.mts'
import { lateOutputCleanupFlow, terminalConflictFlow } from './frame-studio-http-cancel-late-flow.mts'

async function localCancelFlow(): Promise<void> {
  const sc = await harness().scenario('cancel-local')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const baseline = await usage().summary(sc)
  const executionsBefore = harness().platform.executions.size
  const created = await createJob(sc, jobBody('cancel-local-job', uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const cancelled = await cancelJob(sc, jobId)
  assert.equal(cancelled.status, 'cancelled', JSON.stringify(cancelled))
  assert.equal(cancelled.cancelRequested, true)
  assert.equal(cancelled.cancelState, 'completed')
  assert.equal(cancelled.output, null)
  assert.equal((cancelled.error as Record<string, unknown>).code, 'CANCELLED_BEFORE_DISPATCH')
  assert.equal((cancelled.error as Record<string, unknown>).retryable, false)
  assert.ok(reservationsOf(cancelled).every((entry) => entry.status === 'released'))
  assert.equal(harness().platform.executions.size, executionsBefore)
  const summary = await usage().summary(sc, `?taskId=${jobId}`)
  assertLedgerZero(summary)
  for (const [unit, field] of [
    [FEE, 'reserved'],
    [DURATION, 'reserved'],
    [FEE, 'settled'],
    [DURATION, 'settled'],
  ] as const) {
    assert.equal(accountView(summary, unit)[field], accountView(baseline, unit)[field])
  }
  const events = await eventsOf(sc, jobId)
  assert.ok(
    events.some(
      (event) => event.type === 'task.cancel_requested' && event.payload.stage === 'before_dispatch',
    ),
  )
  assert.ok(
    events.some((event) => event.type === 'task.cancelled' && event.payload.reason === 'before_dispatch'),
  )
  assert.ok(events.some((event) => event.type === 'frame.cleanup_recorded'))
  const cleanup = events.find((event) => event.type === 'frame.cleanup_recorded')!
  const entries = cleanup.payload.before as Record<string, unknown>[]
  const sourceEntry = entries.find((entry) => entry.objectVersion === uploaded.version.versionId)
  assert.ok(sourceEntry, JSON.stringify(cleanup.payload))
  assert.equal(sourceEntry.role, 'source_original')
  assert.equal(sourceEntry.decision, 'retain')
  assert.equal(sourceEntry.reason, 'source_original')
  const afterReconcile = await reconcile(sc, jobId)
  assert.equal(afterReconcile.status, 'cancelled')
  assert.equal(harness().platform.executions.size, executionsBefore)
  const again = await cancelJob(sc, jobId)
  assert.equal(again.status, 'cancelled')
  const eventsAgain = await eventsOf(sc, jobId)
  assert.ok(
    eventsAgain.some((event) => event.type === 'task.cancel_ignored' && event.payload.reason === 'terminal'),
  )
}

async function unknownAcceptanceCancelFlow(): Promise<void> {
  const sc = await harness().scenario('cancel-unknown')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const executionsBefore = harness().platform.executions.size
  const pendingSubmit = deferred()
  harness().platform.holdNextSubmit(() => pendingSubmit.promise, true)
  const created = await createJob(sc, jobBody('cancel-unknown-job', uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const lost = await reconcile(sc, jobId)
  assert.equal(lost.status, 'dispatching', JSON.stringify(lost))
  assert.equal(lost.executionId, null)
  try {
    const requested = await cancelJob(sc, jobId)
    assert.equal(requested.cancelRequested, true)
    await waitForIso((lost.error as { nextLookupAt: string }).nextLookupAt)
    const pending = await reconcile(sc, jobId)
    assert.equal(pending.status, 'dispatching')
    assert.equal(pending.cancelState, 'requested')
    assert.equal(harness().platform.executions.size, executionsBefore)
    assert.equal(reservationsOf(pending).length, 2)
    assert.ok(reservationsOf(pending).every((entry) => entry.status === 'reserved'))
    const events = await eventsOf(sc, jobId)
    assert.ok(events.some((e) => e.type === 'task.lookup_deferred' && e.payload.cause === 'cancel_requested'))
    assert.ok(!events.some((e) => e.type === 'task.cancelled' || e.type === 'task.budget_released'))
  } finally {
    pendingSubmit.resolve()
  }
  const cancelled = await solvePendingCancel(sc, jobId)
  assert.equal(cancelled.status, 'cancelled', JSON.stringify(cancelled))
  assert.equal(cancelled.cancelState, 'completed')
  assert.equal(harness().platform.executions.size, executionsBefore + 1)
  assert.ok(typeof cancelled.executionId === 'string')
  const execution = harness().platform.executions.get(cancelled.executionId)
  assert.equal(execution?.status, 'cancelled')
  assert.equal(execution.cancelRequested, true)
  assert.ok(reservationsOf(cancelled).every((entry) => entry.status === 'released'))
  const summary = await usage().summary(sc, `?taskId=${jobId}`)
  assertLedgerZero(summary)
  const events = await eventsOf(sc, jobId)
  assert.ok(events.some((e) => e.type === 'task.lookup_found'))
  assert.ok(events.some((e) => e.type === 'task.cancel_accepted'))
  assert.ok(!events.some((e) => e.type === 'task.lookup_not_accepted'))
  await reconcile(sc, jobId)
  assert.equal(harness().platform.submittedKeys.filter((key) => key === 'cancel-unknown-job').length, 1)
  assertLedgerZero(await usage().summary(sc, `?taskId=${jobId}`))
}

async function cancelAcceptedFlow(): Promise<void> {
  const sc = await harness().scenario('cancel-accepted')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const baseline = await usage().summary(sc)
  harness().platform.setExecutionDelay(900)
  harness().platform.setCancelHold(true)
  const created = await createJob(sc, jobBody('cancel-accepted-job', uploaded, 1, 12501))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const accepted = await reconcile(sc, jobId)
  const executionId = String(accepted.executionId)
  assert.ok(executionId && executionId !== 'null', JSON.stringify(accepted))
  const requested = await cancelJob(sc, jobId)
  assert.equal(requested.cancelRequested, true)
  assert.equal(requested.cancelState, 'accepted', JSON.stringify(requested))
  assert.equal(requested.status === 'cancelled' || requested.status === 'succeeded', false)
  assert.equal(requested.output, null)
  assert.ok(reservationsOf(requested).every((entry) => entry.status === 'reserved'))
  const eventsRequested = await eventsOf(sc, jobId)
  assert.ok(eventsRequested.some((event) => event.type === 'task.cancel_accepted'))
  assert.equal(harness().platform.finishCancellation(executionId), true)
  const cancelled = await reconcile(sc, jobId)
  harness().platform.setCancelHold(false)
  harness().platform.setExecutionDelay(0)
  assert.equal(cancelled.status, 'cancelled', JSON.stringify(cancelled))
  assert.equal(cancelled.cancelState, 'completed')
  assert.ok(reservationsOf(cancelled).every((entry) => entry.status === 'released'))
  const summary = await usage().summary(sc, `?taskId=${jobId}`)
  assertLedgerZero(summary)
  for (const [unit, field] of [
    [FEE, 'reserved'],
    [DURATION, 'reserved'],
    [FEE, 'settled'],
    [DURATION, 'settled'],
  ] as const) {
    assert.equal(accountView(summary, unit)[field], accountView(baseline, unit)[field])
  }
  const events = await eventsOf(sc, jobId)
  assert.ok(events.some((event) => event.type === 'task.budget_released'))
  const ignored = await cancelJob(sc, jobId)
  assert.equal(ignored.status, 'cancelled')
}

async function successFirstFlow(): Promise<void> {
  const sc = await harness().scenario('cancel-success-first')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  harness().platform.setExecutionDelay(600)
  harness().platform.setCancelHold(true)
  const created = await createJob(sc, jobBody('cancel-race-job', uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const accepted = await reconcile(sc, jobId)
  const executionId = String(accepted.executionId)
  const requested = await cancelJob(sc, jobId)
  assert.equal(requested.cancelRequested, true)
  assert.equal(requested.cancelState, 'accepted')
  const bytes = await createMinimalJpeg(1280, 720)
  const versionId = harness().platform.assets.seedUnregisteredVersion({
    ownerNamespace: sc.group.namespace,
    bytes,
    contentType: 'image/jpeg',
    fileName: 'cancel-race-output.jpg',
    retentionClass: 'result',
  })
  const output = {
    objectVersion: versionId,
    sha256: sha256Hex(bytes),
    byteSize: bytes.length,
    contentType: 'image/jpeg',
    width: 1280,
    height: 720,
    actual: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 300000 },
    sourceObjectVersion: uploaded.version.versionId,
  }
  harness().platform.completeWithOutput(executionId, output)
  const finished = await reconcile(sc, jobId)
  harness().platform.setCancelHold(false)
  harness().platform.setExecutionDelay(0)
  assert.equal(finished.status, 'succeeded', JSON.stringify(finished))
  assert.equal(finished.cancelRequested, true)
  assert.equal(finished.cancelState, 'superseded')
  assert.ok(finished.output)
  assert.ok(reservationsOf(finished).every((entry) => entry.status === 'settled'))
  const summary = await usage().summary(sc, `?taskId=${jobId}`)
  assert.equal(summary.ledgerEntries.filter((entry) => entry.kind === 'release').length, 0)
  assert.equal(summary.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 2)
  const events = await eventsOf(sc, jobId)
  assert.ok(events.some((event) => event.type === 'task.cancel_superseded'))
  assert.ok(events.some((event) => event.type === 'frame.output_registered'))
  const ignored = await cancelJob(sc, jobId)
  assert.equal(ignored.status, 'succeeded')
}

export async function runCancelHttpFlow(): Promise<void> {
  await localCancelFlow()
  await unknownAcceptanceCancelFlow()
  await cancelAcceptedFlow()
  await successFirstFlow()
  await terminalConflictFlow()
  await lateOutputCleanupFlow()
}

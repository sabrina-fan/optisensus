import assert from 'node:assert/strict'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import {
  DURATION,
  FEE,
  configure,
  createJob,
  eventsOf,
  harness,
  jobBody,
  reservationsOf,
  usage,
  waitTerminal,
} from './frame-studio-http-helpers.mts'
import type { SummaryView } from './usage-http-harness.mts'
import { accountView, cancelJob, getJob, reconcile } from './frame-studio-http-cancel-helpers.mts'

function injectConflict(executionId: string): void {
  const execution = harness().platform.executions.get(executionId)!
  execution.status = 'cancelled'
  execution.usageState = 'released'
  harness().platform.appendEvent(executionId, 'succeeded', { progress: 100 })
  harness().platform.appendEvent(executionId, 'failed', { error: { code: 'INJECTED', retryable: false } })
}

function assertConflictLedger(summary: SummaryView, baseline: SummaryView): void {
  assert.equal(summary.ledgerEntries.filter((entry) => entry.kind === 'release').length, 0)
  assert.equal(summary.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  assert.equal(accountView(summary, FEE).reserved, accountView(baseline, FEE).reserved + 300)
  assert.equal(accountView(summary, DURATION).reserved, accountView(baseline, DURATION).reserved + 1000)
  for (const unit of [FEE, DURATION]) {
    assert.equal(accountView(summary, unit).settled, accountView(baseline, unit).settled)
  }
}

function assertConflictEvents(events: { type: string; payload: Record<string, unknown> }[]): void {
  const conflicts = events.filter((event) => event.type === 'frame.terminal_conflict')
  assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0]!.payload.frozen, true)
  assert.equal(conflicts[0]!.payload.settlement, 'disputed')
  assert.deepEqual(conflicts[0]!.payload.statuses, ['cancelled', 'failed', 'succeeded'])
  for (const type of [
    'frame.output_verified',
    'frame.output_registered',
    'task.budget_released',
    'task.budget_settled',
  ]) {
    assert.equal(
      events.some((event) => event.type === type),
      false,
    )
  }
}

async function assertConflictStaysFrozen(sc: StudioScenario, jobId: string): Promise<void> {
  const again = await reconcile(sc, jobId)
  assert.equal(again.status, 'awaiting_verification')
  const conflicts = (await eventsOf(sc, jobId)).filter((event) => event.type === 'frame.terminal_conflict')
  assert.equal(conflicts.length, 1)
  const cancelAfter = await cancelJob(sc, jobId)
  assert.equal(cancelAfter.status, 'awaiting_verification')
  const eventsAfter = await eventsOf(sc, jobId)
  assert.ok(
    eventsAfter.some(
      (event) => event.type === 'task.cancel_ignored' && event.payload.reason === 'terminal_conflict',
    ),
  )
  assert.equal(
    eventsAfter.some((event) => event.type === 'task.cancelled'),
    false,
  )
  assert.ok(reservationsOf(cancelAfter).every((entry) => entry.status === 'reserved'))
}

export async function terminalConflictFlow(): Promise<void> {
  const sc = await harness().scenario('cancel-conflict')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const baseline = await usage().summary(sc)
  harness().platform.setExecutionDelay(500)
  const created = await createJob(sc, jobBody('conflict-job', uploaded, 0, 12498))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const accepted = await reconcile(sc, jobId)
  const executionId = String(accepted.executionId)
  injectConflict(executionId)
  const frozen = await reconcile(sc, jobId)
  harness().platform.setExecutionDelay(0)
  assert.equal(frozen.status, 'awaiting_verification', JSON.stringify(frozen))
  const error = frozen.error as Record<string, unknown>
  assert.equal(error.code, 'TERMINAL_CONFLICT')
  assert.equal(error.retryable, false)
  assert.equal(error.frozen, true)
  assert.equal(error.settlement, 'disputed')
  assert.equal(frozen.output, null)
  assert.ok(reservationsOf(frozen).every((entry) => entry.status === 'reserved'))
  assertConflictLedger(await usage().summary(sc, `?taskId=${jobId}`), baseline)
  assertConflictEvents(await eventsOf(sc, jobId))
  await assertConflictStaysFrozen(sc, jobId)
}

function seedLateObject(sc: StudioScenario): string {
  return harness().platform.assets.seedUnregisteredVersion({
    ownerNamespace: sc.group.namespace,
    bytes: Buffer.from('synthetic-late-unreferenced-temp'),
    contentType: 'image/jpeg',
    fileName: 'late-temp.jpg',
    retentionClass: 'temp',
  })
}

type StudioEvent = { readonly type: string; readonly payload: Record<string, unknown> }

function assertLateCleanup(
  events: readonly StudioEvent[],
  uploadedVersionId: string,
  registeredObject: string,
  lateVersion: string,
): void {
  for (const type of [
    'frame.output_verified',
    'frame.output_registered',
    'frame.preview_link_issued',
    'task.budget_settled',
  ]) {
    assert.equal(
      events.some((event) => event.type === type),
      false,
    )
  }
  const cleanups = events.filter((event) => event.type === 'frame.cleanup_recorded')
  assert.equal(cleanups.length, 2)
  assert.equal(cleanups[0]!.payload.revision, 1)
  assert.equal(cleanups[1]!.payload.revision, 2)
  const beforeLate = cleanups[0]!.payload.before as Record<string, unknown>[]
  assert.equal(
    beforeLate.some((entry) => entry.objectVersion === lateVersion),
    false,
  )
  const cleanup = cleanups[1]!
  const before = cleanup.payload.before as Record<string, unknown>[]
  const after = cleanup.payload.after as Record<string, unknown>[]
  const sourceEntry = before.find((entry) => entry.objectVersion === uploadedVersionId)
  assert.equal(sourceEntry?.role, 'source_original')
  assert.equal(sourceEntry?.retain, true)
  const registeredEntry = before.find((entry) => entry.objectVersion === registeredObject)
  assert.ok(registeredEntry, JSON.stringify(before))
  assert.equal(registeredEntry.role, 'registered_output')
  assert.equal(registeredEntry.retain, true)
  assert.equal(registeredEntry.reason, 'historical_registered')
  const lateEntry = before.find((entry) => entry.objectVersion === lateVersion)
  assert.ok(lateEntry, JSON.stringify(before))
  assert.equal(lateEntry.role, 'late_output')
  assert.equal(lateEntry.decision, 'isolate_and_cleanup')
  assert.equal(lateEntry.cleanupEligible, true)
  assert.deepEqual(after, before)
  const cleanupMeta = cleanup.payload.cleanup as Record<string, unknown>
  assert.equal(cleanupMeta.mode, 'manifest_only')
  assert.equal(cleanupMeta.platformDeleteSupported, false)
  assert.deepEqual(cleanupMeta.eligible, [lateVersion])
  assert.deepEqual(cleanupMeta.deleted, [])
  assert.ok((cleanupMeta.retained as string[]).includes(uploadedVersionId))
  assert.ok((cleanupMeta.retained as string[]).includes(registeredObject))
  assert.ok(harness().platform.assets.version(lateVersion))
  assert.ok(harness().platform.assets.version(registeredObject))
  assert.equal(harness().platform.assets.version(registeredObject)!.activeHolds.length > 0, true)
  assert.deepEqual(harness().platform.assets.activeHolds(lateVersion), [])
}

export async function lateOutputCleanupFlow(): Promise<void> {
  const sc = await harness().scenario('cancel-late')
  await configure(sc)
  const uploaded = await harness().uploadSource(sc)
  const registered = await createJob(sc, jobBody('late-registered-job', uploaded, 0, 12498))
  assert.equal(registered.status, 201, registered.text)
  const registeredId = String((registered.body as { job: { jobId: string } }).job.jobId)
  const registeredDone = await waitTerminal(sc, registeredId)
  assert.equal(registeredDone.status, 'succeeded')
  const registeredOutput = registeredDone.output as Record<string, unknown>
  const registeredObject = String(registeredOutput.objectVersion)

  harness().platform.setExecutionDelay(500)
  const created = await createJob(sc, jobBody('late-cancel-job', uploaded, 1, 12501))
  assert.equal(created.status, 201, created.text)
  const jobId = String((created.body as { job: { jobId: string } }).job.jobId)
  const accepted = await reconcile(sc, jobId)
  const executionId = String(accepted.executionId)
  const cancelled = await cancelJob(sc, jobId)
  harness().platform.setExecutionDelay(0)
  assert.equal(cancelled.status, 'cancelled', JSON.stringify(cancelled))
  const eventsBefore = await eventsOf(sc, jobId)
  const lateVersion = seedLateObject(sc)
  const execution = harness().platform.executions.get(executionId)!
  execution.status = 'succeeded'
  execution.output = {
    objectVersion: lateVersion,
    sha256: '0'.repeat(64),
    byteSize: 30,
    contentType: 'image/jpeg',
  }
  execution.usageState = 'settled'
  harness().platform.appendEvent(executionId, 'succeeded', { progress: 100, output: execution.output })
  harness().platform.appendEvent(executionId, 'succeeded', { progress: 100, output: execution.output })
  const reconciled = await reconcile(sc, jobId)
  assert.equal(reconciled.status, 'cancelled')
  assert.equal(reconciled.cancelState, 'completed')
  assert.equal(reconciled.output, null)
  assert.ok(reservationsOf(reconciled).every((entry) => entry.status === 'released'))
  const lateSummary = await usage().summary(sc, `?taskId=${jobId}`)
  assert.equal(lateSummary.ledgerEntries.filter((entry) => entry.kind === 'settle').length, 0)
  assert.equal(lateSummary.ledgerEntries.filter((entry) => entry.kind === 'release').length, 2)
  const eventsAfter = await eventsOf(sc, jobId)
  assert.ok(eventsAfter.length >= eventsBefore.length)
  assertLateCleanup(eventsAfter, uploaded.version.versionId, registeredObject, lateVersion)
  const latest = await getJob(sc, registeredId)
  assert.equal(latest.status, 'succeeded')
  assert.equal((latest.output as Record<string, unknown>).sha256, registeredOutput.sha256)
  assert.equal((await reconcile(sc, registeredId)).status, 'succeeded')
}

import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  clickReconcile,
  expectJobStatus,
  expectOutboxItem,
  expectReservationRow,
  jobCard,
  readJobIdentity,
  waitUntilIso,
  type JobIdentity,
} from './frame-jobs-web-common.mts'
import {
  executionsForKey,
  fetchJob,
  loginAndOpenFrameJobs,
  watchFrameJobs,
} from './frame-jobs-web-fixtures.mts'
import { DURATION, FEE, frameJobsScreenshot, type FrameWebServices } from './frame-jobs-web-services.mts'
import {
  assertSucceededOutput,
  assertSucceededSettlement,
  summaryTotals,
} from './frame-jobs-web-submit-checks.mts'

type JobSnapshot = {
  executionId: string | null
  error: {
    code?: string
    retryable?: boolean
    lookupAttempts?: number
    maxLookupAttempts?: number
    nextLookupAt?: string
  } | null
  outbox: {
    operation: string
    status: string
    attempts: number
    nextAttemptAt: string | null
    lastErrorCode: string | null
  }[]
}

type BackoffStep = {
  readonly fault: '404' | '503' | 'timeout'
  readonly code: string
  readonly retryable: boolean
  readonly attempts: number
}

const BACKOFF_STEPS: readonly BackoffStep[] = [
  { fault: '404', code: 'LOOKUP_NOT_FOUND', retryable: true, attempts: 1 },
  { fault: '503', code: 'LOOKUP_UNAVAILABLE', retryable: true, attempts: 2 },
  { fault: 'timeout', code: 'LOOKUP_UNAVAILABLE', retryable: true, attempts: 3 },
  { fault: '404', code: 'LOOKUP_NOT_FOUND', retryable: false, attempts: 4 },
]

function snapshotOf(value: Record<string, unknown>): JobSnapshot {
  return value as unknown as JobSnapshot
}

function submitOutboxOf(job: JobSnapshot): JobSnapshot['outbox'][number] {
  const submit = job.outbox.find((entry) => entry.operation === 'submit')
  assert.ok(submit, '任务应包含可靠派发记录')
  return submit
}

async function assertDispatchingUnknown(
  page: Page,
  services: FrameWebServices,
  projectId: string,
): Promise<{ identity: JobIdentity; job: JobSnapshot }> {
  await expect(jobCard(page)).toHaveAttribute('data-status', 'dispatching')
  const identity = await readJobIdentity(page)
  await expect(page.getByTestId('frame-job-status')).toContainText('待核对')
  await expect(page.getByTestId('frame-awaiting-verification')).toBeVisible()
  await expect(page.getByTestId('frame-job-error')).toHaveAttribute('data-code', 'SUBMIT_UNAVAILABLE')
  await expect(page.getByTestId('frame-job-error')).toContainText('可有限退避重试')
  const outbox = await expectOutboxItem(page, 'pending')
  await expect(outbox).toContainText('尝试 1 次')
  await expect(outbox).toContainText('SUBMIT_UNAVAILABLE')
  await expectReservationRow(page, FEE, 'reserved')
  await expectReservationRow(page, DURATION, 'reserved')
  const job = snapshotOf(await fetchJob(services, projectId, identity.jobId))
  assert.equal(job.error?.code, 'SUBMIT_UNAVAILABLE')
  assert.ok(submitOutboxOf(job).nextAttemptAt)
  assert.equal(services.simulator.submissionsFor(identity.intentKey).length, 1)
  assert.equal(executionsForKey(services, identity.intentKey).length, 0)
  await frameJobsScreenshot(page, '08-pending-verification.png')
  return { identity, job }
}

async function assertReviewStep(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  identity: JobIdentity,
  step: BackoffStep,
): Promise<void> {
  const error = page.getByTestId('frame-job-error')
  await expectJobStatus(page, 'awaiting_verification')
  await expect(error).toHaveAttribute('data-code', step.code)
  await expect(error).toContainText(`查单尝试 ${step.attempts}/4`)
  await expect(error).toContainText(step.retryable ? '可有限退避重试' : '不再自动重试')
  const job = snapshotOf(await fetchJob(services, projectId, identity.jobId))
  assert.equal(job.error?.lookupAttempts, step.attempts)
  assert.equal(job.error?.retryable, step.retryable)
  const outbox = submitOutboxOf(job)
  assert.equal(outbox.status, step.retryable ? 'pending' : 'blocked')
  assert.equal(services.simulator.submissionsFor(identity.intentKey).length, 1)
  assert.equal(executionsForKey(services, identity.intentKey).length, 0)
  if (step.retryable) {
    assert.ok(job.error?.nextLookupAt)
  }
}

async function runBackoffAttempts(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  identity: JobIdentity,
  initial: JobSnapshot,
): Promise<void> {
  let nextAttempt = submitOutboxOf(initial).nextAttemptAt
  for (const step of BACKOFF_STEPS) {
    assert.ok(nextAttempt, '有限退避应给出下次查单时间')
    await waitUntilIso(nextAttempt)
    services.simulator.failNextLookup(step.fault)
    await clickReconcile(page)
    await assertReviewStep(page, services, projectId, identity, step)
    const job = snapshotOf(await fetchJob(services, projectId, identity.jobId))
    nextAttempt = job.error?.nextLookupAt ?? null
  }
  const blocked = await expectOutboxItem(page, 'blocked')
  await expect(blocked).toContainText('LOOKUP_NOT_FOUND')
  await frameJobsScreenshot(page, '09-backoff-exhausted.png')
}

function traceIdOf(submission: { body: unknown }): string {
  const body = submission.body as { context?: { traceId?: string } }
  return body.context?.traceId ?? ''
}

async function assertAutoResubmit(
  page: Page,
  services: FrameWebServices,
  identity: JobIdentity,
): Promise<JobIdentity> {
  await clickReconcile(page)
  await expectJobStatus(page, 'accepted')
  const accepted = await readJobIdentity(page)
  assert.equal(accepted.jobId, identity.jobId)
  assert.equal(accepted.intentKey, identity.intentKey)
  assert.match(accepted.executionId, /^sim_[a-f0-9]+$/u)
  const submissions = services.simulator.submissionsFor(identity.intentKey)
  assert.equal(submissions.length, 2)
  assert.equal(submissions[0]!.status, 'dropped')
  assert.equal(submissions[1]!.status, 202)
  const keys = submissions.map((entry) => (entry.body as { idempotencyKey?: string }).idempotencyKey)
  assert.deepEqual(keys, [identity.intentKey, identity.intentKey])
  assert.notEqual(traceIdOf(submissions[0]!), traceIdOf(submissions[1]!))
  const executions = executionsForKey(services, identity.intentKey)
  assert.equal(executions.length, 1)
  assert.equal(executions[0]!.executionId, accepted.executionId)
  const acceptedEvents = page.locator(
    '[data-testid="frame-event-item"][data-type="task.lookup_not_accepted"]',
  )
  await expect(acceptedEvents).toHaveCount(1)
  await expect(acceptedEvents.first()).toContainText('autoResubmit=true')
  const outbox = await expectOutboxItem(page, 'done')
  await expect(outbox).toContainText('尝试 2 次')
  await expect(page.getByTestId('frame-awaiting-verification')).toHaveCount(0)
  await expectReservationRow(page, FEE, 'reserved')
  await expectReservationRow(page, DURATION, 'reserved')
  await frameJobsScreenshot(page, '10-auto-resubmitted.png')
  return accepted
}

async function completeBackoffJob(
  page: Page,
  services: FrameWebServices,
  identity: JobIdentity,
): Promise<void> {
  const baseline = summaryTotals(await services.usageSummary())
  services.simulator.complete(identity.executionId)
  await clickReconcile(page)
  await expectJobStatus(page, 'succeeded')
  await assertSucceededOutput(page)
  const expected = {
    fee: (baseline.settled[FEE] ?? 0) + 360,
    duration: (baseline.settled[DURATION] ?? 0) + 1200,
  }
  const ledgerIds = await assertSucceededSettlement(page, services, identity.jobId, expected, 2)
  await clickReconcile(page)
  await expectJobStatus(page, 'succeeded')
  assert.equal(summaryTotals(await services.usageSummary(identity.jobId)).ledgerIds, ledgerIds)
  assert.equal(services.simulator.submissionsFor(identity.intentKey).length, 2)
  assert.equal(executionsForKey(services, identity.intentKey).length, 1)
}

export async function runBackoffAndAutoResubmitFlow(
  page: Page,
  services: FrameWebServices,
  projectId: string,
): Promise<void> {
  await loginAndOpenFrameJobs(page, services, projectId)
  const watch = watchFrameJobs(page)
  services.simulator.dropNextBeforePersist()
  await page.getByTestId('frame-attach-submit').click()
  const { identity, job } = await assertDispatchingUnknown(page, services, projectId)
  await runBackoffAttempts(page, services, projectId, identity, job)
  const accepted = await assertAutoResubmit(page, services, identity)
  await completeBackoffJob(page, services, accepted)
  await watch.assertSafe(page, '断线查单页')
}

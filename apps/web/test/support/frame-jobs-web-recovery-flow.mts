import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  clickReconcile,
  expectJobStatus,
  jobCard,
  readJobIdentity,
  type JobIdentity,
} from './frame-jobs-web-common.mts'
import {
  executionsForKey,
  fetchJob,
  listJobs,
  loginAndOpenFrameJobs,
  openFrameJobs,
  watchFrameJobs,
  type FrameNetworkWatch,
} from './frame-jobs-web-fixtures.mts'
import { DURATION, FEE, frameJobsScreenshot, type FrameWebServices } from './frame-jobs-web-services.mts'
import {
  assertNoExtraEffects,
  assertOrderedEvents,
  assertSucceededOutput,
  assertSucceededSettlement,
  assertSourceRows,
  summaryTotals,
} from './frame-jobs-web-submit-checks.mts'

function isBrowserCreatePost(route: { request: () => { method: () => string; url: () => string } }): boolean {
  const request = route.request()
  return request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/frame-jobs')
}

async function installLostCreateResponse(page: Page): Promise<void> {
  let lost = false
  await page.route('**/api/cy/frame-jobs/**', async (route) => {
    if (!lost && isBrowserCreatePost(route)) {
      lost = true
      await route.fetch()
      await route.abort('failed')
      return
    }
    await route.continue()
  })
}

async function assertUnknownAttempt(
  page: Page,
  services: FrameWebServices,
  projectId: string,
): Promise<string> {
  const unknown = page.getByTestId('frame-submit-unknown')
  await expect(unknown).toBeVisible()
  await expect(unknown).toContainText('提交结果待核对')
  const intentKey = (await unknown.getAttribute('data-intent-key')) ?? ''
  assert.match(intentKey, /^cy-frame-/u)
  await expect(page.getByTestId('frame-attempt-intent-key')).toHaveText(intentKey)
  await expect(page.getByTestId('frame-retry-submit')).toBeEnabled()
  const jobs = await listJobs(services, projectId)
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0]!.intentKey, intentKey)
  assert.equal(jobs[0]!.status, 'ready')
  assert.equal(services.simulator.submissionsFor(intentKey).length, 0)
  assert.equal(executionsForKey(services, intentKey).length, 0)
  await frameJobsScreenshot(page, '04-submit-unknown.png')
  return intentKey
}

async function retrySameKey(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  attemptedKey: string,
): Promise<JobIdentity> {
  await page.getByTestId('frame-retry-submit').click()
  await expect(jobCard(page)).toHaveAttribute('data-status', 'accepted')
  const identity = await readJobIdentity(page)
  assert.equal(identity.intentKey, attemptedKey)
  await expect(page.getByTestId('frame-replayed-notice')).toBeVisible()
  await expect(page.getByTestId('frame-action-notice')).toContainText('找回原单')
  const jobs = await listJobs(services, projectId)
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0]!.jobId, identity.jobId)
  const submissions = services.simulator.submissionsFor(attemptedKey)
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0]!.status, 202)
  const executions = executionsForKey(services, attemptedKey)
  assert.equal(executions.length, 1)
  assert.equal(executions[0]!.executionId, identity.executionId)
  await frameJobsScreenshot(page, '05-retry-replayed.png')
  return identity
}

async function reopenAfterRestartWithStreamDrop(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  identity: JobIdentity,
): Promise<{ page: Page; watch: FrameNetworkWatch }> {
  await page.close()
  await services.restartApi()
  const reopened = await page.context().newPage()
  let dropped = false
  await reopened.route('**/events/stream*', async (route) => {
    if (!dropped) {
      dropped = true
      await route.abort('failed')
      return
    }
    await route.continue()
  })
  const watch = watchFrameJobs(reopened)
  await openFrameJobs(reopened, services, projectId, identity.jobId)
  await expect(jobCard(reopened)).toHaveAttribute('data-job-id', identity.jobId)
  await expect(jobCard(reopened)).toHaveAttribute('data-status', 'accepted')
  await expect(reopened.getByTestId('frame-execution-id')).toHaveText(identity.executionId)
  await assertSourceRows(reopened, 'v1')
  await expect.poll(() => watch.streamRequests.length).toBeGreaterThanOrEqual(2)
  await expect(reopened.getByTestId('frame-sse-status')).toHaveAttribute('data-status', 'open')
  const lastStream = watch.streamRequests.at(-1)!
  assert.ok(lastStream.lastEventId, '重连必须带 Last-Event-ID')
  const cursor = await reopened.getByTestId('frame-event-cursor').getAttribute('data-last-seq')
  assert.equal(lastStream.lastEventId, cursor)
  assert.ok(lastStream.url.includes(`after=${cursor}`), '重连应按游标补齐')
  assert.equal(services.simulator.submissionsFor(identity.intentKey).length, 1)
  await frameJobsScreenshot(reopened, '06-restart-sse-recovered.png')
  return { page: reopened, watch }
}

async function assertLateEventsIgnored(
  page: Page,
  services: FrameWebServices,
  executionId: string,
): Promise<void> {
  const before = await assertOrderedEvents(page)
  services.simulator.appendRawEvent(executionId, 'progress', { progress: 5 })
  services.simulator.appendRawEvent(executionId, 'failed', {
    error: { code: 'LATE_FAILURE', retryable: false },
  })
  await clickReconcile(page)
  await expectJobStatus(page, 'succeeded')
  await expect(page.getByTestId('frame-progress')).toHaveAttribute('data-progress', '100')
  await expect(page.getByTestId('frame-job-status')).toContainText('已完成')
  const after = await assertOrderedEvents(page)
  assert.equal(after.count, before.count)
  assert.equal(after.lastSeq, before.lastSeq)
}

async function finishRecoveredJob(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  identity: JobIdentity,
): Promise<void> {
  const baseline = summaryTotals(await services.usageSummary())
  services.simulator.progress(identity.executionId, 40)
  await clickReconcile(page)
  await expectJobStatus(page, 'running')
  await expect(page.getByTestId('frame-progress')).toHaveAttribute('data-progress', '40')
  await expect(page.locator('[data-testid="frame-event-item"][data-type="task.progress"]')).toHaveCount(1)
  services.simulator.complete(identity.executionId)
  await clickReconcile(page)
  await expectJobStatus(page, 'succeeded')
  await assertSucceededOutput(page)
  const expected = {
    fee: (baseline.settled[FEE] ?? 0) + 360,
    duration: (baseline.settled[DURATION] ?? 0) + 1200,
  }
  const ledgerIds = await assertSucceededSettlement(page, services, identity.jobId, expected)
  await assertLateEventsIgnored(page, services, identity.executionId)
  await assertNoExtraEffects(page, services, identity.intentKey, identity.jobId, ledgerIds)
  const job = await fetchJob(services, projectId, identity.jobId)
  assert.equal(job.executionId, identity.executionId)
  await frameJobsScreenshot(page, '07-recovered-succeeded.png')
}

export async function runLostResponseRecoveryFlow(
  page: Page,
  services: FrameWebServices,
  projectId: string,
): Promise<void> {
  await loginAndOpenFrameJobs(page, services, projectId)
  await installLostCreateResponse(page)
  await page.getByTestId('frame-attach-submit').click()
  const attemptedKey = await assertUnknownAttempt(page, services, projectId)
  const identity = await retrySameKey(page, services, projectId, attemptedKey)
  const recovered = await reopenAfterRestartWithStreamDrop(page, services, projectId, identity)
  await finishRecoveredJob(recovered.page, services, projectId, identity)
  await recovered.watch.assertSafe(recovered.page, '重启与恢复页')
  await recovered.page.close()
}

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
  directFrameBody,
  directFrameSource,
  fetchJob,
  frameJobsApiPath,
  frameJobsPageUrl,
  listJobs,
  loginAndOpenFrameJobs,
  openFrameJobs,
  watchFrameJobs,
  type FrameNetworkWatch,
} from './frame-jobs-web-fixtures.mts'
import { frameJobsScreenshot, type FrameWebServices } from './frame-jobs-web-services.mts'
import {
  assertAcceptedLedger,
  assertAttachmentBlocks,
  assertAuthorizationBlock,
  assertComposerMeta,
  assertComposerV2Meta,
  assertNoExtraEffects,
  assertOrderedEvents,
  assertSimulatorAccepted,
  assertSourceRows,
  assertSucceededOutput,
  assertSucceededSettlement,
} from './frame-jobs-web-submit-checks.mts'

type FirstJob = {
  readonly projectId: string
  readonly jobId: string
  readonly intentKey: string
  readonly executionId: string
}

async function assertAcceptedJob(
  page: Page,
  services: FrameWebServices,
  identity: JobIdentity,
): Promise<void> {
  await expect(page.getByTestId('frame-job-status')).toContainText('处理中 · 已受理')
  assert.match(identity.executionId, /^sim_[a-f0-9]+$/u)
  await assertSourceRows(page, 'v1')
  await assertAcceptedLedger(page)
  assertSimulatorAccepted(services, identity.intentKey, identity.executionId)
  await frameJobsScreenshot(page, '01-submit-accepted.png')
}

async function completeFirstJob(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  first: FirstJob,
): Promise<string> {
  const job = await fetchJob(services, projectId, first.jobId)
  services.simulator.progress(first.executionId, 60)
  await clickReconcile(page)
  await expectJobStatus(page, 'running')
  await expect(page.getByTestId('frame-progress')).toHaveAttribute('data-progress', '60')
  services.simulator.complete(first.executionId)
  await clickReconcile(page)
  await expectJobStatus(page, 'succeeded')
  assert.equal(job.executionId, first.executionId)
  await assertSucceededOutput(page)
  const ledgerIds = await assertSucceededSettlement(page, services, first.jobId)
  const events = await assertOrderedEvents(page)
  assert.ok(events.count >= 5)
  await expect(page.getByTestId('frame-sse-status')).toHaveAttribute('data-status', 'ended')
  await assertNoExtraEffects(page, services, first.intentKey, first.jobId, ledgerIds)
  await frameJobsScreenshot(page, '02-succeeded-reconciliation.png')
  return ledgerIds
}

async function reopenAndComplete(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  first: FirstJob,
  watch: FrameNetworkWatch,
): Promise<Page> {
  await watch.assertSafe(page, '提交与受理页')
  await page.close()
  const reopened = await page.context().newPage()
  const watch2 = watchFrameJobs(reopened)
  await openFrameJobs(reopened, services, projectId, first.jobId)
  await expect(jobCard(reopened)).toHaveAttribute('data-job-id', first.jobId)
  await expect(jobCard(reopened)).toHaveAttribute('data-status', 'accepted')
  await expect(reopened.getByTestId('frame-job-id')).toHaveText(first.jobId)
  await expect(reopened.getByTestId('frame-execution-id')).toHaveText(first.executionId)
  await assertSourceRows(reopened, 'v1')
  await completeFirstJob(reopened, services, projectId, first)
  await watch2.assertSafe(reopened, '完成与结算页')
  return reopened
}

export async function runFirstSubmitFlow(
  page: Page,
  services: FrameWebServices,
): Promise<{ page: Page; first: { jobId: string; intentKey: string } }> {
  const projectId = services.project.id
  await loginAndOpenFrameJobs(page, services, projectId)
  const watch = watchFrameJobs(page)
  await assertComposerMeta(page)
  await assertAttachmentBlocks(page, watch)
  await assertAuthorizationBlock(page, watch)
  await page.getByTestId('frame-attach-submit').evaluate((element: HTMLElement) => {
    element.click()
    element.click()
  })
  await expect(jobCard(page)).toHaveAttribute('data-status', 'accepted')
  await watch.flush()
  expect(watch.createPosts).toHaveLength(1)
  const identity = await readJobIdentity(page)
  assert.equal(await page.getByTestId('frame-replayed-notice').count(), 0)
  const first: FirstJob = { projectId, ...identity }
  await assertAcceptedJob(page, services, identity)
  const reopened = await reopenAndComplete(page, services, projectId, first, watch)
  return { page: reopened, first: { jobId: first.jobId, intentKey: first.intentKey } }
}

async function waitForNewJob(page: Page, previousJobId: string): Promise<JobIdentity> {
  await expect.poll(async () => jobCard(page).getAttribute('data-job-id')).not.toBe(previousJobId)
  await expect(jobCard(page)).toHaveAttribute('data-status', /accepted|running/u)
  return readJobIdentity(page)
}

async function verifyV2Job(page: Page, services: FrameWebServices, previousJobId: string) {
  await page.getByTestId('frame-version-v2').click()
  await expect(page.getByTestId('frame-version-v2')).toHaveAttribute('aria-pressed', 'true')
  await assertComposerV2Meta(page)
  await expect(page.getByTestId('frame-attachment-count')).toHaveAttribute('data-count', '2')
  await page.getByTestId('frame-attach-submit').click()
  const identity = await waitForNewJob(page, previousJobId)
  await expect(jobCard(page)).toHaveAttribute('data-status', 'accepted')
  await assertSourceRows(page, 'v2')
  return identity
}

async function assertOldV1AndV2History(page: Page, first: { jobId: string }, v2: JobIdentity): Promise<void> {
  const oldItem = page.locator(
    `[data-testid="frame-history-item"][data-job-id="${first.jobId}"][data-version-id="cfr-a-v1"][data-marker="CFR-A-SAMPLE-V1"]`,
  )
  await expect(oldItem).toHaveCount(1)
  await oldItem.click()
  await expect(jobCard(page)).toHaveAttribute('data-job-id', first.jobId)
  await assertSourceRows(page, 'v1')
  const newItem = page.locator(
    `[data-testid="frame-history-item"][data-job-id="${v2.jobId}"][data-version-id="cfr-a-v2"][data-marker="CFR-A-SAMPLE-V2"]`,
  )
  await expect(newItem).toHaveCount(1)
  await newItem.click()
  await expect(jobCard(page)).toHaveAttribute('data-job-id', v2.jobId)
  await assertSourceRows(page, 'v2')
  await frameJobsScreenshot(page, '03-version-v2-old-v1.png')
}

async function assertIntentReplayAndConflicts(
  services: FrameWebServices,
  projectId: string,
  identity: JobIdentity,
): Promise<void> {
  const path = frameJobsApiPath(services, projectId)
  const baseBody = directFrameBody(identity.intentKey, {
    projectRevision: 2,
    version: 'v2',
    attachmentsBefore: 2,
  })
  const replay = await services.api(path, {
    method: 'POST',
    cookie: services.account.cookie,
    body: baseBody,
  })
  assert.equal(replay.status, 200, replay.text)
  assert.equal(replay.body.replayed, true)
  assert.equal((replay.body.job as { jobId: string }).jobId, identity.jobId)
  const changedBodies = [
    { ...baseBody, source: directFrameSource('v1') },
    {
      ...baseBody,
      selection: {
        strategy: 'timestamp',
        point: { pts: 9001, timeBaseNumerator: 1, timeBaseDenominator: 12000 },
      },
    },
    {
      ...baseBody,
      output: { format: 'jpeg', sizing: { mode: 'long-edge', maxLongEdge: 1280 }, quality: 77 },
    },
  ]
  for (const body of changedBodies) {
    const conflict = await services.api(path, {
      method: 'POST',
      cookie: services.account.cookie,
      body,
    })
    assert.equal(conflict.status, 409, conflict.text)
    assert.equal(conflict.body.code, 'INTENT_CONFLICT')
  }
}

async function submitAfterRemove(
  page: Page,
  services: FrameWebServices,
  projectId: string,
  v2: JobIdentity,
): Promise<JobIdentity> {
  await page.getByTestId(`frame-remove-attachment-current-${v2.jobId}`).click()
  await expect(page.getByTestId('frame-attachment-count')).toHaveAttribute('data-count', '2')
  await expect(page.getByTestId('frame-attach-blocked')).toHaveCount(0)
  await page.getByTestId('frame-attach-submit').click()
  const next = await waitForNewJob(page, v2.jobId)
  await expect(jobCard(page)).toHaveAttribute('data-status', 'accepted')
  assert.notEqual(next.intentKey, v2.intentKey)
  await assertSourceRows(page, 'v2')
  return next
}

export async function runVersionsFlow(
  page: Page,
  services: FrameWebServices,
  first: { jobId: string; intentKey: string },
): Promise<void> {
  const projectId = services.project.id
  const renamed = await services.renameProject(projectId, 'FRAME-04 主项目 v2')
  assert.equal(renamed.version, 2)
  const watch = watchFrameJobs(page)
  await page.goto(frameJobsPageUrl(services, projectId), { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-jobs-page')).toBeVisible()
  await expect(jobCard(page)).toHaveAttribute('data-job-id', first.jobId)
  await expect(page.getByTestId('frame-jobs-project-revision')).toHaveAttribute('data-revision', '2')
  const v2 = await verifyV2Job(page, services, first.jobId)
  assert.notEqual(v2.jobId, first.jobId)
  assert.notEqual(v2.intentKey, first.intentKey)
  await assertOldV1AndV2History(page, first, v2)
  await assertIntentReplayAndConflicts(services, projectId, v2)
  assert.equal((await listJobs(services, projectId)).length, 2)
  const next = await submitAfterRemove(page, services, projectId, v2)
  assert.equal((await listJobs(services, projectId)).length, 3)
  for (const key of [v2.intentKey, next.intentKey]) {
    assert.equal(services.simulator.submissionsFor(key).length, 1)
    const executions = [...services.simulator.executions.values()].filter(
      (entry) => entry.idempotencyKey === key,
    )
    assert.equal(executions.length, 1)
  }
  await watch.assertSafe(page, '版本切换页')
}

import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { createMinimalJpeg } from '../../../api/test/support/frame-studio-ffmpeg.mts'
import { frameJobsBasePath } from '../../lib/frame-jobs-model.ts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { acceptInvitation, createSessionAccount, inviteMember, removeMember } from './permissions-web-api.mts'
import { studioPagePath, type FrameStudioWebServices } from './frame-studio-web-services.mts'
import { locateAt, uploadSourceViaUi, waitForLocatable } from './frame-studio-web-flow-checks.mts'
import {
  cloneJobBody,
  createApiJob,
  eventsApi,
  expectReservations,
  frame05Screenshot,
  getApiJob,
  ledgerOf,
  openHistoryJob,
  reconcileApi,
  seededOutput,
  type Frame05State,
} from './frame-05-web-helpers.mts'

async function setupOwnerStudio(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
): Promise<string> {
  await loginBrowserAccount(page, services.webBase, services.account.email)
  await page.goto(`${services.webBase}${studioPagePath(services.workspaceId, projectId)}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  const versionId = await uploadSourceViaUi(page, services.clipA.path, 'studio-synthetic-a.mp4')
  await waitForLocatable(page)
  await locateAt(page, '0.04166', { frameIndex: 0, pts: 12498, actualPts: 0 })
  await page.getByTestId('studio-attach-current').click()
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '1')
  return versionId
}

async function submitFailedAndRetry(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
  versionId: string,
): Promise<Frame05State & { readonly retriedId: string }> {
  services.platform.queueExecutionFault({ code: 'GRANT_EXPIRED', retryable: false })
  const expectedPath = frameJobsBasePath(services.workspaceId, projectId)
  const submitted = page.waitForRequest(
    (req) => req.method() === 'POST' && new URL(req.url()).pathname === expectedPath,
  )
  await page.getByTestId('studio-submit').click()
  const posted = (await submitted).postDataJSON() as Record<string, unknown>
  const panel = page.getByTestId('studio-job-panel')
  await expect(panel).toHaveAttribute('data-status', 'failed', { timeout: 20_000 })
  const failedId = (await panel.getAttribute('data-job-id')) ?? ''
  assert.match(failedId, /^tsk_/u)
  const error = page.getByTestId('studio-job-error')
  await expect(error).toHaveAttribute('data-code', 'GRANT_EXPIRED')
  await expect(error).toHaveAttribute('data-retryable', 'false')
  await expect(error).toContainText('不再自动重试')
  await expectReservations(page, 'released', '0')
  await expect(page.getByTestId('studio-job-retry')).toBeVisible()
  await frame05Screenshot(page, '01-grant-expired-failed-manual-retry.png')

  services.platform.setExecutionDelay(800)
  await page.getByTestId('studio-job-retry').click()
  await expect.poll(async () => (await panel.getAttribute('data-job-id')) ?? '').not.toBe(failedId)
  const retriedId = (await panel.getAttribute('data-job-id')) ?? ''
  await expect(page.getByTestId('studio-notice')).toContainText('原失败单', { timeout: 10_000 })
  await expect(
    page.locator(`[data-testid="studio-history-item"][data-job-id="${failedId}"]`),
  ).toHaveAttribute('data-status', 'failed')
  await frame05Screenshot(page, '02-manual-retry-new-job-old-evidence.png')
  await expect(panel).toHaveAttribute('data-status', 'succeeded', { timeout: 20_000 })
  services.platform.setExecutionDelay(0)
  const oldJob = await getApiJob(services, failedId)
  assert.equal(oldJob.status, 'failed')
  assert.equal(oldJob.output, null)
  const oldEvents = await eventsApi(services, failedId)
  assert.ok(
    oldEvents.some(
      (event) =>
        event.type === 'frame.manual_retry_requested' &&
        event.payload.previousJobId === failedId &&
        event.payload.newJobId === retriedId &&
        event.payload.oldOutputPreserved === false,
    ),
  )
  return { projectId, versionId, baseBody: posted, retriedId }
}

async function runAutoRenew(
  page: Page,
  services: FrameStudioWebServices,
  state: Frame05State,
): Promise<void> {
  const now = Date.now()
  const body = cloneJobBody(state.baseBody, `cy-studio-f05-auto-${now}`, new Date(now + 1500).toISOString())
  const jobId = await createApiJob(services, body)
  services.platform.setExecutionDelay(2500)
  const renew = page.waitForRequest(
    (req) => req.method() === 'POST' && new URL(req.url()).pathname.endsWith(`/${jobId}/authorization`),
    { timeout: 15_000 },
  )
  try {
    await openHistoryJob(page, jobId)
    await renew
    const panel = page.getByTestId('studio-job-panel')
    await expect(panel).toHaveAttribute('data-job-id', jobId)
    const auth = page.getByTestId('studio-job-authorization')
    await expect(auth).toHaveAttribute('data-state', 'active', { timeout: 10_000 })
    await expect(page.getByTestId('studio-notice')).toContainText('已自动续签原任务授权至', {
      timeout: 10_000,
    })
    const expires = (await auth.getAttribute('data-expires-at')) ?? ''
    assert.ok(Date.parse(expires) > Date.now() + 5 * 60 * 1000)
    await frame05Screenshot(page, '03-auto-renew-same-job.png')
    const job = await getApiJob(services, jobId)
    const events = await eventsApi(services, jobId)
    assert.ok(
      events.some(
        (event) => event.type === 'task.authorization_renewed' && event.payload.sameIntentKey === true,
      ),
    )
    const executions = [...services.platform.executions.values()].filter(
      (entry) => entry.idempotencyKey === body.intentKey,
    )
    assert.equal(executions.length, 1)
    assert.equal(executions[0]!.executionId, job.executionId)
    await expect(panel).toHaveAttribute('data-status', 'succeeded', { timeout: 20_000 })
  } finally {
    services.platform.setExecutionDelay(0)
  }
}

async function acceptedExecutionOf(
  services: FrameStudioWebServices,
  state: Frame05State,
  intentKey: string,
): Promise<{ readonly jobId: string; readonly executionId: string }> {
  const body = cloneJobBody(state.baseBody, intentKey, new Date(Date.now() + 600_000).toISOString())
  const jobId = await createApiJob(services, body)
  const accepted = await reconcileApi(services, jobId)
  assert.equal(accepted.status, 'accepted', JSON.stringify(accepted))
  const executionId = String(accepted.executionId)
  assert.match(executionId, /^exe_/u)
  return { jobId, executionId }
}

async function runCancel(page: Page, services: FrameStudioWebServices, state: Frame05State): Promise<void> {
  services.platform.setExecutionDelay(2500)
  services.platform.setCancelHold(true)
  try {
    const { jobId, executionId } = await acceptedExecutionOf(
      services,
      state,
      `cy-studio-f05-cancel-${Date.now()}`,
    )
    await openHistoryJob(page, jobId)
    const panel = page.getByTestId('studio-job-panel')
    await page.getByTestId('studio-job-cancel').click()
    const status = page.getByTestId('studio-job-status')
    await expect(status).toHaveAttribute('data-cancel-state', 'accepted', { timeout: 10_000 })
    await expect(status).toHaveText('取消中')
    await expect(status).toHaveAttribute('aria-live', 'polite')
    const progress = page.getByRole('progressbar', { name: '取帧进度' })
    await expect(progress).toHaveAttribute('aria-valuenow', /^\d+$/u)
    await expect(progress).toHaveText(`进度 ${await progress.getAttribute('aria-valuenow')}%`)
    await expect(page.getByTestId('studio-job-cancel-badge')).toContainText('平台已受理取消')
    await expect(page.getByTestId('studio-job-cancel')).toBeDisabled()
    await expectReservations(page, 'reserved')
    await frame05Screenshot(page, '04-cancel-accepted-waiting-confirmation.png')

    assert.equal(services.platform.finishCancellation(executionId), true)
    await expect(panel).toHaveAttribute('data-status', 'cancelled', { timeout: 15_000 })
    await expect(page.getByTestId('studio-job-status')).toHaveAttribute('data-cancel-state', 'completed')
    await expect(status).toHaveText('已取消')
    await expect(page.getByTestId('studio-job-cancel-badge')).toContainText('取消已确认')
    await expectReservations(page, 'released', '0')
    const events = await eventsApi(services, jobId)
    assert.ok(events.some((event) => event.type === 'task.cancel_accepted'))
    assert.ok(events.some((event) => event.type === 'task.terminal' && event.payload.status === 'cancelled'))
    assert.ok(events.some((event) => event.type === 'task.budget_released'))
    const ledger = await ledgerOf(services, jobId)
    assert.equal(ledger.filter((entry) => entry.kind === 'release').length, 2)
    assert.equal(ledger.filter((entry) => entry.kind === 'settle').length, 0)
    await frame05Screenshot(page, '05-cancel-confirmed-reservations-released.png')
  } finally {
    services.platform.setCancelHold(false)
    services.platform.setExecutionDelay(0)
  }
}

async function runSuccessFirst(
  page: Page,
  services: FrameStudioWebServices,
  state: Frame05State,
): Promise<void> {
  services.platform.setExecutionDelay(700)
  services.platform.setCancelHold(true)
  try {
    const { jobId, executionId } = await acceptedExecutionOf(
      services,
      state,
      `cy-studio-f05-race-${Date.now()}`,
    )
    await openHistoryJob(page, jobId)
    const panel = page.getByTestId('studio-job-panel')
    await page.getByTestId('studio-job-cancel').click()
    await expect(page.getByTestId('studio-job-status')).toHaveAttribute('data-cancel-state', 'accepted', {
      timeout: 10_000,
    })
    const bytes = await createMinimalJpeg(1280, 720)
    services.platform.completeWithOutput(executionId, seededOutput(services, state, bytes))
    await expect(panel).toHaveAttribute('data-status', 'succeeded', { timeout: 20_000 })
    await expect(page.getByTestId('studio-job-status')).toHaveAttribute('data-cancel-state', 'superseded')
    await expect(page.getByTestId('studio-job-cancel-badge')).toHaveText('成功优先 · 取消已覆盖')
    await expect(page.getByTestId('studio-job-status-desc')).toContainText('成功优先')
    await expect(page.getByTestId('studio-output-registration')).toHaveAttribute('data-registered', 'true')
    await expectReservations(page, 'settled')
    const events = await eventsApi(services, jobId)
    assert.ok(events.some((event) => event.type === 'task.cancel_superseded'))
    assert.ok(events.some((event) => event.type === 'frame.output_registered'))
    const ledger = await ledgerOf(services, jobId)
    assert.equal(ledger.filter((entry) => entry.kind === 'settle').length, 2)
    assert.equal(ledger.filter((entry) => entry.kind === 'release').length, 0)
    await frame05Screenshot(page, '06-success-first-cancel-superseded.png')
  } finally {
    services.platform.setCancelHold(false)
    services.platform.setExecutionDelay(0)
  }
}

async function runConflict(page: Page, services: FrameStudioWebServices, state: Frame05State): Promise<void> {
  services.platform.setExecutionDelay(500)
  try {
    const { jobId, executionId } = await acceptedExecutionOf(
      services,
      state,
      `cy-studio-f05-conflict-${Date.now()}`,
    )
    const execution = services.platform.executions.get(executionId)!
    execution.status = 'cancelled'
    execution.usageState = 'released'
    services.platform.appendEvent(executionId, 'succeeded', { progress: 100 })
    services.platform.appendEvent(executionId, 'failed', { error: { code: 'INJECTED', retryable: false } })
    const frozen = await reconcileApi(services, jobId)
    assert.equal(frozen.status, 'awaiting_verification')
    assert.equal((frozen.error as Record<string, unknown>).code, 'TERMINAL_CONFLICT')
    services.platform.setExecutionDelay(0)
    await openHistoryJob(page, jobId)
    const panel = page.getByTestId('studio-job-panel')
    await expect(panel).toHaveAttribute('data-status', 'awaiting_verification')
    await expect(page.getByTestId('studio-job-status')).toContainText('终态冲突冻结')
    await expect(page.getByTestId('studio-job-cancel-badge')).toHaveText('终态冲突 · 冻结')
    await expect(page.getByTestId('studio-job-error')).toHaveAttribute('data-code', 'TERMINAL_CONFLICT')
    await expect(page.getByTestId('studio-job-frozen-note')).toBeVisible()
    await expectReservations(page, 'reserved')
    await expect(page.getByTestId('studio-job-renew')).toHaveCount(0)
    await expect(page.getByTestId('studio-job-cancel')).toHaveCount(0)
    await expect(
      page.locator('[data-testid="studio-event"][data-type="frame.terminal_conflict"]'),
    ).toHaveCount(1)
    const ledger = await ledgerOf(services, jobId)
    assert.equal(ledger.filter((entry) => entry.kind === 'settle' || entry.kind === 'release').length, 0)
    await frame05Screenshot(page, '07-terminal-conflict-frozen.png')
  } finally {
    services.platform.setExecutionDelay(0)
  }
}

async function runViewerFlow(
  page: Page,
  services: FrameStudioWebServices,
  targetJobId: string,
): Promise<void> {
  const email = `web-frame-05-viewer-${Date.now()}@example.test`
  const viewer = await createSessionAccount(services.apiBase, email, '合成 FRAME-05 只读查看者')
  const invitation = await inviteMember(
    services.apiBase,
    services.account.cookie,
    services.workspaceId,
    email,
    'viewer',
  )
  await acceptInvitation(services.apiBase, viewer.cookie, invitation)
  await loginBrowserAccount(page, services.webBase, email)
  await page.goto(`${services.webBase}${studioPagePath(services.workspaceId, services.project.id)}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  await expect(page.getByTestId('frame-jobs-page')).toHaveAttribute('data-can-write', 'false')
  await openHistoryJob(page, targetJobId)
  await expect(page.getByTestId('studio-job-readonly-note')).toBeVisible()
  await expect(page.getByTestId('studio-job-renew')).toHaveCount(0)
  await expect(page.getByTestId('studio-job-cancel')).toHaveCount(0)
  await expect(page.getByTestId('studio-job-retry')).toHaveCount(0)
  await frame05Screenshot(page, '08-viewer-readonly-no-lifecycle-actions.png')
  await removeMember(services.apiBase, services.account.cookie, services.workspaceId, viewer.userId)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-jobs-denied')).toBeVisible({ timeout: 10_000 })
  await frame05Screenshot(page, '09-removed-member-denied.png')
}

export async function runFrame05WebFlow(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
): Promise<void> {
  const versionId = await setupOwnerStudio(page, services, projectId)
  const state = await submitFailedAndRetry(page, services, projectId, versionId)
  await runAutoRenew(page, services, state)
  await runCancel(page, services, state)
  await runSuccessFirst(page, services, state)
  await runConflict(page, services, state)
  await runViewerFlow(page, services, state.retriedId)
}

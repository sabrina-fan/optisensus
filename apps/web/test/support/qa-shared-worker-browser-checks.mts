import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { waitFor } from '../../../api/test/support/worker-process.mts'
import { openStudio, usagesOf } from './frame-studio-web-fixtures.mts'
import {
  locateAt,
  submitAndReadJobId,
  uploadSourceViaUi,
  waitForLocatable,
} from './frame-studio-web-flow-checks.mts'
import { DURATION, FEE, studioPagePath, type FrameStudioWebServices } from './frame-studio-web-services.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const screenshotDir = resolve(root, '.scratch/delivery/evidence/qa-shared')
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled'])

export async function submitJobInBrowser(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
): Promise<{ jobId: string; versionId: string }> {
  await openStudio(page, services, projectId)
  const versionId = await uploadSourceViaUi(page, services.clipA.path, 'studio-synthetic-a.mp4')
  await waitForLocatable(page)
  await locateAt(page, '0.04166', { frameIndex: 0, pts: 12_498, actualPts: 0 })
  await page.getByTestId('studio-attach-current').click()
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '1')
  services.platform.setExecutionDelay(6_000)
  const jobId = await submitAndReadJobId(page, '')
  return { jobId, versionId }
}

export async function getJob(
  services: FrameStudioWebServices,
  projectId: string,
  jobId: string,
): Promise<Record<string, unknown>> {
  const response = await services.api(`${services.jobApiPath(projectId)}/${encodeURIComponent(jobId)}`, {
    cookie: services.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  const job = response.body.job as Record<string, unknown> | undefined
  assert.ok(job, '任务响应应包含 job')
  return job
}

export function assertJobAccepted(job: Record<string, unknown>, label: string): void {
  assert.equal(typeof job.status, 'string', label)
  assert.equal(TERMINAL.has(String(job.status)), false, `${label}: ${JSON.stringify(job)}`)
}

export async function waitPlatformExecution(
  services: FrameStudioWebServices,
  versionId: string,
): Promise<{ executionId: string; status: string }> {
  const execution = await waitFor(
    async () =>
      [...services.platform.executions.values()].find((entry) => entry.assetVersionId === versionId),
    { label: '平台受理取帧执行', timeoutMs: 20_000 },
  )
  return { executionId: execution.executionId, status: execution.status }
}

export async function waitPlatformExecutionSucceeded(
  services: FrameStudioWebServices,
  executionId: string,
): Promise<void> {
  await waitFor(
    async () => {
      const execution = services.platform.executions.get(executionId)
      return execution?.status === 'succeeded' ? execution : undefined
    },
    { label: '平台执行完成', timeoutMs: 20_000 },
  )
}

export async function waitWorkerJobSucceeded(
  services: FrameStudioWebServices,
  projectId: string,
  jobId: string,
): Promise<{ job: Record<string, unknown>; workerPid: number; output: string }> {
  const worker = await services.startWorker()
  try {
    const job = await waitFor(
      async () => {
        const current = await getJob(services, projectId, jobId)
        const reconciliation = current.reconciliation as Record<string, unknown> | undefined
        return current.status === 'succeeded' && reconciliation?.settlement === 'settled'
          ? current
          : undefined
      },
      { label: 'Worker 自动推进到终态', timeoutMs: 30_000 },
    )
    const output = worker.output()
    return { job, workerPid: worker.pid, output }
  } finally {
    await services.stopWorker(worker)
  }
}

export async function assertTerminalJob(
  services: FrameStudioWebServices,
  projectId: string,
  jobId: string,
  job: Record<string, unknown>,
): Promise<void> {
  assert.equal(job.status, 'succeeded', JSON.stringify(job))
  assert.equal(job.progress, 100)
  assert.equal(job.attempts, 1)
  assert.ok(job.executionId)
  const reconciliation = job.reconciliation as Record<string, unknown>
  assert.equal(reconciliation.registration, 'recorded')
  assert.equal(reconciliation.settlement, 'settled')
  const output = job.output as Record<string, unknown>
  const verification = output.verification as Record<string, unknown>
  assert.equal(verification.verified, true)
  assert.equal(verification.format, 'jpeg')
  assert.equal(verification.width, 1280)
  assert.equal(verification.height, 720)
  assert.equal(verification.savedSeconds, '0.042')
  const registration = output.registration as Record<string, unknown>
  assert.equal(registration.registered, true)
  assert.equal(registration.platformVersionId, output.objectVersion)
  assert.equal(registration.purpose, 'output')
  assert.match(String(registration.assetId), /^ast_tsk_/u)
  assert.ok(
    services.platform.uploads.some((entry) => entry.versionId === output.objectVersion),
    '平台应登记输出对象版本',
  )
  const eventsResponse = await services.api(
    `${services.jobApiPath(projectId)}/${encodeURIComponent(jobId)}/events`,
    { cookie: services.account.cookie },
  )
  assert.equal(eventsResponse.status, 200, eventsResponse.text)
  const events = eventsResponse.body.events as { type: string; payload: Record<string, unknown> }[]
  for (const type of ['frame.output_verified', 'frame.output_registered', 'task.budget_settled']) {
    assert.equal(events.filter((event) => event.type === type).length, 1, `${type} 应恰好一次`)
  }
  const terminal = events.filter((event) => event.type === 'task.terminal')
  assert.equal(terminal.length, 1)
  assert.equal(terminal[0]?.payload.status, 'succeeded')
  assert.equal(
    events.some((event) => event.type === 'frame.output_rejected'),
    false,
  )
  const usage = usagesOf(await services.usageSummary(projectId, jobId))
  assert.equal(usage[FEE], 360)
  assert.equal(usage[DURATION], 1200)
}

export async function openTerminalJobAfterReopen(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
  jobId: string,
): Promise<void> {
  await loginBrowserAccount(page, services.webBase, services.account.email)
  const url = `${services.webBase}${studioPagePath(services.workspaceId, projectId)}`
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  await page.getByTestId('studio-history-refresh').click()
  const historyItem = page.locator(`[data-testid="studio-history-item"][data-job-id="${jobId}"]`)
  await expect(historyItem).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 })
  const historyOpen = page.locator(`[data-testid="studio-history-open"][data-job-id="${jobId}"]`)
  await historyOpen.click()
  const panel = page.getByTestId('studio-job-panel')
  await expect(panel).toHaveAttribute('data-job-id', jobId, { timeout: 15_000 })
  await expect(panel).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('studio-job-status')).toHaveText('已完成')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-verified', 'true')
  await expect(page.getByTestId('studio-output-registration')).toHaveAttribute('data-registered', 'true')
  await expect(page.locator('[data-testid="studio-event"][data-type="task.terminal"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="studio-event"][data-type="frame.output_registered"]')).toHaveCount(
    1,
  )
  await expect(page.getByTestId('studio-error')).toHaveCount(0)
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({
    path: resolve(screenshotDir, 'worker-01-reopened-job-succeeded.png'),
    fullPage: true,
  })
}

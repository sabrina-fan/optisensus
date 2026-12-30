import { returnToOverviewAfterLogin, submitLoginForm } from './permissions-web-browser.mts'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import {
  IC016_EVIDENCE_DIR,
  REMAKE_REFERENCE,
  REMAKE_VERSION,
  type DepthRuntime,
} from './ic-016-depth-runtime.mts'
import { permissionPasswords } from './permissions-web-fixtures.mts'

export type DepthFormInput = {
  readonly profileKey: string
  readonly frameCount: number
  readonly frameIntervalMs?: number
  readonly segmentFrameLimit?: number
  readonly segmentOverlapFrames?: number
  readonly cameraMotion?: readonly { frame: number; dx: number; dy: number }[]
}

export type JobDetailWait = {
  readonly status?: string
  readonly jobId?: string
  readonly profileKey?: string
}

export type BlockedOutcome = {
  readonly status: string
  readonly code: string
  readonly reason?: string
  readonly writebackStatus: string
  readonly message: string
}

export async function captureScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(IC016_EVIDENCE_DIR, { recursive: true })
  await page.screenshot({ path: resolve(IC016_EVIDENCE_DIR, name), fullPage: true })
}

export async function loginAs(page: Page, runtime: DepthRuntime, email: string): Promise<void> {
  await page.goto(`${runtime.services.webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, permissionPasswords.changed)
  if (email === runtime.viewerEmail) await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function selectCanvasInWorkbench(
  page: Page,
  runtime: DepthRuntime,
  canvasId: string,
): Promise<void> {
  await expect(page.getByTestId('canvas-archive-workbench')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('canvas-detail')).toBeVisible({ timeout: 15_000 })
  const item = page.locator(`[data-testid="canvas-item"][data-canvas-id="${canvasId}"]`)
  await expect(item).toBeVisible({ timeout: 15_000 })
  await item.click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvasId)
  await page.getByRole('button', { name: '工具', exact: true }).press('Enter')
  const panel = page.getByTestId('canvas-depth-panel')
  await expect(panel).toBeVisible()
  await expect(panel).toHaveAttribute('data-canvas-id', canvasId)
  await expect(page.getByTestId('depth-target-summary')).toBeVisible()
  const listSettled = page.getByTestId('depth-no-selected').or(page.getByTestId('depth-job-detail'))
  await expect(listSettled).toBeVisible({ timeout: 15_000 })
}

export async function openCanvasWorkbench(
  page: Page,
  runtime: DepthRuntime,
  canvasId: string,
  canWrite = true,
): Promise<void> {
  await page.goto(`${runtime.services.webBase}/ic-001/canvas`, { waitUntil: 'networkidle' })
  const workbench = page.getByTestId('canvas-archive-workbench')
  await expect(workbench).toBeVisible()
  await expect(workbench).toHaveAttribute('data-workspace-id', runtime.workspaceId)
  await expect(workbench).toHaveAttribute('data-can-write', String(canWrite))
  await selectCanvasInWorkbench(page, runtime, canvasId)
}

export async function openRemakeWorkbench(page: Page, runtime: DepthRuntime): Promise<void> {
  await page.goto(`${runtime.services.webBase}/ic-015/remake`, { waitUntil: 'networkidle' })
  const workbench = page.getByTestId('remake-workbench')
  await expect(workbench).toBeVisible()
  await expect(workbench).toHaveAttribute('data-workspace-id', runtime.workspaceId)
  await expect(workbench).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('remake-workspace-select')).toHaveValue(runtime.workspaceId)
  await expect(page.getByTestId('remake-project-select')).toHaveValue(runtime.projectId)
  const reference = page.locator(
    `[data-testid="remake-reference-item"][data-reference-id="${REMAKE_REFERENCE}"]`,
  )
  await expect(reference).toBeVisible({ timeout: 15_000 })
  await expect(reference).toHaveAttribute('data-selected', 'true')
  const referenceDetail = page.getByTestId('remake-reference-detail')
  await expect(referenceDetail).toHaveAttribute('data-reference-id', REMAKE_REFERENCE)
  await expect(referenceDetail).toHaveAttribute('data-source-version-id', REMAKE_VERSION)
  await expect(page.getByTestId('reference-file-name')).toHaveText('合成参考片.mp4')
  const panel = page.getByTestId('remake-depth-panel')
  await expect(panel).toHaveAttribute('data-reference-id', REMAKE_REFERENCE)
  await expect(page.getByTestId('remake-depth-job-panel')).toBeVisible()
}

export async function fillDepthForm(page: Page, input: DepthFormInput): Promise<void> {
  const form = page.getByTestId('depth-form')
  await form.getByTestId('depth-profile-key').fill(input.profileKey)
  await form.getByTestId('depth-frame-count').fill(String(input.frameCount))
  await form.getByTestId('depth-frame-interval-ms').fill(String(input.frameIntervalMs ?? 100))
  if (!(await form.getByTestId('depth-segment-frame-limit').isVisible())) {
    await form.locator('summary').filter({ hasText: '高级参数' }).click()
  }
  await form.getByTestId('depth-segment-frame-limit').fill(String(input.segmentFrameLimit ?? 1000))
  await form.getByTestId('depth-segment-overlap-frames').fill(String(input.segmentOverlapFrames ?? 0))
  await form
    .getByTestId('depth-camera-motion')
    .fill(input.cameraMotion === undefined ? '' : JSON.stringify(input.cameraMotion))
}

export async function submitDepthForm(page: Page): Promise<void> {
  await page.getByTestId('depth-submit-button').click()
}

export async function expectAction(page: Page, expected: { state: string; code?: string }): Promise<string> {
  const status = page.getByTestId('depth-action-status')
  await expect(status).toHaveAttribute('data-state', expected.state, { timeout: 30_000 })
  if (expected.code !== undefined) {
    await expect(status).toHaveAttribute('data-code', expected.code)
  }
  return (await status.getAttribute('data-job-id')) ?? ''
}

export async function waitForJobDetail(page: Page, wait: JobDetailWait): Promise<string> {
  const detail = page.getByTestId('depth-job-detail')
  await expect(detail).toBeVisible({ timeout: 30_000 })
  if (wait.jobId !== undefined) await expect(detail).toHaveAttribute('data-job-id', wait.jobId)
  if (wait.profileKey !== undefined) {
    await expect(detail).toHaveAttribute('data-profile-key', wait.profileKey)
  }
  if (wait.status !== undefined)
    await expect(detail).toHaveAttribute('data-status', wait.status, { timeout: 30_000 })
  const jobId = (await detail.getAttribute('data-job-id')) ?? ''
  assert.ok(jobId)
  return jobId
}

export async function selectDepthJob(page: Page, jobId: string): Promise<void> {
  const item = page.locator(`[data-testid="depth-job-item"][data-job-id="${jobId}"]`)
  await expect(item).toBeVisible({ timeout: 15_000 })
  await item.click()
  await expect(page.getByTestId('depth-job-detail')).toHaveAttribute('data-job-id', jobId)
}

export async function expectPendingUi(
  page: Page,
  canWrite: boolean,
  trigger: 'canvas' | 'remake' = 'canvas',
): Promise<void> {
  const detail = page.getByTestId('depth-job-detail')
  await expect(detail).toHaveAttribute('data-status', 'pending')
  await expect(detail).toHaveAttribute('data-state', 'pending')
  await expect(detail).toHaveAttribute('data-video-available', 'false')
  await expect(detail).toHaveAttribute(
    'data-writeback-status',
    trigger === 'remake' ? 'not_applicable' : 'pending',
  )
  await expect(page.getByTestId('depth-writeback-status')).toContainText(
    trigger === 'remake' ? '复刻入口不回写画布（参考片来源）' : '等待完成后回写画布',
  )
  await expect(page.getByTestId('depth-job-outcome')).toHaveAttribute('data-state', 'pending')
  await expect(page.getByTestId('depth-job-outcome')).toContainText('等待中')
  await expect(page.getByTestId('depth-result')).toHaveCount(0)
  await expect(page.getByTestId('depth-video-block')).toHaveCount(0)
  const reconcile = page.getByTestId('depth-reconcile-button')
  const cancel = page.getByTestId('depth-cancel-button')
  if (canWrite) {
    await expect(reconcile).toBeEnabled()
    await expect(cancel).toBeEnabled()
  } else {
    await expect(reconcile).toBeDisabled()
    await expect(cancel).toBeDisabled()
  }
}

export async function expectBlockedJobOutcome(page: Page, input: BlockedOutcome): Promise<void> {
  const detail = page.getByTestId('depth-job-detail')
  await expect(detail).toHaveAttribute('data-status', input.status)
  const state = input.status === 'failed' ? 'error' : input.status
  await expect(detail).toHaveAttribute('data-state', state)
  await expect(detail).toHaveAttribute('data-video-available', 'false')
  await expect(detail).toHaveAttribute('data-writeback-status', input.writebackStatus)
  const outcome = page.getByTestId('depth-job-outcome')
  await expect(outcome).toHaveAttribute('data-state', input.status)
  await expect(outcome).toHaveAttribute('data-code', input.code)
  if (input.reason !== undefined) await expect(outcome).toHaveAttribute('data-reason', input.reason)
  await expect(outcome).toContainText(input.message)
  await expect(page.getByTestId('depth-result')).toHaveCount(0)
  await expect(page.getByTestId('depth-video-block')).toHaveCount(0)
  await expect(page.getByTestId('depth-video-download')).toHaveCount(0)
}

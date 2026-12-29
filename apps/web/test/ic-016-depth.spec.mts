import assert from 'node:assert/strict'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  IC016_EMAIL,
  REMAKE_ASSET,
  REMAKE_REFERENCE,
  REMAKE_SHA,
  REMAKE_VERSION,
  SOURCE_ASSET,
  SOURCE_SHA,
  SOURCE_VERSION,
  canvasVersionMap,
  createDepthCanvas,
  depthJobById,
  setupDepthRuntime,
  type DepthJobView,
  type DepthRuntime,
} from './support/ic-016-depth-runtime.mts'
import {
  captureScreenshot,
  expectAction,
  expectBlockedJobOutcome,
  expectPendingUi,
  fillDepthForm,
  loginAs,
  openCanvasWorkbench,
  openRemakeWorkbench,
  selectCanvasInWorkbench,
  selectDepthJob,
  submitDepthForm,
  waitForJobDetail,
  type DepthFormInput,
} from './support/ic-016-depth-ui.mts'
import {
  expectInitialCanvasUi,
  expectUntouchedCanvas,
  expectWrittenCanvasUi,
  verifySucceededJob,
  verifyVideoDownload,
} from './support/ic-016-depth-assertions.mts'
import { captureClientActionLayouts } from './support/client-action-lifecycle-evidence.mts'

async function applyTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((nextTheme) => {
    window.localStorage.setItem('optisensus.theme', nextTheme)
    document.documentElement.dataset.theme = nextTheme
    document.documentElement.style.colorScheme = nextTheme
  }, theme)
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
}

let runtime: DepthRuntime

test.beforeAll(async () => {
  runtime = await setupDepthRuntime()
})

test.afterAll(async () => {
  await runtime?.close()
})

async function blockLocal(page: Page, depthRuntime: DepthRuntime): Promise<string[]> {
  const blocked: string[] = []
  await blockExternal(page, depthRuntime.services.webBase, blocked, [
    depthRuntime.services.platformUrl,
    depthRuntime.services.assets.url,
  ])
  return blocked
}

async function submitPendingDepth(
  page: Page,
  form: DepthFormInput,
  trigger: 'canvas' | 'remake' = 'canvas',
): Promise<string> {
  await fillDepthForm(page, form)
  await submitDepthForm(page)
  const jobId = await expectAction(page, { state: 'pending', code: '' })
  assert.ok(jobId)
  await waitForJobDetail(page, { jobId, status: 'pending' })
  await expectPendingUi(page, true, trigger)
  return jobId
}

async function reconcilePendingToSuccess(page: Page, pendingJobId: string): Promise<string> {
  await page.getByTestId('depth-reconcile-button').click()
  const statusJobId = await expectAction(page, { state: 'success', code: '' })
  assert.equal(statusJobId, pendingJobId)
  return waitForJobDetail(page, { jobId: pendingJobId, status: 'succeeded' })
}

function assertTrackedJob(job: DepthJobView): void {
  const result = job.result
  assert.ok(result)
  assert.equal(result.frameCount, 6)
  assert.equal(result.frameIntervalMs, 100)
  assert.deepEqual(result.dimensions, { width: 32, height: 18 })
  assert.equal(result.reorderedFrames, 0)
  assert.deepEqual(result.seam, {
    segmentCount: 2,
    boundaryCount: 1,
    overlapFrames: 1,
    fusedFrames: 1,
  })
  assert.equal(result.trajectory.algorithm, 'depth-centroid-v1')
  assert.equal(result.trajectory.sourceFrameCount, 6)
  assert.equal(result.trajectory.trackedFrames, 6)
  assert.equal(result.trajectory.cameraCompensated, true)
  assert.deepEqual(
    result.trajectory.keys.map((key) => key.frameIndex),
    [0, 2, 4, 5],
  )
  for (const key of result.trajectory.keys) {
    assert.ok(Math.abs(key.dx) < 1e-6)
    assert.ok(Math.abs(key.dy) < 1e-6)
  }
  assert.equal(result.depthVideo.contentType, 'video/x-msvideo')
  assert.equal(result.depthVideo.width, 256)
  assert.equal(result.depthVideo.height, 144)
  assert.equal(result.depthVideo.frameCount, 6)
  assert.equal(result.depthVideo.durationMs, 600)
  assert.ok(result.depthVideo.bytes > 0)
  assert.match(result.depthVideo.sha256, /^[0-9a-f]{64}$/u)
}

function assertRemakeJob(job: DepthJobView): void {
  const result = job.result
  assert.ok(result)
  assert.equal(job.trigger, 'remake')
  assert.equal(job.profileKey, 'depth-track-async')
  assert.equal(job.referenceId, REMAKE_REFERENCE)
  assert.equal(job.canvasId, null)
  assert.equal(job.sourceNodeId, null)
  assert.equal(job.canvasBaseVersion, null)
  assert.deepEqual(job.writeback, { status: 'not_applicable', reason: 'remake_reference' })
  assert.deepEqual(job.source, {
    assetId: REMAKE_ASSET,
    versionId: REMAKE_VERSION,
    sha256: REMAKE_SHA,
    mediaType: 'video/mp4',
  })
  assert.deepEqual(result.source, {
    assetVersionId: REMAKE_VERSION,
    digest: REMAKE_SHA,
    mediaType: 'video/mp4',
  })
  assert.equal(result.frameCount, 5)
  assert.equal(result.frameIntervalMs, 120)
  assert.deepEqual(result.dimensions, { width: 32, height: 18 })
  assert.equal(result.trajectory.trackedFrames, 5)
  assert.equal(result.trajectory.cameraCompensated, true)
  assert.equal(result.trajectory.algorithm, 'depth-centroid-v1')
  assert.deepEqual(
    result.trajectory.keys.map((key) => key.frameIndex),
    [0, 2, 4],
  )
  assert.equal(result.depthVideo.durationMs, 600)
  assert.equal(result.depthVideo.width, 256)
  assert.equal(result.depthVideo.height, 144)
}

test('画布同步深度：相机补偿、完整轨迹、视频下载与原子回写刷新保留', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 同步轨迹成功')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  await expectInitialCanvasUi(page, runtime, canvas)
  await fillDepthForm(page, {
    profileKey: 'depth-track',
    frameCount: 6,
    frameIntervalMs: 100,
    segmentFrameLimit: 4,
    segmentOverlapFrames: 1,
    cameraMotion: [
      { frame: 0, dx: 0, dy: 0 },
      { frame: 5, dx: 0.3125, dy: 0 },
    ],
  })
  await submitDepthForm(page)
  const statusJobId = await expectAction(page, { state: 'success', code: '' })
  assert.ok(statusJobId)
  const jobId = await waitForJobDetail(page, { jobId: statusJobId, status: 'succeeded' })
  const job = await depthJobById(runtime, jobId)
  assert.equal(job.status, 'succeeded')
  assert.equal(job.trigger, 'canvas')
  assert.deepEqual(job.source, {
    assetId: SOURCE_ASSET,
    versionId: SOURCE_VERSION,
    sha256: SOURCE_SHA,
    mediaType: 'video/mp4',
  })
  assertTrackedJob(job)
  await verifySucceededJob(page, job)
  await expect(page.getByTestId('depth-writeback-status')).toHaveAttribute('data-status', 'written')
  await expect(page.getByTestId('depth-writeback-status')).toContainText(
    `已原子回写画布 ${canvas.id}：v1 → v2`,
  )
  await expectWrittenCanvasUi({ page, runtime, canvasId: canvas.id, version: 2, job })
  await verifyVideoDownload(page, job)
  await captureScreenshot(page, '01-canvas-sync-success.png')
  await page.reload({ waitUntil: 'networkidle' })
  await selectCanvasInWorkbench(page, runtime, canvas.id)
  await selectDepthJob(page, jobId)
  await verifySucceededJob(page, job)
  await expectWrittenCanvasUi({ page, runtime, canvasId: canvas.id, version: 2, job })
  await expect(page.getByTestId('depth-cancel-button')).toBeDisabled()
  await expect(page.getByTestId('depth-reconcile-button')).toBeDisabled()
  expect(blocked).toEqual([])
})

test('画布乱序回执按源帧重排成功并回写', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 乱序源帧')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  await fillDepthForm(page, { profileKey: 'depth-unordered', frameCount: 3, frameIntervalMs: 100 })
  await submitDepthForm(page)
  const statusJobId = await expectAction(page, { state: 'success', code: '' })
  assert.ok(statusJobId)
  const jobId = await waitForJobDetail(page, { jobId: statusJobId, status: 'succeeded' })
  const job = await depthJobById(runtime, jobId)
  const result = job.result
  assert.ok(result)
  assert.equal(result.reorderedFrames, 2)
  assert.deepEqual(result.dimensions, { width: 2, height: 2 })
  assert.equal(result.trajectory.trackedFrames, 3)
  assert.equal(result.trajectory.cameraCompensated, false)
  assert.equal(result.depthVideo.durationMs, 300)
  assert.equal(result.depthVideo.width, 256)
  assert.equal(result.depthVideo.height, 256)
  await verifySucceededJob(page, job)
  await expect(page.getByTestId('depth-result-reordered')).toHaveText('2')
  await expect(page.getByTestId('depth-result-camera')).toHaveText('未补偿')
  await expectWrittenCanvasUi({ page, runtime, canvasId: canvas.id, version: 2, job })
  await verifyVideoDownload(page, job)
  await captureScreenshot(page, '02-canvas-unordered.png')
  expect(blocked).toEqual([])
})

test('画布异步任务：待协调不显示成功，协调成功后补偿相机运动并回写', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 异步轨迹回写')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  const pendingJobId = await submitPendingDepth(page, {
    profileKey: 'depth-async',
    frameCount: 3,
    frameIntervalMs: 100,
    cameraMotion: [
      { frame: 0, dx: 0, dy: 0 },
      { frame: 2, dx: 0.1, dy: 0.05 },
    ],
  })
  const pending = await depthJobById(runtime, pendingJobId)
  assert.equal(pending.status, 'pending')
  assert.equal(pending.result, null)
  assert.equal(pending.writeback, null)
  assert.equal(pending.videoAvailable, false)
  await expectUntouchedCanvas(page, runtime, canvas.id)
  await captureScreenshot(page, '03-canvas-async-pending.png')
  const jobId = await reconcilePendingToSuccess(page, pendingJobId)
  const job = await depthJobById(runtime, jobId)
  const result = job.result
  assert.equal(job.status, 'succeeded')
  assert.ok(result)
  assert.equal(result.frameCount, 3)
  assert.equal(result.frameIntervalMs, 100)
  assert.equal(result.depthVideo.durationMs, 300)
  assert.equal(result.trajectory.trackedFrames, 3)
  assert.equal(result.trajectory.cameraCompensated, true)
  assert.equal(result.trajectory.algorithm, 'depth-centroid-v1')
  await verifySucceededJob(page, job)
  await expect(page.getByTestId('depth-writeback-status')).toHaveAttribute('data-status', 'written')
  await expectWrittenCanvasUi({ page, runtime, canvasId: canvas.id, version: 2, job })
  await captureScreenshot(page, '04-canvas-async-reconciled.png')
  expect(blocked).toEqual([])
})

test('画布取消待处理任务：取消不回写，刷新后仍为已取消', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 取消不回写')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  const pendingJobId = await submitPendingDepth(page, { profileKey: 'depth-async', frameCount: 3 })
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await page.getByTestId('depth-cancel-button').click()
  const statusJobId = await expectAction(page, { state: 'cancelled', code: 'DEPTH_CANCELLED' })
  assert.equal(statusJobId, pendingJobId)
  const jobId = await waitForJobDetail(page, { jobId: pendingJobId, status: 'cancelled' })
  const expected = {
    status: 'cancelled',
    code: 'DEPTH_CANCELLED',
    reason: 'cancelled',
    writebackStatus: 'none',
    message: '深度任务已取消，未回写画布',
  }
  await expectBlockedJobOutcome(page, expected)
  await expect(page.getByTestId('depth-reconcile-button')).toBeDisabled()
  await expect(page.getByTestId('depth-cancel-button')).toBeDisabled()
  const job = await depthJobById(runtime, jobId)
  assert.equal(job.status, 'cancelled')
  assert.equal(job.result, null)
  assert.equal(job.writeback, null)
  assert.equal(job.error?.code, 'DEPTH_CANCELLED')
  assert.ok(
    runtime.services.modelSimulator.operations
      .slice(operationsBefore)
      .some((operation) => operation.kind === 'cancel'),
  )
  await expectUntouchedCanvas(page, runtime, canvas.id)
  await captureScreenshot(page, '05-canvas-cancelled.png')
  await page.reload({ waitUntil: 'networkidle' })
  await selectCanvasInWorkbench(page, runtime, canvas.id)
  await selectDepthJob(page, jobId)
  await expectBlockedJobOutcome(page, expected)
  await expect(page.getByTestId('depth-cancel-button')).toBeDisabled()
  await expectUntouchedCanvas(page, runtime, canvas.id)
  expect(blocked).toEqual([])
})

test('画布取消不支持模型：记录取消失败码，仍不回写画布', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 取消不支持')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  const pendingJobId = await submitPendingDepth(page, { profileKey: 'depth-nocancel', frameCount: 3 })
  await page.getByTestId('depth-cancel-button').click()
  const statusJobId = await expectAction(page, { state: 'cancelled', code: 'DEPTH_CANCELLED' })
  assert.equal(statusJobId, pendingJobId)
  const jobId = await waitForJobDetail(page, { jobId: pendingJobId, status: 'cancelled' })
  await expectBlockedJobOutcome(page, {
    status: 'cancelled',
    code: 'DEPTH_CANCELLED',
    reason: 'cancelled',
    writebackStatus: 'none',
    message: '深度任务已取消，未回写画布',
  })
  const invocation = page.getByTestId('depth-invocation')
  await expect(invocation).toHaveCount(1)
  await expect(invocation).toHaveAttribute('data-cancel-error-code', 'MODEL_CANCEL_UNSUPPORTED')
  await expect(invocation).toHaveAttribute('data-status', 'pending')
  await expect(page.getByTestId('depth-invocation-cancel-error')).toContainText('MODEL_CANCEL_UNSUPPORTED')
  const job = await depthJobById(runtime, jobId)
  assert.equal(job.status, 'cancelled')
  assert.equal(job.invocations[0]?.cancelErrorCode, 'MODEL_CANCEL_UNSUPPORTED')
  assert.equal(job.invocations[0]?.status, 'pending')
  assert.equal(job.result, null)
  assert.equal(job.writeback, null)
  await expectUntouchedCanvas(page, runtime, canvas.id)
  await captureScreenshot(page, '06-canvas-cancel-unsupported.png')
  expect(blocked).toEqual([])
})

test('复刻页异步深度：完整轨迹、相机运动、视频下载且不回写画布', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const versionsBefore = await canvasVersionMap(runtime)
  await loginAs(page, runtime, IC016_EMAIL)
  await openRemakeWorkbench(page, runtime)
  const panel = page.getByTestId('remake-depth-job-panel')
  await expect(panel).toHaveAttribute('data-trigger', 'remake')
  await expect(page.getByTestId('depth-target-reference')).toHaveText(REMAKE_REFERENCE)
  await expect(page.getByTestId('depth-target-source-label')).toHaveText('合成参考片.mp4')
  await expect(page.getByTestId('depth-target-asset')).toHaveText(REMAKE_ASSET)
  await expect(page.getByTestId('depth-target-version')).toHaveText(REMAKE_VERSION)
  const pendingJobId = await submitPendingDepth(
    page,
    {
      profileKey: 'depth-track-async',
      frameCount: 5,
      frameIntervalMs: 120,
      cameraMotion: [
        { frame: 0, dx: 0, dy: 0 },
        { frame: 4, dx: 0.25, dy: 0 },
      ],
    },
    'remake',
  )
  const pending = await depthJobById(runtime, pendingJobId)
  assert.equal(pending.trigger, 'remake')
  assert.equal(pending.status, 'pending')
  assert.equal(pending.referenceId, REMAKE_REFERENCE)
  assert.equal(pending.canvasId, null)
  assert.equal(pending.result, null)
  assert.equal(pending.writeback, null)
  await captureScreenshot(page, '07-remake-async-pending.png')
  const jobId = await reconcilePendingToSuccess(page, pendingJobId)
  const job = await depthJobById(runtime, jobId)
  assertRemakeJob(job)
  await verifySucceededJob(page, job)
  await expect(page.getByTestId('depth-writeback-status')).toHaveAttribute('data-status', 'not_applicable')
  await expect(page.getByTestId('depth-writeback-status')).toContainText('复刻入口不回写画布（参考片来源）')
  await verifyVideoDownload(page, job)
  expect(await canvasVersionMap(runtime)).toEqual(versionsBefore)
  await captureScreenshot(page, '08-remake-async-success.png')
  await captureClientActionLayouts(page, {
    targetTestId: 'remake-depth-job-panel',
    filenamePrefix: 'remake-depth-job-panel',
    applyTheme,
  })
  expect(blocked).toEqual([])
})

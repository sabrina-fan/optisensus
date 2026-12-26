import assert from 'node:assert/strict'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  IC016_EMAIL,
  canvasDepthSubmitBody,
  createDepthCanvas,
  depthJobById,
  setupDepthRuntime,
  submitDepthApi,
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
  selectCanvasInWorkbench,
  selectDepthJob,
  submitDepthForm,
  waitForJobDetail,
} from './support/ic-016-depth-ui.mts'
import { expectUntouchedCanvas, verifySucceededJob } from './support/ic-016-depth-assertions.mts'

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

function assertFailedJob(job: DepthJobView, code: string): void {
  assert.equal(job.status, 'failed')
  assert.equal(job.result, null)
  assert.equal(job.writeback, null)
  assert.equal(job.videoAvailable, false)
  assert.equal(job.error?.code, code)
}

async function expectViewerCanvasUi(page: Page, canvasId: string): Promise<void> {
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '2')
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('3')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('2')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('2')
  await expect(page.getByTestId('depth-target-canvas')).toContainText(canvasId)
  await expect(page.getByTestId('canvas-depth-readonly')).toBeVisible()
  await expect(page.getByTestId('depth-readonly-hint')).toBeVisible()
  await expect(page.getByTestId('depth-submit-button')).toBeDisabled()
  await expect(page.getByTestId('depth-profile-key')).toBeDisabled()
  await expect(page.getByTestId('depth-frame-count')).toBeDisabled()
  await expect(page.getByTestId('depth-source-select')).toBeDisabled()
}

test('缺帧失败：不显示成功、无视频且不回写画布', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 缺帧失败')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  await fillDepthForm(page, { profileKey: 'depth-missing', frameCount: 3, frameIntervalMs: 100 })
  await submitDepthForm(page)
  const statusJobId = await expectAction(page, {
    state: 'error',
    code: 'MODEL_DEPTH_FRAMES_INVALID',
  })
  assert.ok(statusJobId)
  const jobId = await waitForJobDetail(page, { jobId: statusJobId, status: 'failed' })
  await expectBlockedJobOutcome(page, {
    status: 'failed',
    code: 'MODEL_DEPTH_FRAMES_INVALID',
    writebackStatus: 'none',
    message: '模型返回的深度帧缺失或不完整，未生成轨迹与回写',
  })
  assertFailedJob(await depthJobById(runtime, jobId), 'MODEL_DEPTH_FRAMES_INVALID')
  await expectUntouchedCanvas(page, runtime, canvas.id)
  await captureScreenshot(page, '09-canvas-frames-missing.png')
  await page.reload({ waitUntil: 'networkidle' })
  await selectCanvasInWorkbench(page, runtime, canvas.id)
  await selectDepthJob(page, jobId)
  await expect(page.getByTestId('depth-job-detail')).toHaveAttribute('data-status', 'failed')
  await expect(page.getByTestId('depth-result')).toHaveCount(0)
  await expectUntouchedCanvas(page, runtime, canvas.id)
  expect(blocked).toEqual([])
})

test('分段接缝缺帧：422 显式失败并保留失败任务，不回写画布', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 接缝缺帧')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  await fillDepthForm(page, {
    profileKey: 'depth-track-seam-missing',
    frameCount: 6,
    frameIntervalMs: 100,
    segmentFrameLimit: 4,
    segmentOverlapFrames: 1,
  })
  await submitDepthForm(page)
  const rejectedJobId = await expectAction(page, {
    state: 'error',
    code: 'DEPTH_SEAM_INVALID',
  })
  assert.equal(rejectedJobId, '')
  await expect(page.getByTestId('depth-action-status')).toContainText('分段接缝不连续')
  const jobId = await waitForJobDetail(page, {
    profileKey: 'depth-track-seam-missing',
    status: 'failed',
  })
  await expectBlockedJobOutcome(page, {
    status: 'failed',
    code: 'DEPTH_SEAM_INVALID',
    writebackStatus: 'none',
    message: '分段接缝不连续',
  })
  await expect(page.getByTestId('depth-job-detail')).toHaveAttribute('data-segment-count', '2')
  await expect(page.getByTestId('depth-invocation')).toHaveCount(2)
  const job = await depthJobById(runtime, jobId)
  assertFailedJob(job, 'DEPTH_SEAM_INVALID')
  assert.match(job.error?.message ?? '', /^分段接缝不连续：/u)
  await expectUntouchedCanvas(page, runtime, canvas.id)
  await captureScreenshot(page, '10-canvas-seam-invalid.png')
  expect(blocked).toEqual([])
})

test('百炼逐帧深度能力显式阻断：无模型操作、不回写画布', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 百炼阻断')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  const requestsBefore = runtime.services.modelSimulator.requests.length
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await fillDepthForm(page, {
    profileKey: 'depth-bailian',
    frameCount: 3,
    frameIntervalMs: 100,
  })
  await submitDepthForm(page)
  const rejectedJobId = await expectAction(page, {
    state: 'error',
    code: 'MODEL_DEPTH_UNSUPPORTED',
  })
  assert.equal(rejectedJobId, '')
  await expect(page.getByTestId('depth-action-status')).toContainText('模型供应商不支持逐帧深度输出')
  const jobId = await waitForJobDetail(page, { profileKey: 'depth-bailian', status: 'failed' })
  await expectBlockedJobOutcome(page, {
    status: 'failed',
    code: 'MODEL_DEPTH_UNSUPPORTED',
    writebackStatus: 'none',
    message: '模型供应商不支持逐帧深度输出',
  })
  assertFailedJob(await depthJobById(runtime, jobId), 'MODEL_DEPTH_UNSUPPORTED')
  assert.equal(runtime.services.modelSimulator.operations.length, operationsBefore)
  const calls = runtime.services.modelSimulator.requests.slice(requestsBefore)
  assert.deepEqual(
    calls.map(({ method, path }) => [method, path]),
    [
      ['GET', '/v1/models/capabilities'],
      ['POST', '/v1/models/invocations'],
    ],
  )
  assert.equal(new URLSearchParams(calls[0]!.search).get('purpose'), 'vision.depth')
  assert.equal((calls[1]!.body as { purpose: string }).purpose, 'vision.depth')
  await expectUntouchedCanvas(page, runtime, canvas.id)
  await captureScreenshot(page, '11-canvas-bailian-blocked.png')
  expect(blocked).toEqual([])
})

test('超时不回写：协调超过截止时间后显式失败，取消调用并保持画布不变', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 超时不回写')
  await loginAs(page, runtime, IC016_EMAIL)
  await openCanvasWorkbench(page, runtime, canvas.id)
  await fillDepthForm(page, {
    profileKey: 'depth-async',
    frameCount: 3,
    frameIntervalMs: 100,
  })
  await submitDepthForm(page)
  const pendingJobId = await expectAction(page, { state: 'pending', code: '' })
  assert.ok(pendingJobId)
  await waitForJobDetail(page, { jobId: pendingJobId, status: 'pending' })
  await expectPendingUi(page, true)
  const pending = await depthJobById(runtime, pendingJobId)
  const waitMs = Math.max(0, new Date(pending.deadlineAt).getTime() - Date.now() + 350)
  await page.waitForTimeout(waitMs)
  const operationsBefore = runtime.services.modelSimulator.operations.length
  await page.getByTestId('depth-reconcile-button').click()
  const settledJobId = await expectAction(page, {
    state: 'timed_out',
    code: 'DEPTH_JOB_TIMEOUT',
  })
  assert.equal(settledJobId, pendingJobId)
  const jobId = await waitForJobDetail(page, { jobId: pendingJobId, status: 'timed_out' })
  await expectBlockedJobOutcome(page, {
    status: 'timed_out',
    code: 'DEPTH_JOB_TIMEOUT',
    reason: 'deadline_exceeded',
    writebackStatus: 'none',
    message: '深度任务超时，未回写画布',
  })
  await expect(page.getByTestId('depth-reconcile-button')).toBeDisabled()
  await expect(page.getByTestId('depth-cancel-button')).toBeDisabled()
  const job = await depthJobById(runtime, jobId)
  assert.equal(job.status, 'timed_out')
  assert.equal(job.result, null)
  assert.equal(job.writeback, null)
  assert.equal(job.videoAvailable, false)
  assert.deepEqual(job.error, {
    code: 'DEPTH_JOB_TIMEOUT',
    message: '深度任务超时，未回写画布',
    reason: 'deadline_exceeded',
    status: 504,
  })
  assert.equal(job.invocations[0]?.status, 'cancelled')
  assert.ok(
    runtime.services.modelSimulator.operations
      .slice(operationsBefore)
      .some((operation) => operation.kind === 'cancel'),
  )
  await expectUntouchedCanvas(page, runtime, canvas.id)
  await captureScreenshot(page, '12-canvas-timeout.png')
  expect(blocked).toEqual([])
})

test('只读成员可查看成功轨迹、视频与待处理任务，但不能提交、协调或取消', async ({ page }) => {
  const blocked = await blockLocal(page, runtime)
  const canvas = await createDepthCanvas(runtime, 'IC-016 只读验收画布')
  const pending = await submitDepthApi(
    runtime,
    canvasDepthSubmitBody(canvas, { profileKey: 'depth-async', frameCount: 3 }),
  )
  assert.equal(pending.status, 'pending')
  const succeeded = await submitDepthApi(
    runtime,
    canvasDepthSubmitBody(canvas, { profileKey: 'depth-track', frameCount: 3 }),
  )
  assert.equal(succeeded.status, 'succeeded')
  await loginAs(page, runtime, runtime.viewerEmail)
  await openCanvasWorkbench(page, runtime, canvas.id, false)
  await expectViewerCanvasUi(page, canvas.id)
  await selectDepthJob(page, succeeded.id)
  await verifySucceededJob(page, succeeded)
  await expect(page.getByTestId('depth-reconcile-button')).toBeDisabled()
  await expect(page.getByTestId('depth-cancel-button')).toBeDisabled()
  await selectDepthJob(page, pending.id)
  await waitForJobDetail(page, { jobId: pending.id, status: 'pending' })
  await expectPendingUi(page, false)
  await expect(page.getByTestId('depth-submit-button')).toBeDisabled()
  await captureScreenshot(page, '13-viewer-readonly.png')
  expect(blocked).toEqual([])
})

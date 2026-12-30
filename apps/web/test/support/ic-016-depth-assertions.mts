import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import {
  CANVAS_SOURCE_NODE,
  SOURCE_ASSET,
  SOURCE_VERSION,
  assertCanvasShape,
  openDepthCanvas,
  type CanvasView,
  type DepthJobView,
  type DepthRuntime,
} from './ic-016-depth-runtime.mts'

export type WrittenCanvasInput = {
  readonly page: Page
  readonly runtime: DepthRuntime
  readonly canvasId: string
  readonly version: number
  readonly job: DepthJobView
}

export async function expectInitialCanvasUi(
  page: Page,
  runtime: DepthRuntime,
  canvas: CanvasView,
): Promise<void> {
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '1')
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('1')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('0')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('1')
  const panel = page.getByTestId('canvas-depth-panel')
  await expect(panel).toHaveAttribute('data-canvas-id', canvas.id)
  await expect(panel).toHaveAttribute('data-canvas-version', '1')
  await expect(panel).toHaveAttribute('data-project-id', runtime.projectId)
  await expect(page.getByTestId('depth-target-canvas')).toContainText(canvas.id)
  await expect(page.getByTestId('depth-target-source-node')).toContainText(CANVAS_SOURCE_NODE)
  await expect(page.getByTestId('depth-target-asset')).toHaveText(SOURCE_ASSET)
  await expect(page.getByTestId('depth-target-version')).toHaveText(SOURCE_VERSION)
}

export async function expectUntouchedCanvas(
  page: Page,
  runtime: DepthRuntime,
  canvasId: string,
): Promise<void> {
  await assertCanvasShape(runtime, canvasId, { version: 1, nodes: 1, edges: 0, media: 1 })
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvasId)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '1')
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('1')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('0')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('1')
  await expect(page.getByTestId('canvas-depth-panel')).toHaveAttribute('data-canvas-version', '1')
}

async function assertWrittenCanvasApi(input: WrittenCanvasInput): Promise<void> {
  const result = input.job.result
  assert.ok(result)
  const canvas = await openDepthCanvas(input.runtime, input.canvasId)
  assert.equal(canvas.version, input.version)
  assert.equal(canvas.document.nodes.length, 3)
  assert.equal(canvas.document.edges.length, 2)
  assert.equal(canvas.document.media.length, 2)
  const videoId = `depth-video-${input.job.id}`
  const trajectoryId = `depth-trajectory-${input.job.id}`
  const videoNode = canvas.document.nodes.find((node) => node.id === videoId)
  assert.ok(videoNode)
  assert.equal(videoNode.type, 'video')
  assert.equal(videoNode.metadata.derivedKind, 'depth-video')
  assert.equal(videoNode.metadata.status, 'success')
  assert.equal(videoNode.metadata.jobId, input.job.id)
  assert.equal(videoNode.metadata.sourceNodeId, CANVAS_SOURCE_NODE)
  assert.equal(videoNode.metadata.bytes, result.depthVideo.bytes)
  assert.equal(videoNode.metadata.sha256, result.depthVideo.sha256)
  assert.equal(videoNode.metadata.frameCount, result.depthVideo.frameCount)
  assert.equal(videoNode.metadata.frameIntervalMs, result.depthVideo.frameIntervalMs)
  assert.equal(videoNode.metadata.durationMs, result.depthVideo.durationMs)
  const trajectoryNode = canvas.document.nodes.find((node) => node.id === trajectoryId)
  assert.ok(trajectoryNode)
  assert.equal(trajectoryNode.type, 'config')
  assert.equal(trajectoryNode.metadata.derivedKind, 'depth-trajectory')
  assert.equal(trajectoryNode.metadata.status, 'success')
  assert.equal(trajectoryNode.metadata.jobId, input.job.id)
  assert.equal(trajectoryNode.metadata.sourceNodeId, CANVAS_SOURCE_NODE)
  assert.equal(trajectoryNode.metadata.algorithm, result.trajectory.algorithm)
  assert.equal(trajectoryNode.metadata.trackedFrames, result.trajectory.trackedFrames)
  assert.equal(trajectoryNode.metadata.cameraCompensated, result.trajectory.cameraCompensated)
  assert.deepEqual(trajectoryNode.metadata.keys, result.trajectory.keys)
  assert.equal(canvas.document.edges[0]?.fromNodeId, CANVAS_SOURCE_NODE)
  assert.equal(canvas.document.edges[0]?.toNodeId, videoId)
  assert.equal(canvas.document.edges[1]?.fromNodeId, videoId)
  assert.equal(canvas.document.edges[1]?.toNodeId, trajectoryId)
  const media = canvas.document.media.find((entry) => entry.storageKey === `depth_video:${input.job.id}`)
  assert.ok(media)
  assert.equal(media.mimeType, 'video/x-msvideo')
  assert.equal(media.bytes, result.depthVideo.bytes)
  assert.equal(media.sha256, result.depthVideo.sha256)
}

async function expectWrittenCanvasDom(input: WrittenCanvasInput): Promise<void> {
  const { page, canvasId, version, job } = input
  const result = job.result
  assert.ok(result)
  const videoId = `depth-video-${job.id}`
  const trajectoryId = `depth-trajectory-${job.id}`
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvasId)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', String(version))
  await expect(page.getByTestId('canvas-version')).toHaveText(`v${version}`)
  await expect(page.getByTestId('canvas-depth-panel')).toHaveAttribute('data-canvas-version', String(version))
  await expect(page.getByTestId('canvas-node-count')).toHaveText('3')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('2')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('2')
  const inventory = page.getByText('节点、连线与媒体明细', { exact: true })
  if (!(await page.getByTestId('canvas-nodes-section').isVisible())) await inventory.click()
  const videoNode = page.locator(`[data-testid="canvas-node"][data-node-id="${videoId}"]`)
  await expect(videoNode).toBeVisible()
  await expect(videoNode).toHaveAttribute('data-node-type', 'video')
  const trajectoryNode = page.locator(`[data-testid="canvas-node"][data-node-id="${trajectoryId}"]`)
  await expect(trajectoryNode).toBeVisible()
  await expect(trajectoryNode).toHaveAttribute('data-node-type', 'config')
  const sourceEdge = page.locator(`[data-testid="canvas-edge"][data-edge-id="depth-video-edge-${job.id}"]`)
  await expect(sourceEdge).toHaveAttribute('data-from', CANVAS_SOURCE_NODE)
  await expect(sourceEdge).toHaveAttribute('data-to', videoId)
  const media = page.locator(`[data-testid="canvas-media-item"][data-storage-key="depth_video:${job.id}"]`)
  await expect(media).toHaveAttribute('data-mime-type', 'video/x-msvideo')
  await expect(media).toHaveAttribute('data-sha256', result.depthVideo.sha256)
  await expect(media).toHaveAttribute('data-bytes', String(result.depthVideo.bytes))
}

export async function expectWrittenCanvasUi(input: WrittenCanvasInput): Promise<void> {
  await assertWrittenCanvasApi(input)
  await expectWrittenCanvasDom(input)
}

async function expectTrajectoryRows(page: Page, job: DepthJobView): Promise<void> {
  const result = job.result
  assert.ok(result)
  const keys = result.trajectory.keys
  const rows = page.getByTestId('depth-trajectory-key')
  await expect(rows).toHaveCount(keys.length)
  for (const [index, key] of keys.entries()) {
    const row = rows.nth(index)
    await expect(row).toHaveAttribute('data-frame-index', String(key.frameIndex))
    await expect(row).toHaveAttribute('data-dx', String(key.dx))
    await expect(row).toHaveAttribute('data-dy', String(key.dy))
    await expect(row).toHaveAttribute('data-weight', String(key.weight))
    await expect(row).toHaveAttribute('data-angle', String(key.angle))
  }
}

async function expectSucceededDetail(page: Page, job: DepthJobView): Promise<void> {
  const result = job.result
  assert.ok(result)
  const detail = page.getByTestId('depth-job-detail')
  await expect(detail).toHaveAttribute('data-job-id', job.id)
  await expect(detail).toHaveAttribute('data-status', 'succeeded')
  await expect(detail).toHaveAttribute('data-state', 'success')
  await expect(detail).toHaveAttribute('data-trigger', job.trigger)
  await expect(detail).toHaveAttribute('data-profile-key', job.profileKey)
  await expect(detail).toHaveAttribute('data-frame-count', String(job.frameCount))
  await expect(detail).toHaveAttribute('data-frame-interval-ms', String(job.frameIntervalMs))
  await expect(detail).toHaveAttribute('data-segment-count', String(job.segmentCount))
  await expect(detail).toHaveAttribute('data-reordered-frames', String(result.reorderedFrames))
  await expect(detail).toHaveAttribute('data-camera-compensated', String(result.trajectory.cameraCompensated))
  await expect(detail).toHaveAttribute('data-tracked-frames', String(result.trajectory.trackedFrames))
  await expect(detail).toHaveAttribute('data-source-frame-count', String(result.trajectory.sourceFrameCount))
  await expect(detail).toHaveAttribute('data-video-available', 'true')
  await expect(page.getByTestId('depth-job-status')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('depth-job-status')).toHaveAttribute('data-state', 'success')
}

async function expectResultPanel(page: Page, job: DepthJobView): Promise<void> {
  const result = job.result
  assert.ok(result)
  const panel = page.getByTestId('depth-result')
  await expect(panel).toHaveAttribute('data-frame-count', String(result.frameCount))
  await expect(panel).toHaveAttribute('data-frame-interval-ms', String(result.frameIntervalMs))
  await expect(panel).toHaveAttribute('data-tracked-frames', String(result.trajectory.trackedFrames))
  await expect(panel).toHaveAttribute('data-source-frame-count', String(result.trajectory.sourceFrameCount))
  await expect(panel).toHaveAttribute('data-camera-compensated', String(result.trajectory.cameraCompensated))
  await expect(panel).toHaveAttribute('data-reordered-frames', String(result.reorderedFrames))
  await expect(panel).toHaveAttribute('data-segment-count', String(result.segmentCount))
  await expect(panel).toHaveAttribute('data-algorithm', result.trajectory.algorithm)
  await expect(panel).toHaveAttribute('data-video-content-type', result.depthVideo.contentType)
  await expect(panel).toHaveAttribute('data-video-bytes', String(result.depthVideo.bytes))
  await expect(panel).toHaveAttribute('data-video-sha256', result.depthVideo.sha256)
  await expect(panel).toHaveAttribute('data-video-duration-ms', String(result.depthVideo.durationMs))
  await expect(panel).toHaveAttribute('data-video-frame-count', String(result.depthVideo.frameCount))
  await expect(page.getByTestId('depth-result-timeline')).toHaveText(
    `${result.frameCount} 帧 · ${result.frameIntervalMs} ms · 时长 ${result.frameCount * result.frameIntervalMs} ms`,
  )
  await expect(page.getByTestId('depth-result-dimensions')).toHaveText(
    `${result.dimensions.width}×${result.dimensions.height}`,
  )
  await expect(page.getByTestId('depth-result-reordered')).toHaveText(String(result.reorderedFrames))
  await expect(page.getByTestId('depth-result-seam')).toHaveText(
    `${result.seam.segmentCount} 段 · ${result.seam.boundaryCount} 接缝 · 重叠 ${result.seam.overlapFrames} 帧 · 融合 ${result.seam.fusedFrames} 帧`,
  )
  await expect(page.getByTestId('depth-result-tracked')).toHaveText(
    `已跟踪 ${result.trajectory.trackedFrames} / ${result.trajectory.sourceFrameCount} 帧`,
  )
  await expect(page.getByTestId('depth-result-camera')).toHaveText(
    result.trajectory.cameraCompensated ? '已补偿' : '未补偿',
  )
  await expect(page.getByTestId('depth-result-video')).toHaveText(
    `${result.depthVideo.width}×${result.depthVideo.height} · ${result.depthVideo.bytes} B · 时长 ${result.depthVideo.durationMs} ms`,
  )
}

async function expectVideoBlock(page: Page, job: DepthJobView): Promise<void> {
  const result = job.result
  assert.ok(result)
  const block = page.getByTestId('depth-video-block')
  const error = page.getByTestId('depth-video-error')
  await expect(block.or(error)).toBeVisible({ timeout: 30_000 })
  if (await error.isVisible()) {
    await test.info().attach('深度视频下载错误', {
      body: await error.screenshot(),
      contentType: 'image/png',
    })
    assert.fail(`深度视频下载失败：${await error.getAttribute('data-code')} · ${await error.innerText()}`)
  }
  await expect(block).toHaveAttribute('data-ready', 'true')
  await expect(block).toHaveAttribute('data-file-name', `depth-${job.id}.avi`)
  await expect(block).toHaveAttribute('data-sha256', result.depthVideo.sha256)
  await expect(block).toHaveAttribute('data-frames', String(result.depthVideo.frameCount))
  await expect(block).toHaveAttribute('data-interval-ms', String(result.depthVideo.frameIntervalMs))
  await expect(block).toHaveAttribute('data-bytes', String(result.depthVideo.bytes))
  await expect(page.getByTestId('depth-video-meta')).toContainText(result.depthVideo.sha256)
  await expect(page.getByTestId('depth-video-preview')).toHaveAttribute('src', /^blob:/u)
  await expect(page.getByTestId('depth-video-download')).toHaveAttribute('href', /^blob:/u)
  await expect(page.getByTestId('depth-video-download')).toHaveAttribute('download', `depth-${job.id}.avi`)
}

export async function verifyVideoDownload(page: Page, job: DepthJobView): Promise<void> {
  const result = job.result
  assert.ok(result)
  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('depth-video-download').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe(`depth-${job.id}.avi`)
  const downloadPath = await download.path()
  assert.ok(downloadPath)
  const bytes = await readFile(downloadPath)
  assert.equal(bytes.length, result.depthVideo.bytes)
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF')
  assert.equal(bytes.subarray(8, 12).toString('ascii'), 'AVI ')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), result.depthVideo.sha256)
}

export async function verifySucceededJob(page: Page, job: DepthJobView): Promise<void> {
  await expectSucceededDetail(page, job)
  await expectResultPanel(page, job)
  await expectTrajectoryRows(page, job)
  await expectVideoBlock(page, job)
}

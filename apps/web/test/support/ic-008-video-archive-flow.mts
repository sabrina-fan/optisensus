import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page } from '@playwright/test'
import {
  IC008_ASSETS,
  IC008_MODELS,
  holdRequestsOf,
  projectAssetCount,
  readArchivedAsset,
  readArchivedVersionLink,
  submitInvocationsOf,
  type VideoRuntime,
} from './ic-008-video-runtime.mts'
import {
  addReference,
  fillPrompt,
  selectModel,
  type GenerateBodyRecorder,
  type VideoInvocationBefore,
} from './ic-008-video-flow.mts'

export function recordGenerateRequests(page: Page): GenerateBodyRecorder {
  const recorder: GenerateBodyRecorder = { preflightBodies: [], submitBodies: [] }
  page.on('request', (request) => {
    if (request.method() !== 'POST') return
    const path = new URL(request.url()).pathname
    if (path.endsWith('/models/generate/preflight')) {
      recorder.preflightBodies.push(request.postDataJSON())
    }
    if (path.endsWith('/models/generate')) recorder.submitBodies.push(request.postDataJSON())
  })
  return recorder
}

export function assertGeneratedBodies(recorder: GenerateBodyRecorder): void {
  expect(recorder.preflightBodies).toHaveLength(1)
  expect(recorder.submitBodies).toHaveLength(1)
  const body = recorder.submitBodies[0] as Record<string, unknown>
  assert.equal(body.purpose, 'media.generate')
  assert.equal(body.profileKey, IC008_MODELS.full)
  assert.equal(body.kind, 'video')
  assert.equal(body.aspectRatio, '9:16')
  assert.equal(body.count, 1)
  assert.match(String(body.idempotencyKey), /^vid-/u)
  assert.deepEqual(body.parameters, {
    prompt: '合成 IC-008 海边日落镜头',
    negativePrompt: '合成负面词',
    duration: '6',
    aspectRatio: '9:16',
    generateAudio: true,
  })
  assert.deepEqual(body.references, [
    {
      role: 'first_frame',
      assetId: IC008_ASSETS.grid.assetId,
      versionId: IC008_ASSETS.grid.versionId,
    },
    {
      role: 'last_frame',
      assetId: IC008_ASSETS.tail.assetId,
      versionId: IC008_ASSETS.tail.versionId,
    },
    {
      role: 'video_reference',
      assetId: IC008_ASSETS.cuts.assetId,
      versionId: IC008_ASSETS.cuts.versionId,
    },
    {
      role: 'audio_reference',
      assetId: IC008_ASSETS.voice.assetId,
      versionId: IC008_ASSETS.voice.versionId,
    },
  ])
}

export async function fillFullReferenceForm(page: Page, prompt: string): Promise<void> {
  await selectModel(page, IC008_MODELS.full)
  await fillPrompt(page, prompt)
  await page.getByTestId('video-param-negativePrompt').fill('合成负面词')
  await page.getByTestId('video-param-duration').selectOption('6')
  await page.getByTestId('video-aspect-ratio').selectOption('9:16')
  await page.getByTestId('video-param-generateAudio').check()
  await page.getByTestId('video-count').fill('1')
  await addReference(page, 0, 'first_frame', IC008_ASSETS.grid.assetId)
  await addReference(page, 1, 'last_frame', IC008_ASSETS.tail.assetId)
  await addReference(page, 2, 'video_reference', IC008_ASSETS.cuts.assetId)
  await addReference(page, 3, 'audio_reference', IC008_ASSETS.voice.assetId)
  await expect(page.getByTestId('video-reference-add')).toBeDisabled()
}

export async function submitExpectSuccess(page: Page): Promise<Locator> {
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-cost-confirm')).toContainText('渠道报价 ¥0.00008')
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(page.getByTestId('video-task-item')).toHaveCount(1, { timeout: 15_000 })
  const task = page.getByTestId('video-task-item').first()
  await expect(task).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 })
  await expect(task.getByTestId('video-task-status')).toHaveText('已完成')
  await expect(task.getByTestId('video-task-replayed')).toHaveCount(0)
  await expect(task.getByTestId('video-task-usage')).toContainText('输入 50')
  await expect(task.getByTestId('video-task-usage')).toContainText('合计 70')
  await expect(task.getByTestId('video-task-usage')).toContainText('80 微元')
  await expect(page.getByTestId('video-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('video-notice')).toContainText('已归档为版本化视频资产')
  return task
}

export async function verifyArchivedResult(input: {
  runtime: VideoRuntime
  task: Locator
  simulator: VideoRuntime['services']['modelSimulator']
  before: VideoInvocationBefore
}): Promise<{ assetId: string; versionId: string; fileName: string }> {
  const { runtime, task, simulator, before } = input
  const result = task.getByTestId('video-result').first()
  await expect(result).toBeVisible()
  const assetId = await result.getAttribute('data-asset-id')
  const versionId = await result.getAttribute('data-version-id')
  assert.ok(assetId)
  assert.ok(versionId)
  const fileName = `generated-${versionId}.mp4`
  await expect(result).toContainText('生成视频 1')
  await expect(result).toContainText(fileName)
  await expect(result).toContainText('v1')
  expect(submitInvocationsOf(simulator, before.operationsBefore)).toHaveLength(1)
  expect(holdRequestsOf(simulator, before.requestsBefore)).toHaveLength(1)
  const archived = await readArchivedAsset(runtime, assetId)
  assert.ok(archived)
  assert.equal(archived.category, 'video')
  assert.equal(archived.purpose, 'output')
  assert.equal(archived.status, 'active')
  assert.equal(archived.projectId, runtime.projectId)
  assert.equal(archived.name, '生成视频 1')
  const link = await readArchivedVersionLink(runtime, versionId)
  assert.ok(link)
  assert.equal(link.platformVersionId, versionId)
  assert.equal(link.contentType, 'video/mp4')
  assert.equal(link.fileName, fileName)
  assert.equal(link.versionNumber, 1)
  return { assetId, versionId, fileName }
}

export function seedGeneratedVersion(runtime: VideoRuntime, versionId: string, fileName: string): void {
  const seeded = runtime.services.assets.seedUnregisteredVersion({
    ownerNamespace: runtime.namespace,
    versionId,
    bytes: runtime.cutsBytes,
    contentType: 'video/mp4',
    fileName,
  })
  assert.equal(seeded, versionId)
}

async function readPlayerMetadata(page: Page): Promise<{
  readyState: number
  duration: number
  width: number
  height: number
}> {
  return page.evaluate(async () => {
    const video = document.querySelector('[data-testid="video-player"]') as HTMLVideoElement | null
    if (!video) throw new Error('视频播放器未渲染')
    if (video.readyState < 1) {
      await new Promise<void>((resolve, reject) => {
        video.addEventListener('loadedmetadata', () => resolve(), { once: true })
        video.addEventListener('error', () => reject(new Error('视频加载失败')), { once: true })
      })
    }
    return {
      readyState: video.readyState,
      duration: video.duration,
      width: video.videoWidth,
      height: video.videoHeight,
    }
  })
}

export async function expectVideoPlayback(input: {
  runtime: VideoRuntime
  page: Page
  task: Locator
  assetId: string
  versionId: string
}): Promise<void> {
  const { runtime, page, task, assetId, versionId } = input
  const result = task.getByTestId('video-result').first()
  const previewGrant = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api/workbench/workspaces/${runtime.workspaceId}/workbenches/ic/projects/${runtime.projectId}/assets/${assetId}/versions/${versionId}/read-grants`,
  )
  await result.getByTestId('video-result-play').click()
  const previewResponse = await previewGrant
  expect(previewResponse.status()).toBe(201)
  assert.deepEqual(previewResponse.request().postDataJSON(), { purpose: 'preview' })
  const previewPayload = (await previewResponse.json()) as {
    grant?: { purpose?: string; url?: string }
  }
  assert.equal(previewPayload.grant?.purpose, 'preview')
  assert.ok(previewPayload.grant?.url)
  const player = page.getByTestId('video-player')
  await expect(player).toBeVisible()
  await expect(player).toHaveAttribute('data-version-id', versionId)
  const metadata = await readPlayerMetadata(page)
  assert.ok(metadata.readyState >= 1)
  assert.ok(metadata.duration > 2 && metadata.duration < 4, `实际时长 ${metadata.duration}`)
  assert.equal(metadata.width, 480)
  assert.equal(metadata.height, 270)
  await page.evaluate(async () => {
    const video = document.querySelector('[data-testid="video-player"]') as HTMLVideoElement
    video.muted = true
    await video.play()
  })
  await page.waitForFunction(
    () => {
      const video = document.querySelector('[data-testid="video-player"]') as HTMLVideoElement | null
      return video !== null && video.currentTime > 0.1
    },
    undefined,
    { timeout: 5000 },
  )
}

export async function expectVideoDownload(input: {
  runtime: VideoRuntime
  page: Page
  task: Locator
  assetId: string
  versionId: string
  fileName: string
}): Promise<void> {
  const { runtime, page, task, assetId, versionId, fileName } = input
  const result = task.getByTestId('video-result').first()
  const transferGrant = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname ===
        `/api/workbench/workspaces/${runtime.workspaceId}/workbenches/ic/projects/${runtime.projectId}/assets/${assetId}/versions/${versionId}/read-grants`,
  )
  const downloadPromise = page.waitForEvent('download')
  await result.getByTestId('video-result-download').click()
  const transferResponse = await transferGrant
  expect(transferResponse.status()).toBe(201)
  assert.deepEqual(transferResponse.request().postDataJSON(), { purpose: 'transfer' })
  const transferPayload = (await transferResponse.json()) as { grant?: { purpose?: string } }
  assert.equal(transferPayload.grant?.purpose, 'transfer')
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe(fileName)
  const downloadPath = await download.path()
  assert.ok(downloadPath)
  const downloaded = await readFile(downloadPath)
  assert.equal(downloaded.length, runtime.cutsBytes.length)
  assert.equal(downloaded.equals(runtime.cutsBytes), true)
  assert.equal(
    createHash('sha256').update(downloaded).digest('hex'),
    createHash('sha256').update(runtime.cutsBytes).digest('hex'),
  )
  await expect(page.getByTestId('video-notice')).toContainText(`已获取下载授权并开始下载 ${fileName}`)
}

export async function expectReloadedSuccess(input: {
  runtime: VideoRuntime
  page: Page
  task: Locator
  simulator: VideoRuntime['services']['modelSimulator']
  before: VideoInvocationBefore
  versionId: string
}): Promise<void> {
  const { runtime, page, task, simulator, before, versionId } = input
  const idempotencyKey = await task.getAttribute('data-idempotency-key')
  assert.ok(idempotencyKey)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('video-task-item')).toHaveCount(1)
  const restored = page.getByTestId('video-task-item').first()
  await expect(restored).toHaveAttribute('data-status', 'succeeded')
  await expect(restored).toHaveAttribute('data-idempotency-key', idempotencyKey)
  await expect(restored.getByTestId('video-result').first()).toHaveAttribute('data-version-id', versionId)
  expect(submitInvocationsOf(simulator, before.operationsBefore)).toHaveLength(1)
  expect(holdRequestsOf(simulator, before.requestsBefore)).toHaveLength(1)
  expect(await projectAssetCount(runtime)).toBe(5)
}

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import {
  IC017_SCRIPTS_TWO,
  createCopyThroughApi,
  type ScriptVideoRuntime,
} from './ic-017-script-video-runtime.mts'
import {
  captureScriptVideoScreenshot,
  expectCopyDetail,
  expectNoError,
  openScriptVideoPage,
  selectCopy,
  waitActionDone,
  waitActionFailed,
} from './ic-017-script-video-ui.mts'

type PlaybackBytes = {
  readonly url: string
  readonly versionId: string | null
  readonly meta: string
  readonly bytes: Buffer
}

type RenderFacts = {
  readonly renderId: string
  readonly fileName: string
  readonly sha256: string
  readonly bytes: number
}

type ManifestFacts = {
  readonly format: string
  readonly engine: string
  readonly width: string
  readonly height: string
  readonly frames: string
  readonly fps: string
  readonly videoCodec: string
  readonly audioCodec: string
  readonly sandboxClean: string
  readonly sha256: string
  readonly bytes: string
}

function renderItem(page: Page) {
  return page.getByTestId('script-video-render-item').first()
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function prepareRenderCopy(runtime: ScriptVideoRuntime): Promise<string> {
  const created = await createCopyThroughApi(runtime, {
    requestKey: 'web-render-copy',
    name: '渲染归档副本',
    scriptsText: IC017_SCRIPTS_TWO,
    rowSettings: [
      { ratio: '9:16', seconds: 8 },
      { ratio: '16:9', seconds: 12 },
    ],
  })
  return created.copy.copyId
}

async function fetchBytes(url: string): Promise<Buffer> {
  const response = await fetch(url)
  assert.equal(response.status, 200, `拉取失败: ${url}`)
  assert.match(response.headers.get('content-type') ?? '', /^video\/mp4/u)
  return Buffer.from(await response.arrayBuffer())
}

async function capturePlayback(page: Page): Promise<PlaybackBytes> {
  const item = renderItem(page)
  await expect(item).toHaveAttribute('data-status', 'succeeded')
  await expect(item).toHaveAttribute('data-attempt', '2')
  const player = item.getByTestId('script-video-player')
  await expect(player).toBeVisible()
  const url = await player.getAttribute('data-src')
  assert.ok(url, '渲染成功后应提供播放授权地址')
  const bytes = await fetchBytes(url)
  return {
    url,
    versionId: await player.getAttribute('data-version-id'),
    meta: await item.getByTestId('script-video-playback-meta').innerText(),
    bytes,
  }
}

async function readManifest(page: Page): Promise<ManifestFacts> {
  const manifest = renderItem(page).getByTestId('script-video-render-manifest')
  await expect(manifest).toBeVisible()
  return manifest.evaluate((node) => {
    const read = (name: string): string => node.getAttribute(name) ?? ''
    return {
      format: read('data-format'),
      engine: read('data-engine'),
      width: read('data-width'),
      height: read('data-height'),
      frames: read('data-frames'),
      fps: read('data-fps'),
      videoCodec: read('data-video-codec'),
      audioCodec: read('data-audio-codec'),
      sandboxClean: read('data-sandbox-clean'),
      sha256: read('data-sha256'),
      bytes: read('data-bytes'),
    }
  })
}

function assertManifest(facts: ManifestFacts, playbackBytes: Buffer): void {
  assert.equal(facts.format, 'optisensus.render-manifest@1')
  assert.equal(facts.engine, 'chromium-static')
  assert.equal(facts.width, '90')
  assert.equal(facts.height, '160')
  assert.equal(facts.frames, '16')
  assert.equal(facts.fps, '2')
  assert.equal(facts.videoCodec, 'h264')
  assert.equal(facts.audioCodec, 'aac')
  assert.equal(facts.sandboxClean, 'true')
  assert.match(facts.sha256, /^[a-f0-9]{64}$/u)
  assert.equal(playbackBytes.length, Number(facts.bytes))
  assert.equal(sha256Hex(playbackBytes), facts.sha256)
}

async function assertSucceededRender(page: Page, playback: PlaybackBytes): Promise<RenderFacts> {
  const item = renderItem(page)
  const renderId = await item.getAttribute('data-render-id')
  const fileName = await item.getAttribute('data-file-name')
  const outputVersionId = await item.getAttribute('data-output-version-id')
  assert.ok(renderId)
  assert.ok(fileName)
  assert.match(fileName, /^script-video-.+\.mp4$/u)
  assert.match(String(outputVersionId), /^av_/u)
  assert.equal(playback.versionId, outputVersionId)
  assert.match(playback.meta, /^GET 短期播放授权/u)
  const facts = await readManifest(page)
  assertManifest(facts, playback.bytes)
  return { renderId, fileName, sha256: facts.sha256, bytes: Number(facts.bytes) }
}

async function renderFailsThenRetries(page: Page, runtime: ScriptVideoRuntime): Promise<RenderFacts> {
  runtime.services.assets.failNext('writeComplete', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  await page.getByTestId('script-video-render-button').click()
  await waitActionFailed(page, 'render', 'WORKBENCH_UPSTREAM_UNAVAILABLE')
  const item = renderItem(page)
  await expect(item).toHaveAttribute('data-status', 'failed', { timeout: 15_000 })
  await expect(item).toHaveAttribute('data-attempt', '1')
  await expect(item.getByTestId('script-video-render-error')).toContainText('SCRIPT_VIDEO_RENDER_FAILED')
  await captureScriptVideoScreenshot(page, '04-render-failed.png')
  await item.getByTestId('script-video-render-retry').click()
  await waitActionDone(page, 'retry-render')
  const playback = await capturePlayback(page)
  return assertSucceededRender(page, playback)
}

async function archiveFailsThenRetries(
  page: Page,
  runtime: ScriptVideoRuntime,
  render: RenderFacts,
): Promise<void> {
  runtime.services.assets.failNext('complete', { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  const item = renderItem(page)
  await expect(item).toHaveAttribute('data-render-id', render.renderId)
  await item.getByTestId('script-video-archive-button').click()
  await waitActionDone(page, 'archive')
  const archive = item.getByTestId('script-video-archive')
  await expect(archive).toHaveAttribute('data-status', 'partial_failure')
  await expect(archive).toHaveAttribute('data-render-id', render.renderId)
  await expect(archive.getByTestId('script-video-archive-item')).toHaveCount(1)
  await expect(archive.getByTestId('script-video-archive-item')).toHaveAttribute('data-status', 'failed')
  await expect(page.getByTestId('script-video-notice')).toContainText(
    '归档部分失败（已上传 0/1），可重试归档。',
  )
  await expect(archive.getByTestId('script-video-archive-retry')).toBeVisible()
  await expect(archive.getByTestId('script-video-download-pending')).toBeVisible()
  await expect(archive.getByTestId('script-video-download-grant')).toHaveCount(0)
  await captureScriptVideoScreenshot(page, '05-archive-partial.png')
  await archive.getByTestId('script-video-archive-retry').click()
  await waitActionDone(page, 'retry-archive')
  await expect(archive).toHaveAttribute('data-status', 'complete')
  await expect(archive.getByTestId('script-video-archive-item')).toHaveAttribute('data-status', 'uploaded')
  await expect(archive.getByTestId('script-video-archive-item')).toHaveAttribute('data-version-id', /^av_/u)
  await expect(archive.getByTestId('script-video-archive-retry')).toHaveCount(0)
  await expect(archive.getByTestId('script-video-download-pending')).toHaveCount(0)
  await expect(archive.getByTestId('script-video-download-grant')).toBeEnabled()
  const archiveId = await archive.getAttribute('data-archive-id')
  assert.match(String(archiveId), /\S/u)
  await expect(item).toHaveAttribute('data-archive-id', String(archiveId))
  await expect(page.getByTestId('script-video-notice')).toContainText(String(archiveId))
}

async function grantAndVerifyDownload(
  page: Page,
  runtime: ScriptVideoRuntime,
  render: RenderFacts,
): Promise<void> {
  await page.getByTestId('script-video-download-grant').click()
  await waitActionDone(page, 'download-grant')
  const link = page.getByTestId('script-video-download-link')
  await expect(link).toBeVisible()
  const href = await link.getAttribute('href')
  assert.ok(href, '下载授权应返回地址')
  const bytes = await fetchBytes(href)
  assert.equal(bytes.length, render.bytes)
  assert.equal(sha256Hex(bytes), render.sha256)
  assert.equal(await link.getAttribute('download'), render.fileName)
  assert.match(String(await link.getAttribute('data-grant-id')), /^dlg_/u)
  const expiresAt = await link.getAttribute('data-expires-at')
  assert.ok(expiresAt && !Number.isNaN(Date.parse(expiresAt)))
  const allowedOrigins = new Set([
    new URL(runtime.services.platformUrl).origin,
    new URL(runtime.services.assets.url).origin,
  ])
  assert.ok(allowedOrigins.has(new URL(href).origin), `下载地址应指向本机模拟平台: ${href}`)
}

export async function runRenderFlow(page: Page, runtime: ScriptVideoRuntime): Promise<void> {
  const copyId = await prepareRenderCopy(runtime)
  await openScriptVideoPage(page, runtime)
  await selectCopy(page, copyId)
  await expectCopyDetail(page, copyId, 1)
  const render = await renderFailsThenRetries(page, runtime)
  await archiveFailsThenRetries(page, runtime, render)
  await grantAndVerifyDownload(page, runtime, render)
  await captureScriptVideoScreenshot(page, '06-render-archive-download.png')
  await expectNoError(page)
}

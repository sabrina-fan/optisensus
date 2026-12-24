import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  previewScreenshot,
  startPreviewWebServices,
  type PreviewWebServices,
} from './support/preview-web-services.mts'

function previewUrl(services: PreviewWebServices): string {
  const query = new URLSearchParams({
    workspaceId: services.workspaceId,
    assetId: services.assetId,
    versionId: services.versionId,
  })
  return `${services.webBase}/workbench/ic/projects/${services.projectId}/preview?${query.toString()}`
}

async function login(page: Page, services: PreviewWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function openPreview(page: Page, services: PreviewWebServices): Promise<void> {
  await login(page, services)
  await page.goto(previewUrl(services), { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('preview-page')).toBeVisible()
  await expect(page.getByTestId('preview-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('preview-asset-select')).toHaveValue(services.assetId)
  await expect(page.getByTestId('preview-version-info')).toContainText(services.versionId)
  await expect(page.getByTestId('preview-export-guarantee')).toContainText('正式导出只读取原版本')
}

async function requestReadyPreview(page: Page): Promise<void> {
  await page.getByTestId('preview-ensure').click()
  await expect(page.getByTestId('preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 20000,
  })
  await expect(page.getByTestId('preview-video')).toHaveAttribute('data-metadata', 'true', {
    timeout: 20000,
  })
}

async function verifyReadyPreview(page: Page, services: PreviewWebServices): Promise<void> {
  await expect(page.getByTestId('preview-recipe')).toHaveText('optisensus-preview-box1280x720-v1:404x720@30')
  const sourceSpec = page.getByTestId('preview-source-spec')
  await expect(sourceSpec).toContainText('2160×3840')
  await expect(sourceSpec).toContainText('旋转 90°')
  await expect(sourceSpec).toContainText('时基 1/1000')
  await expect(sourceSpec).toContainText('帧率 30000/1001')
  await expect(sourceSpec).toContainText('末帧未确认（moov_pts_missing）')
  await expect(page.getByTestId('preview-proxy-spec')).toContainText('404×720')
  await expect(page.getByTestId('preview-coverage')).toHaveAttribute('data-gaps', '1')
  await expect(page.getByTestId('preview-coverage')).toHaveAttribute('data-warnings', '1')
  await expect(page.getByTestId('preview-coverage')).toContainText('3-21/5 秒区间缺少代理帧')
  await expect(page.getByTestId('preview-coverage')).toContainText('源视频末帧时间无法确认')
  const exportNote = page.getByTestId('preview-export-note')
  await expect(exportNote).toHaveAttribute('data-uses-original', 'true')
  await expect(exportNote).toHaveAttribute('data-original-version', services.versionId)
  await expect(exportNote).not.toHaveAttribute('data-proxy-version', services.versionId)
  await expect(page.getByTestId('preview-playback')).toContainText('GET')
  await expect(page.getByTestId('preview-lease')).toHaveAttribute('data-lease-id', /^pls_/u)
}

async function verifyPlayback(page: Page): Promise<void> {
  const video = page.getByTestId('preview-video')
  const state = await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    await element.play()
    return {
      width: element.videoWidth,
      height: element.videoHeight,
      readyState: element.readyState,
      duration: element.duration,
      error: element.error?.message ?? null,
    }
  })
  assert.equal(state.width, 404)
  assert.equal(state.height, 720)
  assert.ok(state.readyState >= 2, `视频应可播放，实际 readyState=${state.readyState}`)
  assert.ok(state.duration > 0.5 && state.duration < 1.5, `实际时长=${state.duration}`)
  assert.equal(state.error, null)
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime), { timeout: 5000 })
    .toBeGreaterThan(0)
}

async function verifyCacheReuse(page: Page): Promise<void> {
  await expect(page.getByTestId('preview-cache')).toHaveAttribute('data-hit', 'false')
  await expect(page.getByTestId('preview-cache')).toHaveAttribute('data-state', 'ready')
  await requestReadyPreview(page)
  await expect(page.getByTestId('preview-cache')).toHaveAttribute('data-hit', 'true')
  await expect(page.getByTestId('preview-cache')).toContainText('摘要命中，复用已有代理')
}

async function submitMapping(page: Page, seconds: string): Promise<void> {
  await page.getByTestId('preview-map-seconds').fill(seconds)
  await page.getByTestId('preview-map-submit').click()
}

async function verifyMapping(page: Page): Promise<void> {
  await submitMapping(page, '1.2349')
  const result = page.getByTestId('preview-map-result')
  await expect(result).toHaveAttribute('data-status', 'ok', { timeout: 15000 })
  await expect(result).toHaveAttribute('data-point-pts', '1234')
  await expect(result).toHaveAttribute('data-point-seconds', '617/500')
  await expect(result).toContainText('原片 PTS 1234')
  await expect(result).toContainText('617/500')
  await previewScreenshot(page, '01-preview-ready-mapping.png')
  await submitMapping(page, '3.5')
  await expect(result).toHaveAttribute('data-status', 'error', { timeout: 15000 })
  await expect(result).toHaveAttribute('data-code', 'MISSING_FRAME')
  await expect(result).toContainText('缺少代理帧')
  await expect(result).toContainText('3-21/5')
}

async function verifyOutOfRange(page: Page): Promise<void> {
  await submitMapping(page, '4.2')
  const result = page.getByTestId('preview-map-result')
  await expect(result).toHaveAttribute('data-status', 'error', { timeout: 15000 })
  await expect(result).toHaveAttribute('data-code', 'OUT_OF_RANGE')
  await submitMapping(page, '-1')
  await expect(result).toHaveAttribute('data-code', 'OUT_OF_RANGE')
  await submitMapping(page, 'abc')
  await expect(result).toHaveAttribute('data-code', 'INVALID_TIME')
  await expect(result).toContainText('INVALID_TIME')
}

async function verifyLeaseAndCleanup(page: Page, services: PreviewWebServices): Promise<void> {
  await page.getByTestId('preview-cleanup').click()
  const cleanup = page.getByTestId('preview-cleanup-result')
  await expect(cleanup).toHaveAttribute('data-outcome', 'skipped', { timeout: 15000 })
  await expect(cleanup).toHaveAttribute('data-reason', 'in_use')
  await page.getByTestId('preview-release-lease').click()
  await expect(page.getByTestId('preview-lease-message')).toContainText('租约已释放')
  await expect(page.getByTestId('preview-lease')).toHaveAttribute('data-lease-id', '')
  await page.getByTestId('preview-cleanup').click()
  await expect(cleanup).toHaveAttribute('data-outcome', 'removed', { timeout: 15000 })
  await expect(cleanup).toContainText('已清理代理缓存并释放在用持有')
  await expect(page.getByTestId('preview-empty')).toBeVisible()
  await expect(page.getByTestId('preview-video')).toHaveCount(0)
  await expect(page.getByTestId('preview-map-submit')).toBeDisabled()
  await expect(page.getByTestId('preview-export-guarantee')).toContainText('正式导出只读取原版本')
  await expect(page.getByTestId('preview-version-info')).toContainText(services.versionId)
}

async function runPreviewFlow(page: Page, services: PreviewWebServices, blocked: string[]): Promise<void> {
  await openPreview(page, services)
  await requestReadyPreview(page)
  await verifyReadyPreview(page, services)
  await verifyPlayback(page)
  await verifyCacheReuse(page)
  await verifyMapping(page)
  await verifyOutOfRange(page)
  await submitMapping(page, '3.5')
  await expect(page.getByTestId('preview-map-result')).toHaveAttribute('data-code', 'MISSING_FRAME', {
    timeout: 15000,
  })
  await previewScreenshot(page, '02-preview-missing-frames.png')
  await verifyLeaseAndCleanup(page, services)
  await previewScreenshot(page, '03-preview-cleaned.png')
  assert.deepEqual(blocked, [])
  assert.equal(await page.getByTestId('preview-error').count(), 0)
}

test(
  '浏览器预览：4K 旋转与变帧率代理播放、摘要复用、缺帧提示及清理不触碰原件',
  { timeout: 180000 },
  async () => {
    const services = await startPreviewWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [new URL(services.platform.url).origin, new URL(services.simulator.url).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await runPreviewFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)

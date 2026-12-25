import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { ReferenceWebServices } from './cy-005-reference-web-services.mts'

export function assetKey(asset: { assetId: string; versionId: string }): string {
  return `${asset.assetId}:${asset.versionId}`
}

async function selectAssetAndInterval(
  page: Page,
  asset: { assetId: string; versionId: string },
  start: string,
  end: string,
): Promise<void> {
  await page.getByTestId('reference-asset-select').selectOption(assetKey(asset))
  await page.getByTestId('reference-start-seconds').fill(start)
  await page.getByTestId('reference-end-seconds').fill(end)
}

async function assertFrameLoaded(
  page: Page,
  index: number,
  expectedSha: string,
  platformOrigin: string,
): Promise<void> {
  const frame = page.locator(`[data-testid="reference-frame"][data-index="${index}"]`)
  await expect(frame).toHaveAttribute('data-index', String(index))
  await expect(frame).toHaveAttribute('data-sha256', expectedSha)
  const actual = (await frame.getAttribute('data-actual-seconds')) ?? ''
  const point = (await frame.getAttribute('data-point-seconds')) ?? ''
  assert.ok(actual.length > 0 && actual === point, `关键帧实际时间应等于计划点: ${actual} / ${point}`)
  const versionId = (await frame.getAttribute('data-version-id')) ?? ''
  assert.match(versionId, /^av_/u)
  const image = frame.getByTestId('reference-frame-image')
  await expect(image).toBeVisible()
  await expect
    .poll(
      () =>
        image.evaluate((node) => {
          const element = node as HTMLImageElement
          return element.complete ? element.naturalWidth : 0
        }),
      { timeout: 15000 },
    )
    .toBe(640)
  const loaded = await image.evaluate((node) => {
    const element = node as HTMLImageElement
    return { width: element.naturalWidth, height: element.naturalHeight, src: element.currentSrc }
  })
  assert.equal(loaded.width, 640)
  assert.equal(loaded.height, 360)
  assert.ok(loaded.src.startsWith(platformOrigin), `关键帧应使用播放授权地址: ${loaded.src}`)
}

export async function assertFramesLoaded(
  page: Page,
  services: ReferenceWebServices,
  expectedSha: string,
): Promise<void> {
  const panel = page.getByTestId('reference-frames-panel')
  await expect(panel).toBeVisible()
  await expect(page.getByTestId('reference-frame')).toHaveCount(4)
  const origin = new URL(services.platform.url).origin
  for (let index = 0; index < 4; index += 1) {
    await assertFrameLoaded(page, index, expectedSha, origin)
  }
}

export async function runInvalidIntervalChecks(page: Page, services: ReferenceWebServices): Promise<void> {
  const framesBefore = services.frameSubmissions()
  await selectAssetAndInterval(page, services.videoA, '0.5', '0.6')
  await page.getByTestId('reference-analyze').click()
  await expect(page.getByTestId('reference-error')).toContainText('CY_REFERENCE_INTERVAL_TOO_SHORT')
  await expect(page.getByTestId('reference-frames-panel')).toHaveCount(0)
  assert.equal(services.frameSubmissions(), framesBefore)
  await selectAssetAndInterval(page, services.videoA, '2.5', '4')
  await page.getByTestId('reference-analyze').click()
  await expect(page.getByTestId('reference-error')).toContainText('CY_REFERENCE_INTERVAL_OUT_OF_RANGE')
  await expect(page.getByTestId('reference-frames-panel')).toHaveCount(0)
  await expect(page.getByTestId('reference-no-analysis')).toBeVisible()
  await expect(page.getByTestId('reference-current-source')).toHaveAttribute('data-kind', 'no-reference')
  assert.equal(services.frameSubmissions(), framesBefore)
}

export async function analyzeReferenceVideo(page: Page, services: ReferenceWebServices): Promise<void> {
  const framesBefore = services.frameSubmissions()
  await selectAssetAndInterval(page, services.videoA, '0.5', '2')
  await page.getByTestId('reference-analyze').click()
  await expect(page.getByTestId('reference-notice')).toContainText(
    '已分析 reference-a.mp4 的 0.5–2 秒区间，提取 4 张关键帧。',
  )
  const panel = page.getByTestId('reference-frames-panel')
  await expect(panel).toHaveAttribute('data-source-asset-id', services.videoA.assetId)
  await expect(panel).toHaveAttribute('data-source-version-id', services.videoA.versionId)
  await expect(panel).toHaveAttribute('data-start-seconds', '0.5')
  await expect(panel).toHaveAttribute('data-end-seconds', '2')
  await expect(panel).toHaveAttribute('data-frame-count', '4')
  await assertFramesLoaded(page, services, services.frameShaA)
  assert.equal(services.frameSubmissions() - framesBefore, 4)
  const source = page.getByTestId('reference-current-source')
  await expect(source).toHaveAttribute('data-kind', 'reference')
  await expect(source).toHaveAttribute('data-active-proposal-id', '')
  const bindingKey = (await source.getAttribute('data-binding-key')) ?? ''
  assert.match(bindingKey, /^[a-f0-9]{64}$/u)
}

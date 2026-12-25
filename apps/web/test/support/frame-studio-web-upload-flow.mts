import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import { studioScreenshot, type FrameStudioWebServices } from './frame-studio-web-services.mts'
import type { StudioFixtures } from './frame-studio-web-fixtures.mts'
import { waitForLocatable } from './frame-studio-web-flow-checks.mts'

export async function beginInterruptedUpload(page: Page): Promise<string> {
  let interrupted = false
  await page.route('**/assets/uploads/*/parts/2', async (route) => {
    if (!interrupted && route.request().method() === 'POST') {
      interrupted = true
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'error',
          code: 'SYNTHETIC_PART_INTERRUPTED',
          message: '模拟分片上传中断',
        }),
      })
      return
    }
    await route.continue()
  })
  await page.getByTestId('studio-start-upload').click()
  await expect(page.getByTestId('studio-upload-status')).toHaveAttribute('data-status', 'failed', {
    timeout: 20_000,
  })
  const pending = page.getByTestId('studio-pending-upload')
  await expect(pending).toBeVisible()
  const uploadId = await pending.getAttribute('data-upload-id')
  assert.ok(uploadId && uploadId.startsWith('upl_'))
  await expect(page.getByTestId('studio-upload-status')).toHaveAttribute('data-uploaded-parts', '1')
  const partCount = await page.getByTestId('studio-upload-status').getAttribute('data-part-count')
  assert.ok(Number(partCount) >= 2, `合成片源应至少两片: ${partCount}`)
  return uploadId
}

async function assertProbeDetails(page: Page): Promise<void> {
  await expect(page.getByTestId('studio-probe-detail')).toContainText('1920×1080')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('时基 1/300000')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('首 PTS 0')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('150000 ticks')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('24/1 fps')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('末帧确认 是')
  await expect(page.getByTestId('studio-display-meta')).toContainText('展示尺寸 1920×1080')
  await expect(page.getByTestId('studio-display-meta')).toContainText('截图 1280×720')
  await expect(page.getByTestId('studio-frame-mapping')).toHaveAttribute(
    'data-mapping-version',
    'probe-cfr-1_300000-24_1',
  )
  await expect(page.getByTestId('studio-request-point')).toHaveAttribute('data-pts', '0')
}

export async function resumeAfterReload(
  page: Page,
  fileInput: Locator,
  services: FrameStudioWebServices,
  fixtures: StudioFixtures,
  uploadId: string,
): Promise<string> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  await expect(page.getByTestId('studio-pending-upload')).toHaveAttribute('data-upload-id', uploadId)
  await expect(page.getByTestId('studio-upload-status')).toHaveText(/待续传|续传|未开始/u)

  await fileInput.setInputFiles(fixtures.wrongVideo)
  await page.getByTestId('studio-resume-upload').click()
  await expect(page.getByTestId('studio-error')).toHaveAttribute('data-code', 'UPLOAD_RESUME_MISMATCH')
  await expect(page.getByTestId('studio-pending-upload')).toHaveAttribute('data-upload-id', uploadId)

  await fileInput.setInputFiles(services.clipA.path)
  await page.getByTestId('studio-resume-upload').click()
  await waitForLocatable(page)
  await expect(page.getByTestId('studio-pending-upload')).toHaveCount(0)
  await expect(page.getByTestId('studio-upload-status')).toHaveAttribute('data-upload-id', uploadId)
  const sourceVersion = page.getByTestId('studio-source-version')
  const version = await sourceVersion.getAttribute('data-version-id')
  assert.ok(version && version.length > 0)
  await expect(sourceVersion).toHaveAttribute('data-file-name', 'studio-synthetic-a.mp4')
  await assertProbeDetails(page)
  await studioScreenshot(page, '01-upload-resumed-video-locatable.png')
  return version
}

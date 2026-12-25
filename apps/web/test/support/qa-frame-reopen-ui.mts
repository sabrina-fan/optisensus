import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { assertBlue, assertGreen, assertRed, imagePixel } from './frame-studio-web-fixtures.mts'
import { submitAndReadJobId } from './frame-studio-web-flow-checks.mts'

export async function waitForJobTerminal(
  page: Page,
  previousJobId: string,
  status: 'succeeded' | 'failed',
): Promise<string> {
  const submit = page.getByTestId('studio-submit')
  await expect(submit).toBeEnabled()
  const jobId = await submitAndReadJobId(page, previousJobId)
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-status', status, {
    timeout: 20_000,
  })
  return jobId
}

async function imageSize(page: Page): Promise<{ width: number; height: number }> {
  return page.getByTestId('studio-preview-image').evaluate((element) => {
    const image = element as HTMLImageElement
    return { width: image.naturalWidth, height: image.naturalHeight }
  })
}

export async function uploadViaUi(
  page: Page,
  filePath: string,
  fileName: string,
  previousVersionId = '',
): Promise<string> {
  const uploadAsVersion = page.getByTestId('studio-upload-as-version')
  if (await uploadAsVersion.isChecked()) await uploadAsVersion.uncheck()
  await page.getByTestId('studio-source-file').setInputFiles(filePath)
  await expect(page.getByTestId('studio-selected-file')).toContainText(fileName)
  await page.getByTestId('studio-start-upload').click()
  const sourceVersion = page.getByTestId('studio-source-version')
  await expect
    .poll(async () => (await sourceVersion.getAttribute('data-version-id')) ?? '', { timeout: 30_000 })
    .not.toBe(previousVersionId)
  await expect(page.getByTestId('studio-upload-status')).toHaveAttribute('data-status', 'completed', {
    timeout: 30_000,
  })
  const versionId = await sourceVersion.getAttribute('data-version-id')
  assert.ok(versionId)
  return versionId
}

export async function locate(
  page: Page,
  seconds: string,
  expected: { frameIndex: number; pts: number; actualPts: number },
): Promise<void> {
  await page.getByTestId('studio-point-seconds').fill(seconds)
  await page.getByTestId('studio-locate').click()
  await expect(page.getByTestId('studio-frame-position')).toHaveAttribute(
    'data-frame-index',
    String(expected.frameIndex),
  )
  await expect(page.getByTestId('studio-request-point')).toHaveAttribute('data-pts', String(expected.pts))
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'true', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute(
    'data-actual-pts',
    String(expected.actualPts),
  )
}

export async function selectAsset(page: Page, assetId: string, versionId: string): Promise<void> {
  const select = page.getByTestId('studio-asset-select')
  await expect(select.locator(`option[value="${assetId}"]`)).toHaveCount(1, { timeout: 10_000 })
  await select.selectOption(assetId)
  await page.getByTestId('studio-check-asset').click()
  await expect(page.getByTestId('studio-readiness')).toHaveAttribute('data-version-id', versionId, {
    timeout: 25_000,
  })
  await expect(page.getByTestId('studio-source-version')).toHaveAttribute('data-version-id', versionId)
}

export async function attachCurrent(
  page: Page,
  expected: {
    sequence: number
    seconds: string
    label: string
    marker: string
    width: number
    height: number
    color: 'red' | 'green' | 'blue'
  },
): Promise<void> {
  await page.getByTestId('studio-attach-current').click()
  const current = page.locator('[data-testid="studio-attachment"][data-kind="current"]')
  await expect(current).toHaveCount(1)
  await expect(current).toHaveAttribute('data-sequence', String(expected.sequence))
  await expect(current).toHaveAttribute('data-seconds', expected.seconds)
  await expect(current).toHaveAttribute('data-label', expected.label)
  await expect(current).toHaveAttribute('data-marker', expected.marker)
  await expect(current).toHaveAttribute('data-width', String(expected.width))
  await expect(current).toHaveAttribute('data-height', String(expected.height))
  await expect(current).toHaveAttribute('data-content-type', 'image/jpeg')
  const pixel = await imagePixel(current.getByTestId('studio-attachment-preview'))
  if (expected.color === 'red') assertRed(pixel)
  else if (expected.color === 'green') assertGreen(pixel)
  else assertBlue(pixel)
}

export async function waitImageSize(page: Page, width: number, height: number): Promise<void> {
  await expect.poll(async () => imageSize(page), { timeout: 10_000 }).toEqual({ width, height })
}

export async function openPreview(page: Page): Promise<void> {
  await page.getByTestId('studio-preview-issue').click()
  const meta = page.getByTestId('studio-preview-meta')
  await expect(meta).toHaveAttribute('data-status', '200')
  await expect(meta).toHaveAttribute('data-reexecuted', 'false')
  const image = page.getByTestId('studio-preview-image')
  await expect(image).toBeVisible()
  await expect
    .poll(async () =>
      image.evaluate((element) => {
        const img = element as HTMLImageElement
        return img.complete && img.naturalWidth > 0 && img.naturalHeight > 0
      }),
    )
    .toBe(true)
}

export async function assertPreviewColor(
  page: Page,
  expected: { width: number; height: number; color: 'red' | 'green' | 'blue' },
): Promise<void> {
  await openPreview(page)
  await waitImageSize(page, expected.width, expected.height)
  const pixel = await imagePixel(page.getByTestId('studio-preview-image'))
  if (expected.color === 'red') assertRed(pixel)
  else if (expected.color === 'green') assertGreen(pixel)
  else assertBlue(pixel)
}

export function nonzeroPanelVersion(page: Page): Promise<string | null> {
  return page.getByTestId('studio-job-panel').getAttribute('data-version-id')
}

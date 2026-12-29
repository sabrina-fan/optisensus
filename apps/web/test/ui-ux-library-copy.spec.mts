import { rm } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startCy002WebServices } from './support/cy-002-library-web-services.mts'
import {
  loginAndOpenLibrary,
  waitForCompare,
  waitForUpload,
  waitForPrepare,
  uploadStarts,
} from './support/cy-002-library-web-flow.mts'
import { createCy002Fixtures } from './support/cy-002-library-scenarios.mts'

const dir = '../../.cache/ux-library-copy/'
async function inspect(page: Page, tool: string) {
  const area = page.getByTestId(tool + '-page')
  await expect(area).toBeVisible()
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await page.screenshot({
        path: dir + tool + '-' + colorScheme + '-' + width + '.png',
        animations: 'disabled',
        fullPage: true,
      })
      expect.soft(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

async function library(page: Page, base: string) {
  const fixture = await createCy002Fixtures()
  try {
    await page.goto(base + '&studio=1&bookId=' + fixture.mainBook)
    await expect(page.getByTestId('selection-book-id')).toHaveValue(fixture.mainBook)
    await page.getByTestId('upload-book-id').fill(fixture.singleBook)
    await waitForCompare(page, () => page.getByTestId('library-file-input').setInputFiles(fixture.singleFile))
    await page.getByTestId('compare-category').selectOption('flip')
    await waitForUpload(page)
    await expect(page.getByTestId('library-item')).toHaveCount(1)
    await inspect(page, 'library')
    await page.getByTestId('filter-book-id').fill(fixture.mainBook)
    await expect(page.getByTestId('library-items-empty')).toBeVisible()
    await page.getByRole('button', { name: '清空筛选' }).press('Enter', { timeout: 2500 })
    await expect(page.getByTestId('library-item')).toHaveCount(1)
    const empty = page.waitForResponse(
      (r) => r.url().includes('/selection/prepare') && r.request().method() === 'POST',
    )
    await page.getByTestId('selection-prepare').click()
    const response = await empty
    expect(response.status()).toBe(200)
    expect(await response.json()).toMatchObject({ job: null, shots: [] })
    await expect(page.getByTestId('selection-notice')).toContainText('没有可用素材')
    await expect(page.getByTestId('job-card')).toHaveCount(0)
    await page.getByTestId('library-item').getByRole('button', { name: '填入选镜条件' }).press('Enter')
    await expect(page.getByTestId('selection-book-id')).toHaveValue(fixture.singleBook)
    await expect(page.getByTestId('selection-book-id')).toBeFocused()
    await expect(page.getByTestId('job-card')).toHaveCount(0)
    await waitForPrepare(page)
    await expect(page.getByTestId('job-card')).toHaveCount(1)
    await page.getByTestId('job-cancel').click()
    await expect(page.getByTestId('job-card')).toHaveAttribute('data-status', 'cancelled')
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
}

test('CY 同项目导航、素材筛选恢复与选镜回填不自动派单', async ({ page }) => {
  const services = await startCy002WebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked)
    await loginAndOpenLibrary(page, services)
    const base = page.url()
    for (const tool of ['manuscript', 'script-pairing']) {
      await page.goto(base.replace('/library?', '/' + tool + '?') + '&studio=1', { waitUntil: 'networkidle' })
      await inspect(page, tool)
      const nav = page.getByRole('navigation', { name: '项目导航' })
      await nav.getByRole('link', { name: '素材库' }).click()
      await expect(page.getByTestId('library-page')).toBeVisible()
      expect(new URL(page.url()).searchParams.get('workspaceId')).toBe(services.workspaceId)
    }
    const starts = uploadStarts(services.platform)
    await library(page, base)
    expect(uploadStarts(services.platform)).toBe(starts + 1)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

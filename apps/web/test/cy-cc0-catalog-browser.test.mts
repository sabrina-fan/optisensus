import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { root } from './support/identity-fixtures.mts'
import { startStudioWebServices } from './support/cy-011-book-studio-flow.mts'
import { cyCc0WebFixture } from './support/cy-cc0-web-fixtures.mts'
import {
  assertCyCc0ViewerReadonly,
  captureCyCc0CatalogScreenshots,
  prepareCyCc0Studio,
  selectOnlineSound,
  refreshCyCc0Catalog,
  submitSoundFilm,
} from './support/cy-cc0-web-flow.mts'

test('CY-CC0-CATALOG 实页协议替身、显式刷新、离线回退、重开与只读权限', { timeout: 360_000 }, async (t) => {
  const fixture = cyCc0WebFixture()
  t.after(() => fixture.close())
  const services = await startStudioWebServices({ apiEnv: fixture.apiEnv })
  t.after(() => services.close())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: 'block',
  })
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, services.allowedOrigins)

  await prepareCyCc0Studio(page, services)
  await refreshCyCc0Catalog(page, fixture, 'by')
  const status = page.getByTestId('creation-sound-catalog-status')
  await expect(status).toHaveAttribute('data-state', 'ready')
  await expect(status).toContainText('协议替身已验证 0 个 CC0 音效')
  await expect(status).toContainText('非真实联网')

  await refreshCyCc0Catalog(page, fixture, 'cc0')
  await expect(status).toHaveAttribute('data-state', 'ready')
  await expect(status).toContainText('协议替身已验证 1 个 CC0 音效')
  await expect(page.getByTestId('creation-sound-online')).toHaveCount(0)
  await page.getByTestId('creation-sound-profile').selectOption('natural')
  await expect(page.getByTestId('creation-sound-online')).toBeVisible()
  await expect(page.getByLabel('使用协议替身验证（不连接真实外站）')).toBeVisible()

  await submitSoundFilm(page, 1)
  await page.reload()
  await expect(page.getByTestId('book-studio-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(status).toHaveAttribute('data-state', 'ready')
  await expect(page.getByTestId('book-studio-film-sound')).toHaveCount(1)
  await expect(page.getByTestId('book-studio-film-sound')).toContainText('CC0 协议替身')

  await selectOnlineSound(page)
  await captureCyCc0CatalogScreenshots(page)
  await assertCyCc0ViewerReadonly(browser, services)

  await refreshCyCc0Catalog(page, fixture, 'rate-limited')
  await expect(status).toHaveAttribute('data-state', 'offline')
  await expect(status).toContainText('协议替身验证失败')
  await submitSoundFilm(page, 2)
  await page.reload()
  await expect(status).toHaveAttribute('data-state', 'offline')
  await expect(status).toContainText('协议替身验证失败')
  await expect(page.getByTestId('book-studio-film-sound')).toHaveCount(2)
  await expect(page.getByTestId('book-studio-film-sound').last()).toContainText('已审核音效 1 处')

  await captureOffline(page)
  expect(blocked).toEqual([])
})

async function captureOffline(page: import('@playwright/test').Page) {
  await mkdir(resolve(root, '.cache/cy-cc0/screenshots'), { recursive: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.getByTestId('creation-sound').scrollIntoViewIfNeeded()
  await page.screenshot({
    path: resolve(root, '.cache/cy-cc0/screenshots/catalog-offline-1440-dark.png'),
    animations: 'disabled',
    caret: 'hide',
  })
}

import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type Locator } from '@playwright/test'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { revokeEntitlement } from './support/permissions-web-api.mts'
import {
  openStudio,
  startStudioWebServices,
  uploadPdf,
  verifyFilmPlaying,
} from './support/cy-011-book-studio-flow.mts'

test.use({ trace: 'off', actionTimeout: 12000 })

async function renderFilm(page: Page) {
  await uploadPdf(page)
  await prepareDraft(page)
  await page.getByTestId('book-studio-one-click').click()
  await expect(page.getByTestId('book-studio-export')).toHaveCount(1, { timeout: 90000 })
}

async function themes(page: Page, target: Locator, name: string) {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await expect(target).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      0,
    )
    await page.screenshot({ path: '../../.cache/cy-film-1228/' + name + '-' + colorScheme + '.png' })
  }
}

async function downloadFilm(page: Page, card: Locator, button: Locator) {
  const name = await card.getByText(/-film\.mp4$/u).innerText()
  const href = await card.getByTestId('book-studio-film-link').getAttribute('href')
  if (!href || new URL(href).hostname !== '127.0.0.1') throw new Error('缺少本机成片链接')
  const source = await page.request.get(href, { maxRedirects: 0 })
  expect(source.ok()).toBe(true)
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(download.suggestedFilename()).toBe(name)
  const bytes = await readFile(await download.path())
  expect(bytes.subarray(4, 8).toString()).toBe('ftyp')
  expect(bytes.equals(await source.body())).toBe(true)
  await expect(card.getByTestId('book-studio-srt-link')).toBeVisible()
  await expect(card.getByTestId('book-studio-project-link')).toBeVisible()
}

async function revisitFromHistory(page: Page, projectId: string, workspaceId: string) {
  await page.getByRole('link', { name: '历史成片', exact: true }).click()
  await expect(page.getByTestId('history-empty')).toBeVisible()
  await expect(page.getByTestId('history-total')).toHaveText('0 个版本')
  const link = page.getByRole('link', { name: '查看图书出片历史' })
  await expect(link).toBeVisible()
  await expect(page.getByTestId('history-workspace')).toContainText('剪辑审批')
  await themes(page, link, 'history')
  await link.click()
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/workbench/cy/projects/' + projectId + '/books' &&
      url.searchParams.get('workspaceId') === workspaceId &&
      url.hash === '#films',
  )
  await expect(page.getByTestId('book-studio-publish-panel')).toBeInViewport()
  await expect(page.getByTestId('book-studio-export')).toBeVisible()
}

test('CY-016 图书回访可单击下载原版 MP4，撤权后不复用旧链接', async ({ page }) => {
  const services = await startStudioWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, services.webBase, blocked, services.allowedOrigins)
    await openStudio(page, services)
    await renderFilm(page)
    await page.context().clearCookies()
    await openStudio(page, services)
    await page.getByRole('link', { name: '图书出片历史' }).click()
    const card = page.getByTestId('book-studio-export')
    await verifyFilmPlaying(card, '2', '0')
    const download = card.getByRole('button', { name: '下载 MP4' })
    await expect(download).toBeVisible()
    await themes(page, download, 'download')
    await downloadFilm(page, card, download)
    await revisitFromHistory(page, services.projectId, services.workspaceId)
    const cookie = (await page.context().cookies(services.apiBase))
      .map((c) => c.name + '=' + c.value)
      .join('; ')
    await revokeEntitlement(services.apiBase, cookie, services.workspaceId, 'cy')
    const denied: string[] = []
    page.on('download', (item) => denied.push(item.suggestedFilename()))
    const [refusal] = await Promise.all([
      page.waitForResponse(/\/workbenches\/cy\/books\/[^/?]+$/u),
      download.click(),
    ])
    expect(refusal.status()).toBe(403)
    await expect(card.getByRole('alert')).toContainText('下载失败')
    expect(denied).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

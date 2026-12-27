import { captureEntry, captureThemes } from './support/ui-005-evidence.mts'
import { expect, test, type Page } from '@playwright/test'
import { STUDIO_SCRIPT } from '../../api/test/support/book-studio-fixture.mts'
import {
  startStudioWebServices,
  openStudio,
  uploadPdf,
  uploadAudio,
  verifyFilmPlaying,
} from './support/cy-011-book-studio-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'

test.use({ trace: 'off', video: 'on', actionTimeout: 12000, viewport: { width: 1440, height: 900 } })

async function createDraft(page: Page) {
  await uploadPdf(page)
  await captureEntry(page, 'books')
  await expect(page.getByRole('button', { name: /打开图书 合成图书/u })).toBeVisible()
  await page.getByRole('button', { name: /打开图书 合成图书/u }).press('Enter')
  await expect(page.getByTestId('book-studio-book')).toBeFocused()
  await page.getByTestId('book-studio-generate-ideas').click()
  await page.getByTestId('book-studio-idea').first().getByTestId('book-studio-select-idea').click()
  await page.getByTestId('book-studio-script-input').fill(STUDIO_SCRIPT)
  await page.getByTestId('book-studio-category-select').selectOption('mixed')
  await page.getByTestId('book-studio-save-draft').click()
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '1')
  await uploadAudio(page)
  await expect(page.getByTestId('book-studio-draft')).toHaveAttribute('data-revision', '2')
}

async function chooseAndPlay(page: Page) {
  await page.getByTestId('book-studio-lock').click()
  await expect(page.getByTestId('book-studio-locked-summary')).toHaveAttribute('data-frames', '252')
  await page.getByTestId('book-studio-generate-layouts').click()
  const options = page.getByTestId('book-studio-layout')
  await expect(options).toHaveCount(3)
  await expect(page.getByTestId('book-studio-scene').first()).toBeVisible()
  await expect(page.getByTestId('book-studio-final')).toBeDisabled()
  await options.nth(1).getByTestId('book-studio-choose-layout').click()
  await page.screenshot({ path: '../../.cache/ui005/books-layout.png' })
  await page.getByTestId('book-studio-approve').click()
  await page.getByTestId('book-studio-final').click()
  const film = page.getByTestId('book-studio-export')
  await expect(film).toHaveCount(1, { timeout: 90000 })
  await verifyFilmPlaying(film, '2', '1')
}

async function queue(page: Page) {
  await page.getByRole('link', { name: '批量队列', exact: true }).click()
  await page.getByTestId('creation-mode-pick').click()
  await page.getByTestId('creation-style-STY-02').locator('input').check()
  await page.getByTestId('creation-batch-add').click()
  await expect(page.getByTestId('creation-batch-count')).toHaveText('队列 1/30')
  const batchPosts: string[] = []
  const onRequest = (request: import('@playwright/test').Request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/creation/batch')) {
      batchPosts.push(request.url())
    }
  }
  page.on('request', onRequest)
  await page.getByTestId('creation-batch-submit').evaluate((node) => {
    const button = node as HTMLButtonElement
    button.click()
    button.click()
  })
  await expect(page.getByTestId('creation-batch-summary')).toHaveAttribute('data-status', 'completed', {
    timeout: 90000,
  })
  await expect.poll(() => batchPosts.length).toBe(1)
  page.off('request', onRequest)
  await expect(page.getByTestId('creation-batch-enrolled')).toHaveText('已入工程 1')
  await page.getByTestId('creation-batch-summary').scrollIntoViewIfNeeded()
  await page.screenshot({ path: '../../.cache/ui005/books-queue.png' })
}

test('UI-005 图书选镜、确认、成片回看与批量队列入工程', async ({ page, browser }) => {
  const services = await startStudioWebServices()
  const blocked: string[] = []
  const setup = await browser.newPage({ serviceWorkers: 'block' })
  try {
    for (const tab of [setup, page])
      await blockExternal(tab, services.webBase, blocked, services.allowedOrigins)
    await openStudio(setup, services)
    await page.context().addCookies(await setup.context().cookies())
    await page.goto(setup.url())
    await setup.close()
    await createDraft(page)
    await expect(page.getByRole('link', { name: '批量队列', exact: true })).toBeVisible()
    await chooseAndPlay(page)
    await captureThemes(page, page.getByTestId('book-studio-film'), 'books')
    await queue(page)
    await page.getByRole('link', { name: '图书出片历史' }).click()
    await expect(page.getByTestId('book-studio-export')).toHaveCount(2)
    await page.getByRole('link', { name: '历史成片', exact: true }).click()
    await expect(page).toHaveURL(new RegExp('/projects/' + services.projectId + '/history'))
    await captureThemes(page, page.getByTestId('history-search-panel'), 'history')
    expect(blocked).toEqual([])
  } finally {
    await setup.close()
    await services.close()
  }
})

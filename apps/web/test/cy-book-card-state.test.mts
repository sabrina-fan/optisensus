import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Locator, type Page } from '@playwright/test'
import { asRecord } from '../lib/identity-client.ts'
import { openStudio, startStudioWebServices, uploadPdf } from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'

async function withBooks(run: (page: Page) => Promise<void>) {
  const services = await startStudioWebServices()
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } })
      const blocked: string[] = []
      await blockExternal(page, services.webBase, blocked, services.allowedOrigins)
      await openStudio(page, services)
      await run(page)
      expect(blocked).toEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await services.close()
  }
}

test('CY-010 同名同页同版书在封面和下拉框均有可见区分，重开顺序稳定', () =>
  withBooks(async (page) => {
    const select = page.getByTestId('book-studio-book-select')
    const cards = page.getByRole('button', { name: /打开图书 合成图书/u })
    await uploadPdf(page)
    const first = await select.inputValue()
    await uploadPdf(page)
    await expect(cards).toHaveCount(2)
    await expect(select).toBeEnabled()
    const second = await select.inputValue()
    assert.notEqual(first, second)
    assert.equal(new Set(await cards.allInnerTexts()).size, 2)
    for (const [index, id] of [first, second].entries()) {
      const text = '同名第 ' + (index + 1) + ' 本'
      const card = cards.filter({ hasText: text })
      await expect(card).toHaveCount(1)
      await expect(card.getByText(text, { exact: true })).toBeVisible()
      await expect(card.getByText('合成图书', { exact: true })).toBeVisible()
      await expect(card).toHaveAccessibleName(
        new RegExp('^打开图书 合成图书 · ' + text + ' · 导入 [0-9: -]+（6 页）$', 'u'),
      )
      await expect(select.getByRole('option').filter({ hasText: text })).toHaveAttribute('value', id)
      await card.press('Enter')
      await expect(select).toHaveValue(id)
      await expect(select).toBeEnabled()
      await expect(card).toHaveAttribute('aria-pressed', 'true')
      await card.scrollIntoViewIfNeeded()
      await expect(card).toBeInViewport()
    }
    await page.reload()
    await expect(cards).toHaveCount(2)
    await expect(select.getByRole('option').filter({ hasText: '同名第 1 本' })).toHaveAttribute(
      'value',
      first,
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }))

async function createFilm(page: Page) {
  await uploadPdf(page)
  await prepareDraft(page)
  await page.getByTestId('creation-mode-smart').click()
  await page.getByTestId('creation-plan').click()
  await expect(page.getByTestId('creation-plan-result')).toHaveAttribute('data-mode', 'smart')
  await page.getByTestId('creation-submit').click()
  const film = page.getByTestId('book-studio-export')
  await expect(film).toBeVisible({ timeout: 90000 })
  return film
}

async function listen(film: Locator) {
  const video = film.locator('video')
  await film.getByRole('button', { name: '试听成片' }).press('Enter')
  await expect(video).toHaveJSProperty('muted', false)
  await expect
    .poll(() => video.evaluate((v) => (v instanceof HTMLVideoElement ? v.currentTime : 0)))
    .toBeGreaterThan(0.1)
  await film.getByRole('button', { name: '暂停试听' }).click()
  await expect(video).toHaveJSProperty('paused', true)
}

async function alterNextExport(page: Page, change: (entry: Record<string, unknown>) => void) {
  await page.route(
    new URL('/api/workbench/workspaces/*/workbenches/cy/books/*', page.url()).href,
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0 })
      const json = asRecord(await response.json())
      const drafts = asRecord(json?.book)?.drafts
      assert.ok(Array.isArray(drafts))
      const exports = asRecord(drafts[0])?.exports
      assert.ok(Array.isArray(exports))
      const entry = asRecord(exports[0])
      assert.ok(entry)
      change(entry)
      await route.fulfill({ response, json })
    },
    { times: 1 },
  )
}

async function checkLegacyExport(page: Page, film: Locator) {
  await alterNextExport(page, (entry) => {
    delete entry.initialSound
    entry.playbackUrl = null
  })
  await page.reload()
  const state = film.getByTestId('book-studio-film-sound')
  await expect(state).toContainText('未记录')
  await expect(state).not.toContainText('原配音已绑定')
  const retry = film.getByRole('button', { name: '重新获取播放授权' })
  await expect(retry).toBeVisible()
  await alterNextExport(page, (entry) => {
    entry.filmVersionId = 'different-version'
  })
  await retry.click()
  await expect(film.getByRole('status')).toContainText('未获取到本版成片')
  await expect(film.locator('video')).toHaveCount(0)
  await expect(film.getByTestId('book-studio-film-link')).toHaveCount(0)
}

test('CY-014 成片按历史记录显示方案，重开后可试听，授权失效时只重取本版', () =>
  withBooks(async (page) => {
    const film = await createFilm(page)
    const state = film.getByTestId('book-studio-film-sound')
    await expect(state).toContainText('自动混音方案')
    await expect(state).toContainText('配乐')
    await expect(state).toContainText('音效')
    await expect(state).toContainText('未记录')
    await listen(film)
    const digest = await film.getAttribute('data-sha256')
    assert.ok(digest)
    const url = await film.locator('video').getAttribute('src')
    assert.ok(url)
    const denied = (u: URL) => u.origin === new URL(url).origin
    await page.route(denied, (route) =>
      route.request().resourceType() === 'media' ? route.fulfill({ status: 403 }) : route.fallback(),
    )
    await page.reload()
    await expect(film).toHaveAttribute('data-sha256', digest)
    await expect(state).toContainText('自动混音方案')
    const retry = film.getByRole('button', { name: '重新获取播放授权' })
    await expect(retry).toBeVisible()
    await expect(film.getByTestId('book-studio-film-link')).toHaveCount(0)
    await expect(film.getByRole('button', { name: '试听成片' })).toHaveCount(0)
    const script = page.getByTestId('book-studio-script-input')
    await script.fill('未保存的修改')
    await page.unroute(denied)
    await page.route('**/workbenches/cy/books/*', (route) => route.fulfill({ status: 403 }), { times: 1 })
    await retry.click()
    await expect(film.getByRole('status')).toContainText('未获取到本版成片')
    await expect(film.locator('video')).toHaveCount(0)
    await retry.click()
    await listen(film)
    await expect(script).toHaveValue('未保存的修改')
    await expect(film).toHaveAttribute('data-sha256', digest)
    await checkLegacyExport(page, film)
  }))

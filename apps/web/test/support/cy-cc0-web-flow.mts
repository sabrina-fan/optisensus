import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { assignMemberByEmail, createSessionAccount, permissionApiRequest } from './permissions-web-api.mts'
import { showCyProject } from './cy-project-list.mts'
import { openStudio, uploadPdf, type StudioWebServices } from './cy-011-book-studio-flow.mts'
import { prepareDraft } from './cy-015-book-studio-batch-flow.mts'
import { root } from './identity-fixtures.mts'
import type { CyCc0FixtureMode, cyCc0WebFixture } from './cy-cc0-web-fixtures.mts'

type Fixture = ReturnType<typeof cyCc0WebFixture>

const evidenceDir = resolve(root, '.cache/cy-cc0/screenshots')

function catalogStatus(page: Page) {
  return page.getByTestId('creation-sound-catalog-status')
}

function refreshButton(page: Page) {
  return page.getByTestId('creation-sound-catalog-refresh')
}

export async function prepareCyCc0Studio(page: Page, services: StudioWebServices): Promise<void> {
  await openStudio(page, services)
  await uploadPdf(page)
  await prepareDraft(page)
  await expect(catalogStatus(page)).toHaveAttribute('data-state', 'unavailable')
  await expect(catalogStatus(page)).toContainText('协议替身尚未验证')
  await expect(refreshButton(page)).toHaveText('验证协议替身')
}

export async function refreshCyCc0Catalog(
  page: Page,
  fixture: Fixture,
  mode: CyCc0FixtureMode,
): Promise<void> {
  fixture.write(mode)
  const response = page.waitForResponse(
    (candidate) =>
      candidate.request().method() === 'POST' &&
      new URL(candidate.url()).pathname.endsWith('/creation/sound-catalog/refresh'),
    { timeout: 30_000 },
  )
  const record = await catalogStatus(page).evaluateHandle((status) => {
    const states: string[] = []
    const observer = new MutationObserver(() => {
      const button = document.querySelector('[data-testid="creation-sound-catalog-refresh"]')
      if (button instanceof HTMLButtonElement && button.disabled)
        states.push(status.getAttribute('data-state') ?? '')
    })
    observer.observe(status, { attributes: true, attributeFilter: ['data-state'] })
    return { states, observer }
  })
  await refreshButton(page).click()
  expect((await response).status()).toBe(200)
  await expect(refreshButton(page)).toBeEnabled({ timeout: 30_000 })
  const states = await record.evaluate(({ states, observer }) => {
    observer.disconnect()
    return states
  })
  await record.dispose()
  expect(states).toContain('syncing')
}

export async function selectOnlineSound(page: Page): Promise<void> {
  await page.getByTestId('creation-sound-profile').selectOption('natural')
  const online = page.getByTestId('creation-sound-online')
  await expect(online).toBeVisible()
  if (!(await online.isChecked())) await online.check()
  await expect(online).toBeChecked()
}

export async function submitSoundFilm(page: Page, expectedFilms: number): Promise<void> {
  await selectOnlineSound(page)
  await page.getByTestId('creation-submit').click()
  const sound = page.getByTestId('book-studio-film-sound')
  await expect(sound).toHaveCount(expectedFilms, { timeout: 90_000 })
  const latest = sound.last()
  await expect(latest).toContainText('动作音效自动')
  await expect(latest).toContainText('已审核音效 1 处')
  await expect(latest).toContainText('CC0 协议替身')
}

export async function captureCyCc0CatalogScreenshots(page: Page): Promise<void> {
  await mkdir(evidenceDir, { recursive: true })
  const sound = page.getByTestId('creation-sound')
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 820, height: 1000 },
    { width: 1440, height: 1000 },
  ]) {
    await page.setViewportSize(viewport)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await sound.scrollIntoViewIfNeeded()
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      assert.equal(fits, true, `${viewport.width} ${colorScheme} 出现横向溢出`)
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      await page.screenshot({
        path: resolve(evidenceDir, `catalog-ready-${viewport.width}-${colorScheme}.png`),
        animations: 'disabled',
        caret: 'hide',
      })
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.screenshot({
    path: resolve(evidenceDir, 'catalog-ready-1440-light-full.png'),
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  })
}

export async function assertCyCc0ViewerReadonly(
  browser: Browser,
  services: StudioWebServices,
): Promise<void> {
  const viewer = await createSessionAccount(
    services.apiBase,
    'web-cy-cc0-viewer@example.test',
    'CY-CC0 只读成员',
  )
  await assignMemberByEmail(services.apiBase, services.workspaceId, viewer.email, 'viewer')
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: 'block',
  })
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, services.allowedOrigins)
    await loginBrowserAccount(page, services.webBase, viewer.email)
    const project = await showCyProject(
      page,
      { webBase: services.webBase, workspaceId: services.workspaceId },
      services.projectId,
    )
    await project.getByTestId('detail-book-studio-link').click()
    await expect(page.getByTestId('book-studio-workspace')).toHaveAttribute('data-can-write', 'false')
    await expect(page.getByTestId('creation-readonly')).toBeVisible({ timeout: 30_000 })
    await expect(catalogStatus(page)).toHaveAttribute('data-state', 'ready')
    await expect(refreshButton(page)).toHaveCount(0)
    const listed = await permissionApiRequest(
      services.apiBase,
      `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/books`,
      { cookie: viewer.cookie },
    )
    expect(listed.status).toBe(200)
    const books = listed.body.books as { id?: unknown }[]
    const bookId = books[0]?.id
    assert.ok(typeof bookId === 'string')
    const direct = await permissionApiRequest(
      services.apiBase,
      `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/books/${bookId}/creation/sound-catalog/refresh`,
      { method: 'POST', cookie: viewer.cookie },
    )
    expect(direct.status).toBe(403)
    await mkdir(evidenceDir, { recursive: true })
    await page.getByTestId('creation-sound').scrollIntoViewIfNeeded()
    await page.screenshot({
      path: resolve(evidenceDir, 'catalog-viewer-readonly-1440-light.png'),
      animations: 'disabled',
      caret: 'hide',
    })
    expect(blocked).toEqual([])
  } finally {
    await page.close()
  }
}

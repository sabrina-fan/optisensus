import { createSessionAccount, inviteMember, acceptInvitation } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import {
  syntheticVideo,
  startScriptPairingWebServices,
} from './support/cy-004-script-pairing-web-services.mts'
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
async function inspect(page: Page, tool: string, prefix = tool) {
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
        path: dir + prefix + '-' + colorScheme + '-' + width + '.png',
        animations: 'disabled',
        fullPage: true,
      })
      const nav = page.getByRole('navigation', { name: '项目导航' })
      expect.soft(await nav.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1)
      expect
        .soft(
          await nav.getByRole('link').evaluateAll((links) =>
            links.every((link) => {
              const rect = link.getBoundingClientRect()
              return (
                rect.left >= 0 &&
                rect.right <= innerWidth &&
                link.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
              )
            }),
          ),
        )
        .toBe(true)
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
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByTestId('library-item')).toBeInViewport()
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

async function recovery(page: Page) {
  await expect(page.getByTestId('manuscript-align-mode')).toHaveAttribute('data-mode', 'pending')
  const input = page.getByTestId('manuscript-file-input')
  await input.setInputFiles({
    name: '初稿.docx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('broken'),
  })
  await expect(page.getByTestId('manuscript-import-error')).toBeVisible()
  const paste = page.getByTestId('manuscript-paste-input')
  await paste.fill('河面上映出第一缕晨光。\n\n岸边的鸟群从芦苇间起飞。')
  await page.getByTestId('manuscript-use-paste').press('Enter')
  await expect(page.getByTestId('manuscript-paragraph')).toHaveCount(2)
  await expect(page.getByTestId('manuscript-import-error')).toHaveCount(0)
  await inspect(page, 'manuscript', 'text')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.soft(page.getByTestId('manuscript-paragraph').first()).toBeInViewport({ timeout: 1000 })
}
async function pair(page: Page) {
  const f = (id: string) => page.getByTestId('pairing-' + id)
  await expect(f('video-empty')).toBeVisible()
  await f('video-input').setInputFiles(
    ['晨光', '芦苇'].map((n, i) => ({
      name: n + '.mp4',
      mimeType: 'video/mp4',
      buffer: syntheticVideo(i + 1),
    })),
  )
  await expect(f('video-item')).toHaveCount(2)
  await f('script-input').setInputFiles(
    ['txt', 'md'].map((ext) => ({
      name: '晨光.' + ext,
      mimeType: ext === 'md' ? 'text/markdown' : 'text/plain',
      buffer: Buffer.from('湖畔的第一缕阳光。'),
    })),
  )
  await expect(f('ambiguous-note')).toHaveCount(1)
  await inspect(page, 'script-pairing', 'match')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.soft(f('choice-select').first()).toBeInViewport({ timeout: 1000 })
  await f('video-item')
    .filter({ has: f('candidates') })
    .getByTestId('pairing-choice-select')
    .selectOption({ label: 'TXT · 晨光.txt' })
  await expect(f('ambiguous-note')).toHaveCount(0)
  const missing = f('draft-panel')
  await missing.getByTestId('pairing-manuscript-input').fill('风吹过芦苇。')
  await missing.getByTestId('pairing-save-manuscript').click()
  await expect(f('manuscript-preview')).toContainText('风吹过芦苇。')
  await page.reload()
  await expect(f('manuscript-preview')).toContainText('风吹过芦苇。')
  await expect(f('ambiguous-note')).toHaveCount(0)
}
test('CY 常规入口坏稿恢复、同名消歧与缺稿保存重开', async ({ page }) => {
  const services = await startScriptPairingWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
    await page.goto(services.webBase + '/login')
    await page.getByTestId('login-email').fill(services.email)
    await page.getByTestId('login-password').fill(services.password)
    await page.getByTestId('login-submit').click()
    await expect(page).toHaveURL(/\/workbench$/u)
    const base = services.webBase + '/workbench/cy/projects/' + services.projectId + '/'
    const query = '?workspaceId=' + services.workspaceId
    await page.goto(base + 'manuscript' + query)
    await recovery(page)
    await page.goto(base + 'script-pairing' + query)
    await pair(page)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('CY 只读先查看项目素材和配稿，保留本机比对且无上传入口', async ({ page, browser }) => {
  const services = await startScriptPairingWebServices()
  const reader = await browser.newPage({ serviceWorkers: 'block' })
  const blocked: string[] = []
  try {
    await blockExternal(page, services.webBase, blocked, [new URL(services.platform.url).origin])
    await blockExternal(reader, services.webBase, blocked)
    await login(page, services.webBase, services.cookie)
    const base =
      services.webBase +
      '/workbench/cy/projects/' +
      services.projectId +
      '/library?workspaceId=' +
      services.workspaceId
    await page.goto(base)
    await expect(page.getByTestId('library-items-empty')).toBeVisible()
    const user = await createSessionAccount(services.apiBase, 'reader-cy@example.test', '查阅')
    await acceptInvitation(
      services.apiBase,
      user.cookie,
      await inviteMember(services.apiBase, services.cookie, services.workspaceId, user.email, 'viewer'),
    )
    await login(reader, services.webBase, user.cookie)
    await reader.goto(base)
    const by = (id: string) => reader.getByTestId(id)
    await expect(by('library-items-empty')).toBeVisible()
    await inspect(reader, 'library', 'read-empty')
    await reader.setViewportSize({ width: 390, height: 844 })
    await expect.soft(by('library-items-empty')).not.toContainText('上传', { timeout: 500 })
    await expect.soft(by('upload-selected')).toHaveCount(0, { timeout: 500 })
    await expect(by('selection-panel')).not.toContainText('准备选镜')
    await expect(by('upload-purpose')).toHaveCount(0)
    await expect.soft(by('filter-book-id')).toBeInViewport({ timeout: 500 })
    let reads = 0
    reader.on('request', (request) => {
      const url = new URL(request.url())
      if (url.pathname.endsWith('/capabilities') && url.searchParams.get('purpose') === 'speech.transcribe')
        reads++
    })
    await reader.goto(base.replace('/library?', '/script-pairing?') + '&studio=1')
    await expect(by('pairing-video-empty')).toBeVisible()
    await inspect(reader, 'script-pairing', 'read-pair')
    await expect.soft(by('pairing-upload-panel')).toHaveCount(0, { timeout: 500 })
    await expect.soft(by('pairing-video-empty')).not.toContainText('导入', { timeout: 500 })
    await inspectReadOnlyModel(reader, () => reads)
    await readExisting(page, reader, base, services)
    await readPairing(page, reader, base)
    expect(blocked).toEqual([])
  } finally {
    await reader.close()
    await services.close()
  }
})

async function inspectReadOnlyModel(reader: Page, reads: () => number) {
  const panel = reader.getByTestId('pairing-model-panel')
  const toggle = panel.getByText('查看转写设置', { exact: true })
  await expect(toggle).toBeVisible()
  expect(reads()).toBe(0)
  await toggle.press('Enter')
  await expect.poll(reads).toBe(1)
  await expect(panel.getByTestId('pairing-model-loading')).toHaveCount(0)
  await expect(panel.locator('input:enabled, select:enabled, button:enabled')).toHaveCount(0)
  for (const width of [390, 820, 1440]) {
    await toggle.press('Space')
    await reader.setViewportSize({ width, height: 844 })
    await toggle.press('Enter')
    await expect(toggle).toBeFocused()
    await expect(panel.locator('details').first()).toHaveJSProperty('open', true)
    expect(reads()).toBe(1)
  }
  await toggle.press('Space')
  await expect(panel.locator('details').first()).toHaveJSProperty('open', false)
  expect(reads()).toBe(1)
}

async function readExisting(
  owner: Page,
  reader: Page,
  base: string,
  services: Awaited<ReturnType<typeof startScriptPairingWebServices>>,
) {
  const fixture = await createCy002Fixtures()
  try {
    const choose = (p: Page) =>
      waitForCompare(p, () => p.getByTestId('library-file-input').setInputFiles(fixture.singleFile))
    await owner.getByTestId('upload-book-id').fill(fixture.singleBook)
    await choose(owner)
    await owner.getByTestId('compare-category').selectOption('flip')
    await waitForUpload(owner)
    const starts = uploadStarts(services.platform)
    await reader.goto(base + '&studio=1')
    await expect(reader.getByTestId('library-item')).toBeVisible()
    await inspect(reader, 'library', 'read-items')
    await reader.setViewportSize({ width: 390, height: 844 })
    await expect.soft(reader.getByTestId('library-item')).toBeInViewport({ timeout: 500 })
    await reader.getByRole('searchbox', { name: '搜索素材或文件名' }).fill('单页')
    await choose(reader)
    await expect(reader.getByTestId('compare-count-unchanged')).toContainText('1')
    await reader.getByText('比对明细', { exact: false }).first().press('Enter')
    await expect(reader.getByTestId('compare-row')).toContainText('单页.mp4')
    await expect(reader.getByTestId('compare-select')).toHaveCount(0)
    await expect(reader.getByTestId('delete-item')).toHaveCount(0)
    expect(uploadStarts(services.platform)).toBe(starts)
  } finally {
    await rm(fixture.root, { force: true, recursive: true })
  }
}

async function readPairing(owner: Page, reader: Page, base: string) {
  const url = base.replace('/library?', '/script-pairing?')
  await owner.goto(url)
  await owner
    .getByTestId('pairing-video-input')
    .setInputFiles({ name: '晨光.mp4', mimeType: 'video/mp4', buffer: syntheticVideo(1) })
  await expect(owner.getByTestId('pairing-video-item')).toBeVisible()
  await owner
    .getByTestId('pairing-script-input')
    .setInputFiles({ name: '晨光.txt', mimeType: 'text/plain', buffer: Buffer.from('湖畔的第一缕阳光。') })
  await expect(owner.getByTestId('pairing-script-content')).toBeVisible()
  await reader.goto(url)
  await expect(reader.getByTestId('pairing-video-item')).toContainText('晨光.mp4')
  await expect(reader.getByTestId('pairing-script-content')).toContainText('湖畔的第一缕阳光。')
  for (const id of ['upload-panel', 'rename-save', 'save-manuscript', 'transcribe', 'choice-select'])
    await expect(reader.getByTestId('pairing-' + id)).toHaveCount(0)
  await inspect(reader, 'script-pairing', 'read-filled')
}

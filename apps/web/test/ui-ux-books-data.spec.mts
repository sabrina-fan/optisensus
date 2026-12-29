import { expect, test, type Page } from '@playwright/test'
import { bundleFixture, bundleItem, pixel } from '../../api/test/support/bundle-fixtures.mts'
import {
  chromiumPathForTests,
  ffmpegPathForTests,
  ffprobePathForTests,
} from '../../api/test/support/hypit-fixtures.mts'
import { login } from './support/qa-ica-browser.mts'
import { generateReplacementPng, startEditorRuntime, closeParts } from './support/editor-web-infra.mts'
import {
  permissionApiRequest,
  createWorkspace,
  createSessionAccount,
  createProject,
  grantEntitlement,
} from './support/permissions-web-api.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  startStudioWebServices,
  openStudio,
  uploadPdf,
  verifyFilmPlaying,
} from './support/cy-011-book-studio-flow.mts'
import { prepareDraft } from './support/cy-015-book-studio-batch-flow.mts'
import { renderPreview } from './support/cy-003-animation-flow.mts'

import {
  checkActionContrast,
  keyboardPair,
  unmatchInsert,
  awayAndBack,
  changeAccess,
} from './support/ui-ux-books-cover.mts'

const opus = 'OPUS-001'
const studio = 'STUDIO-L01'
const effect = 'SHOTCRAFT-BlindsSlice'
const hub = 'HUB-SWISS-GRID'
async function synthetic(files: ReturnType<typeof bundleFixture>, version = 1) {
  const poster = files.asset(version === 1 ? await generateReplacementPng() : pixel, 'poster')
  function entry(key: string, title: string, library: string) {
    return {
      ...bundleItem(key, key === hub ? [] : [poster]),
      kind: 'cy-style',
      title,
      payload: {
        library,
        kind: key === effect ? 'effect' : 'style',
        family: '合成讲解',
        note: '合成排版',
        ...(key === hub
          ? { editable: true, color: '#c92d24' }
          : { referenceAllowed: true, coverSource: 'source' }),
      },
    }
  }
  return files.release(
    [
      entry(opus, '合成矢量', 'opus'),
      entry(studio, '合成夜色', 'studio'),
      entry(effect, '合成切条', 'shotcraft'),
      entry(hub, '合成网格', 'hub'),
    ],
    version,
    undefined,
    'cy',
  )
}

async function animationAccount(root: string) {
  const r = await startEditorRuntime({
    partSizeBytes: 1024 * 1024,
    batchLabel: 'bookcards',
    extraEnv: {
      HYPIT_CHROMIUM_PATH: chromiumPathForTests(),
      OPTISENSUS_BUNDLE_ROOT: root,
      OPTISENSUS_RENDER_FFMPEG: ffmpegPathForTests(),
      OPTISENSUS_RENDER_FFPROBE: ffprobePathForTests(),
    },
  })
  try {
    const apiBase = r.api.base
    const email = 'book-cards@example.test'
    const { cookie } = await createSessionAccount(apiBase, email, '卡片成员')
    const workspaceId = await createWorkspace(apiBase, email, '卡片空间')
    await grantEntitlement(apiBase, cookie, workspaceId, 'cy')
    const { id: projectId } = await createProject(apiBase, cookie, workspaceId, 'cy', '卡片试排')
    return {
      cookie,
      apiBase,
      webBase: r.web.base,
      workspaceId,
      projectId,
      close: () => closeParts(r),
      allowedOrigins: [r.platform.url, r.gateway.url, r.simulator.url].map((url) => new URL(url).origin),
    }
  } catch (e) {
    await closeParts(r)
    throw e
  }
}
type Flow = (
  page: Page,
  withdraw: () => Promise<void>,
  animation: string,
  apiBase: string,
  replace: () => Promise<void>,
) => Promise<void>
async function exercise(page: Page, mode: 'books' | 'animation', run: Flow) {
  page.setDefaultTimeout(12000)
  const files = bundleFixture()
  try {
    let release = await synthetic(files)
    const s =
      mode === 'books'
        ? await startStudioWebServices({ apiEnv: { OPTISENSUS_BUNDLE_ROOT: files.root } })
        : await animationAccount(files.root)
    try {
      const post = (path: string, body: object) =>
        permissionApiRequest(s.apiBase, '/v1/admin/bundles/' + path, { method: 'POST', body, admin: true })
      async function publish(release: string) {
        const pre = await post('preflight', { release })
        expect(pre.body.counts, JSON.stringify(pre.body.rows)).toMatchObject({ shared: 4, failed: 0 })
        expect((await post('publish', { release, digest: pre.body.digest, targetUserId: null })).status).toBe(
          201,
        )
      }
      await publish(release)
      const blocked: string[] = []
      await blockExternal(page, new URL(s.webBase).origin, blocked, s.allowedOrigins)
      if ('cookie' in s) await login(page, s.webBase, s.cookie)
      else await openStudio(page, s)
      await run(
        page,
        async () => expect((await post(release + '/withdraw', {})).status).toBe(200),
        s.webBase + '/workbench/cy/projects/' + s.projectId + '/animation?workspaceId=' + s.workspaceId,
        s.apiBase,
        async () => {
          release = await synthetic(files, 2)
          await publish(release)
        },
      )
      expect(blocked).toEqual([])
    } finally {
      await s.close()
    }
  } finally {
    files.close()
  }
}

async function evidence(page: Page, id: string) {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page
        .getByTestId(id)
        .first()
        .evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.screenshot({
        path: test.info().outputPath([id, width, colorScheme].join('-') + '.png'),
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  }
}

async function nativeChoices(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  const picker = by('creation-style-picker')
  const images = picker.getByRole('img', { name: /版式样张/u })
  await expect(images).toHaveCount(34)
  const urls = await images.evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).backgroundImage))
  expect(new Set(urls).size).toBe(1)
  expect(urls[0]).toContain('url(')
  const positions = await images.evaluateAll((nodes) =>
    nodes.map((n) => getComputedStyle(n).backgroundPosition),
  )
  expect(new Set(positions).size).toBe(34)
  const first = by('creation-style-STY-01')
  await first.locator('input').press('Space')
  await expect(first).toContainText('第 1 款')
  await first.locator('input').press('Space')
  await by('creation-select-all-styles').click()
  await expect(by('creation-style-STY-30')).toContainText('第 30 款')
  await expect(by('creation-style-BOOK-LEDGER').locator('input')).toBeDisabled()
  await evidence(page, 'creation-style-STY-01')
  const order = page.getByRole('list', { name: '风格选择顺序' })
  expect(await order.evaluate((el) => el.scrollWidth > el.clientWidth && el.clientHeight < 80)).toBe(true)
  await order.getByRole('button', { name: '取消第 1 款 STY-01' }).press('Enter')
  await expect(by('creation-style-STY-02')).toContainText('第 1 款')
  await expect(by('creation-style-BOOK-LEDGER').locator('input')).toBeEnabled()
  await first.locator('input').press('Space')
  await expect(first).toContainText('第 30 款')
  await by('creation-select-all-styles').click()
  await expect(first.locator('input')).not.toBeChecked()
}

async function choose(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  await by('creation-mode-random').press('Enter')
  await expect.soft(by('creation-mode-hint')).toContainText('优先本批少用的版式', { timeout: 1200 })
  await by('creation-mode-pick').tap()
  await expect(by('creation-mode-hint')).toContainText('轮换')
  await nativeChoices(page)
  for (const key of [studio, opus]) {
    await by('creation-style-search').fill(key)
    const option = by('creation-style-' + key)
    await option.scrollIntoViewIfNeeded()
    await expect(option.getByRole('img', { name: key + ' 封面' })).toBeVisible({ timeout: 12000 })
    await expect(option.locator('input')).not.toBeChecked()
    await option.getByRole('img').tap()
    await expect(option.locator('input')).toBeChecked()
  }
  await expect.soft(by('creation-style-' + opus)).toContainText('第 2 款', { timeout: 1200 })
  await expect
    .poll(
      () =>
        by('creation-style-picker')
          .getByRole('img', { name: opus + ' 封面' })
          .evaluate((img) => (img as HTMLImageElement).naturalWidth),
      { timeout: 15000 },
    )
    .toBeGreaterThan(0)
  for (let i = 0; i < 4; i++) await by('creation-batch-add').click()
  await by('creation-batch-remove').first().click()
  await evidence(page, 'creation-style-' + opus)
  await evidence(page, 'creation-batch-queue')
  for (const [i, key] of [studio, opus, studio].entries()) {
    await expect.soft(by('creation-batch-item').nth(i)).toContainText('本条使用 ' + key, { timeout: 1000 })
  }
  await expect(by('creation-style-search')).toHaveValue(opus)
  await expect(by('creation-style-' + opus).locator('input')).toBeChecked()
}

async function verifyRotation(page: Page) {
  const by = (id: string) => page.getByTestId(id)
  const films = []
  for (const [i, key] of [studio, opus, studio].entries()) {
    const row = by('creation-batch-run-item').nth(i)
    await expect(row).toHaveAttribute('data-style-id', key)
    const id = await row.getAttribute('data-export-id')
    const card = page.locator('[data-testid="book-studio-export"][data-export-id="' + id + '"]')
    const meta = card.getByTestId('book-studio-export-creation')
    await expect(meta).toHaveAttribute('data-style-id', key)
    await expect(meta).toContainText('切条')
    await expect(meta).toContainText(effect)
    await verifyFilmPlaying(card, '2', (await meta.getAttribute('data-layout'))!)
    await expect(card).toHaveAttribute('data-sha256', /^[a-f0-9]{64}$/u)
    films.push({ card, sha: await card.getAttribute('data-sha256') })
  }
  return films
}

test.use({ hasTouch: true })

test('CY-DATA 图书指定、轮换和选镜', async ({ page }) => {
  test.setTimeout(250000)
  await exercise(page, 'books', async (page, withdraw) => {
    await uploadPdf(page)
    await prepareDraft(page)
    const by = (id: string) => page.getByTestId(id)
    await by('book-studio-lock').click()
    await by('book-studio-generate-layouts').click()
    await by('book-studio-choose-layout').nth(1).click()
    await evidence(page, 'book-studio-scenes')
    await expect(by('book-studio-scene').first()).toContainText('第 4 页')
    await expect(by('book-studio-scene').last()).not.toContainText('叠加')
    await by('book-studio-approve').click()
    await expect(by('book-studio-approved')).toHaveAttribute('data-option', '1')
    await page.reload()
    await expect(by('book-studio-choose-layout').nth(1)).toHaveAttribute('aria-pressed', 'true')
    await expect(by('book-studio-scene').first()).toContainText('第 4 页')
    await choose(page)
    await by('creation-batch-submit').click()
    await expect(by('creation-batch-completed')).toHaveText('已完成 3', { timeout: 130000 })
    const films = await verifyRotation(page)
    await evidence(page, 'book-studio-export-creation')
    await page.reload()
    for (const { card, sha } of films) await expect(card).toHaveAttribute('data-sha256', sha!)
    await by('creation-mode-pick').click()
    await by('creation-style-search').fill(opus)
    await by('creation-style-' + opus).scrollIntoViewIfNeeded()
    await expect(by('creation-style-' + opus).getByRole('img')).toBeVisible({ timeout: 12000 })
    const sample = page.getByLabel(opus + ' 本书成片')
    await sample.evaluate(async (el) => {
      const video = el as HTMLVideoElement
      video.muted = true
      await video.play()
      video.pause()
    })
    await expect(sample).toHaveJSProperty('videoWidth', 1080)
    await evidence(page, 'creation-style-picker')
    await by('creation-style-' + opus)
      .locator('input')
      .check()
    await withdraw()
    await by('creation-submit').click()
    await expect(by('creation-error')).toBeVisible()
    await page.reload()
    await by('creation-mode-pick').click()
    await expect(by('creation-style-' + opus)).toHaveCount(0)
    await expect(by('book-studio-export')).toHaveCount(3)
    for (const { card, sha } of films) await expect(card).toHaveAttribute('data-sha256', sha!)
  })
})

test('CY-DATA 动画封面与配色快照独立保存', async ({ page }) => {
  await exercise(page, 'animation', async (page, withdraw, url) => {
    await page.goto(url)
    const by = (id: string) => page.getByTestId(id)
    const panel = by('cy-style')
    await panel.locator('summary').click()
    const snapshots = []
    for (const key of [hub, opus]) {
      await panel.getByRole('searchbox').fill(key)
      await panel.getByRole('button', { name: new RegExp(key) }).click()
      await panel.getByLabel('卡片标题').fill('试排 ' + key)
      await panel.getByText('创建卡片快照').click()
      await expect(panel.getByRole('status')).toContainText('已保存 ' + key + ' v1')
      const detail = by('animation-snapshot-detail')
      const asset = by('animation-snapshot-asset')
      await expect(by('animation-snapshot-title')).toHaveText('试排 ' + key)
      await expect(asset).toHaveAttribute('data-sha256', /^[a-f0-9]{64}$/u)
      const template = await detail.getAttribute('data-template-id')
      const value =
        (await asset.getAttribute('data-asset-id')) + ':' + (await asset.getAttribute('data-version-id'))
      await expect.soft(by('animation-template-select')).toHaveValue(template!, { timeout: 1300 })
      await expect.soft(by('animation-asset-select')).toHaveValue(value, { timeout: 1300 })
      snapshots.push({
        key,
        digest: await detail.getAttribute('data-snapshot-digest'),
        sha: await asset.getAttribute('data-sha256'),
      })
    }
    expect(snapshots[0]?.sha).not.toBe(snapshots[1]?.sha)
    await evidence(page, 'animation-create-panel')
    await expect(panel.getByLabel('卡片标题')).toHaveValue('试排 ' + opus)
    await renderPreview(page)
    await evidence(page, 'animation-preview-video')
    await withdraw()
    await panel.getByText('创建卡片快照').click()
    await expect(panel.getByRole('status')).toContainText(/下架|权限|不可访问/u)
    await page.reload()
    await expect(by('animation-snapshot-item')).toHaveCount(2)
    for (const { key, digest, sha } of snapshots) {
      await page.locator('[data-testid="animation-snapshot-item"][data-digest="' + digest + '"]').click()
      await expect(by('animation-snapshot-asset')).toHaveAttribute('data-sha256', sha!)
      await expect(by('animation-template-document')).toContainText('试排 ' + key)
    }
  })
})

test('CY-DATA 图书封面回滚、撤架与配对键盘', async ({ page }) => {
  test.setTimeout(245000)
  await exercise(page, 'books', async (page, withdraw, _url, apiBase, replace) => {
    await uploadPdf(page)
    const by = (id: string) => page.getByTestId(id)
    await evidence(page, 'book-studio-book-select')
    await page.setViewportSize({ width: 390, height: 900 })
    await expect.soft
      .poll(() => by('book-studio-book-select').evaluate((el) => el.clientWidth), { timeout: 1000 })
      .toBeGreaterThanOrEqual(150)
    await keyboardPair(page)
    await evidence(page, 'creation-pairing')
    await unmatchInsert(page)
    await by('creation-mode-pick').click()
    await by('creation-style-search').fill(opus)
    await awayAndBack(page, opus)
    await evidence(page, 'creation-style-' + opus)
    const first = await by('book-studio-book-select').inputValue()
    await uploadPdf(page)
    await expect(by('book-studio-book-select')).not.toHaveValue(first)
    await by('creation-mode-pick').click()
    await expect.soft(by('creation-pair-row')).toHaveCount(0, { timeout: 1200 })
    await expect.soft(by('creation-style-count')).toHaveText('已选 0/30', { timeout: 1200 })
    const original = page.url()
    await changeAccess(page, opus, apiBase, replace)
    await evidence(page, 'creation-style-picker')
    const option = by('creation-style-' + opus)
    await withdraw()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.soft(option.getByRole('img')).toHaveCount(0, { timeout: 2000 })
    await page.reload()
    await expect(by('book-studio-denied')).toBeVisible()
    await page.goto(original)
    await by('creation-mode-pick').click()
    await expect(option).toHaveCount(0)
  })
})

test('图书批量入口键盘直达队列，双主题主操作可读', async ({ page }) => {
  await exercise(page, 'books', async (page) => {
    await uploadPdf(page)
    await page.getByTestId('creation-mode-pick').click()
    const queue = page.getByTestId('creation-batch')
    const start = page.getByTestId('creation-submit')
    await evidence(page, 'creation-submit')
    await checkActionContrast(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: '批量队列', exact: true }).press('Enter')
    await expect.soft(queue).toBeFocused({ timeout: 1200 })
    await expect.soft(page.getByTestId('creation-batch-add')).toBeInViewport({ ratio: 1, timeout: 1200 })
    await page.screenshot({ path: test.info().outputPath('jump.png') })
    expect.soft(await start.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(42)
  })
})

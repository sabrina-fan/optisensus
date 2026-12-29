import { checkEmptyViewer, checkOriginal } from './support/ui-ux-cy-viewer.mts'
import { checkInterrupt } from './support/ui-005-evidence.mts'
import { startDeliveryWebServices } from './support/editor-delivery-web-services.mts'
import {
  initializeSourceEditor,
  loginDelivery,
  submitNewHandoff,
  submitRepeatedHandoff,
  openTargetFromHistory,
  verifyProjectListed,
} from './support/editor-delivery-web-handoff.mts'
import { deferred } from '../../api/test/support/worker-platform-proxy.mts'
import { downloadExportItem } from './support/editor-delivery-web-verify.mts'
import {
  createProject,
  createSessionAccount,
  inviteMember,
  acceptInvitation,
} from './support/permissions-web-api.mts'
import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import {
  openEditor,
  initializeRevisionZero,
  waitReadyPreview,
  fillRevisionOneDraft,
  saveRevisionOne,
} from './support/cy-001-editor-flow.mts'

function capturePath(name: string, width: number, theme: string) {
  return `../../.cache/ux-cy-editor/${process.env.CY_CAPTURE ?? 'run'}/${name}-${width}-${theme}.png`
}

async function checkFirstFrame(page: Page, width: number) {
  const stage = await page.getByTestId('editor-preview-stage').boundingBox()
  const timeline = page.getByRole('region', { name: '工程时间轴' })
  const label = await page.getByText('替换 0-30 帧 · 首秒替换图', { exact: true }).boundingBox()
  if (!stage || !label) throw new Error('首帧缺少预览画面或替换信息')
  expect.soft(label.x + label.width).toBeLessThanOrEqual(stage.x)
  const inset = await timeline.getByText('source.mp4', { exact: true }).evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect().left - el.getBoundingClientRect().left
  })
  console.log(width, stage, inset)
  expect.soft(inset).toBeGreaterThanOrEqual(6)
  if (width <= 820) {
    expect.soft(stage.y).toBeLessThan(225)
    expect.soft(stage.height).toBeGreaterThanOrEqual(width === 390 ? 270 : 380)
  }
}

async function touchLocate(page: Page) {
  for (const [width, height] of [
    [390, 844],
    [820, 960],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => window.scrollTo(0, 0))
    const slider = page.getByRole('slider', { name: '工程播放头' })
    await page.getByRole('button', { name: /定位镜头 2/u }).tap()
    await expect(slider).toHaveValue('30')
    await page.getByRole('button', { name: '下一帧', exact: true }).tap()
    await expect(slider).toHaveValue('31')
    await page.getByRole('button', { name: /定位镜头 1/u }).tap()
    await expect(slider).toHaveValue('0')
    await expect(page.getByTestId('editor-preview-stage')).toBeInViewport({ ratio: 0.98 })
  }
}

async function capture(page: Page, name: string) {
  for (const [width, height] of [
    [390, 844],
    [820, 960],
    [1280, 720],
    [1440, 960],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      if (name === 'editor' || name === 'studio') {
        await checkFirstFrame(page, width)
        await expect.soft(page.getByTestId('editor-preview-stage')).toBeInViewport({ ratio: 0.98 })
        await expect.soft(page.getByRole('region', { name: '工程时间轴' })).toBeInViewport({ ratio: 0.98 })
        await expect.soft(page.getByRole('button', { name: /定位镜头 1/u })).toBeInViewport({ ratio: 0.95 })
      }
      if (name === 'preview')
        await expect.soft(page.getByTestId('preview-video')).toBeInViewport({ ratio: 0.5, timeout: 750 })
      await page.screenshot({
        path: capturePath(name, width, colorScheme),
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
}

async function isolate(page: Page, s: Pick<EditorWebServices, 'platform' | 'simulator' | 'webBase'>) {
  const blocked: string[] = []
  const origins = [s.platform.url, s.simulator.url].map((url) => new URL(url).origin)
  await blockExternal(page, s.webBase, blocked, origins)
  return blocked
}

test.use({ hasTouch: true })

test('CY 工程剪辑与代理预览：切换素材后不显示上一条的代理', async ({ page }) => {
  const s = await startEditorWebServices()
  try {
    const blocked = await isolate(page, s)
    await openEditor(page, s)
    const editor = page.url()
    await initializeProject(page, s, editor)
    await checkEditing(page, editor)
    await checkPreview(page, s, editor)
    await checkViewer(page, s, editor)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function initializeProject(page: Page, s: EditorWebServices, editor: string) {
  await expect
    .poll(() =>
      page
        .getByTestId('editor-setup-panel')
        .locator('video')
        .evaluate((el) => (el as HTMLVideoElement).readyState),
    )
    .toBeGreaterThanOrEqual(2)
  await page
    .getByTestId('editor-setup-panel')
    .locator('video')
    .evaluate(async (node) => {
      const video = node as HTMLVideoElement
      await new Promise<void>((resolve) => {
        video.addEventListener('seeked', () => resolve(), { once: true })
        video.currentTime = 0.1
      })
    })
  await capture(page, 'setup')
  const empty = await createProject(s.apiBase, s.cookie, s.workspaceId, 'cy', '新建剪辑')
  const blank = editor.replace(s.projectId, empty.id)
  await page.goto(blank)
  await expect(page.getByTestId('editor-no-video-assets')).toBeVisible()
  await expect(page.getByRole('link', { name: '前往素材库' })).toHaveAttribute(
    'href',
    /\/library\?workspaceId=/u,
  )
  await expect(page.getByTestId('editor-handoff-submit')).toHaveCount(0)
  await capture(page, 'empty')
  await expect.soft(page.getByTestId('editor-init-frames')).toBeHidden({ timeout: 500 })
  await page.goto(blank.replace('/editor?', '/preview?') + '&studio=1')
  await expect(page.getByTestId('preview-ensure')).toBeDisabled()
  await capture(page, 'empty-preview')
  await expect.soft(page.getByTestId('preview-cleanup')).toHaveCount(0, { timeout: 500 })
  await page.goto(editor)
  await expect(page.getByTestId('editor-source-select')).toHaveValue(s.sourceAssetId)
  await initializeRevisionZero(page)
  await waitReadyPreview(page)
  await fillRevisionOneDraft(page, s)
  await saveRevisionOne(page)
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-preview-replacement-image')).toBeVisible()
  await capture(page, 'editor')
  const second = page.getByRole('button', { name: /定位镜头 2/u })
  await expect.soft(second).toBeInViewport({ timeout: 600 })
}
async function checkEditing(page: Page, editor: string) {
  const second = page.getByRole('button', { name: /定位镜头 2/u })
  await page.goto(editor + '&studio=1')
  await waitReadyPreview(page)
  await capture(page, 'studio')
  await touchLocate(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const slider = page.getByRole('slider', { name: '工程播放头' })
  const play = page.getByRole('button', { name: '播放工程预览' })
  await expect.soft(play).toBeVisible({ timeout: 500 })
  await expect
    .soft(page.getByRole('button', { name: '插入 首秒替换图' }))
    .toBeInViewport({ ratio: 0.98, timeout: 500 })
  await play.press('Enter')
  const pause = page.getByRole('button', { name: '暂停工程预览' })
  await expect(pause).toBeFocused()
  await pause.press('Space')
  await expect(play).toBeFocused()
  await slider.press('Home')
  await slider.press('ArrowRight')
  await expect(slider).toHaveValue('1')
  await expect(slider).toBeFocused()
  await page.getByRole('button', { name: '放大时间轴' }).press('Enter')
  await slider.press('End')
  await expect(slider).toHaveValue('59')
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('后段保留原音轨')
  await slider.press('Home')
  await expect(slider).toHaveValue('0')
  const timeline = page.getByRole('region', { name: '工程时间轴' })
  for (const label of ['画面', '字幕', '原音轨']) {
    await expect.soft(timeline.getByText(label, { exact: true })).toBeVisible({ timeout: 500 })
  }
  expect(await timeline.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  await checkHistoryAndExport(page)
  await page.goto(editor)
  await waitReadyPreview(page)
  await second.press('Enter', { timeout: 2000 })
  await expect(slider).toHaveValue('30')
  await expect(second).toBeFocused()
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('后段保留原音轨')
}

async function checkHistoryAndExport(page: Page) {
  await page.locator('[data-testid="editor-history-select"][data-revision="0"]').press('Enter')
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
  await page.getByTestId('editor-view-latest').press('Enter')
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1')
  await page.getByRole('link', { name: '工程交接', exact: true }).press('Enter')
  await expect.soft(page.getByTestId('editor-handoff-panel')).toBeInViewport()
  await page.getByRole('link', { name: '成片与工程导出', exact: true }).press('Enter')
  await expect.soft(page.getByTestId('editor-export-panel')).toBeInViewport()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载工程 JSON' }).press('Enter')
  expect((await download).suggestedFilename()).toMatch(/r1\.json$/u)
  await page.getByRole('combobox', { name: '成片规格' }).selectOption('720p')
  await page.getByTestId('editor-export-create').click()
  const record = page.getByTestId('editor-export-record').filter({ hasText: '720p' })
  await expect(record).toContainText('720 × 1280', { timeout: 45000 })
  expect((await downloadExportItem(page, record, 'subtitle')).bytes.toString()).toContain('后段保留原音轨')
  expect((await downloadExportItem(page, record, 'video')).bytes.length).toBeGreaterThan(1000)
}
async function checkPreview(page: Page, s: EditorWebServices, editor: string) {
  const url = editor.replace('/editor?', '/preview?') + '&assetId=' + s.sourceAssetId
  await page.goto(url)
  const select = page.getByTestId('preview-asset-select')
  await expect(select).toHaveValue(s.sourceAssetId)
  const ensure = page.getByTestId('preview-ensure')
  await ensure.click()
  await expect(page.getByTestId('preview-video')).toHaveAttribute('data-metadata', 'true', {
    timeout: 20000,
  })
  await page.getByTestId('preview-video').evaluate(async (el) => {
    const v = el as HTMLVideoElement
    v.muted = true
    await v.play()
    v.pause()
  })
  await capture(page, 'preview')
  await page.goto(url + '&studio=1')
  await expect(select).toHaveValue(s.sourceAssetId)

  await changeDuringRequest(page, s)
  await page.route(
    '**/versions/*/preview',
    (route) => route.fulfill({ status: 503, json: { message: '预览暂不可用' } }),
    { times: 1 },
  )
  await ensure.press('Enter')
  await expect(page.getByTestId('preview-error')).toContainText('预览暂不可用')
  await capture(page, 'failure')
  await ensure.press('Enter')
  await expect(page.getByTestId('preview-video')).toHaveAttribute('data-metadata', 'true')
  await expect(page.getByTestId('preview-error')).toHaveCount(0)
  await capture(page, 'proxy-studio')
  await page.getByText('原片与代理参数、导出和授权').press('Enter')
  await expect(page.getByTestId('preview-export-note')).toHaveAttribute(
    'data-original-version',
    s.sourceVersionId,
  )
  await page.getByTestId('preview-map-seconds').fill('0.5')
  await page.getByTestId('preview-map-submit').click()
  await expect(page.getByTestId('preview-map-result')).toHaveAttribute('data-status', 'ok')
  await select.selectOption(s.imageAssetId)
  await expect(page.getByTestId('preview-map-result')).toHaveCount(0)
  await expect(page.getByTestId('preview-video')).toHaveCount(0)
}
async function changeDuringRequest(page: Page, s: EditorWebServices) {
  const select = page.getByTestId('preview-asset-select')
  const ensure = page.getByTestId('preview-ensure')
  const gate = deferred()
  const pending = deferred()
  await page.route(
    '**/versions/*/preview',
    async (route) => {
      const response = await route.fetch()
      pending.resolve()
      await gate.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const finished = page.waitForEvent(
    'requestfinished',
    (req) => req.url().endsWith('/preview') && req.method() === 'POST',
  )
  await ensure.click()
  await pending.promise
  try {
    await select.focus()
    await select.selectOption(s.imageAssetId, { timeout: 3000 })
  } finally {
    gate.resolve()
  }
  await finished
  await expect(select).toBeFocused()
  await expect(ensure).toBeEnabled()
  await expect.soft(page.getByTestId('preview-player')).toHaveCount(0)
  await select.selectOption(s.sourceAssetId)
}
async function checkViewer(page: Page, s: EditorWebServices, editor: string) {
  const blank = await createProject(s.apiBase, s.cookie, s.workspaceId, 'cy', '审阅空工程')
  const viewer = await createSessionAccount(s.apiBase, 'cy-editor-viewer@example.test', '剪辑审阅者')
  const invitation = await inviteMember(s.apiBase, s.cookie, s.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(s.apiBase, viewer.cookie, invitation)
  const separator = viewer.cookie.indexOf('=')
  await page.context().clearCookies()
  await page.context().addCookies([
    {
      name: viewer.cookie.slice(0, separator),
      value: viewer.cookie.slice(separator + 1).split(';')[0]!,
      url: s.webBase,
    },
  ])
  await page.goto(editor)
  await expect(page.getByTestId('editor-draft-readonly')).toBeVisible()
  await expect(page.getByRole('region', { name: '工程素材' })).toHaveCount(0)
  for (const id of ['editor-save', 'editor-handoff-submit', 'editor-export-create'])
    await expect(page.getByTestId(id)).toHaveCount(0)
  await capture(page, 'viewer-editor')
  await expect.soft(page.getByTestId('editor-pause-toggle')).toHaveCount(0)
  await expect(page.getByTestId('editor-pause-status')).toBeVisible()
  await expect.soft(page.getByTestId('editor-preview-placeholder')).toHaveCount(0)
  await expect.soft(page.getByTestId('editor-preview-ensure')).toHaveCount(0)
  await page.goto(editor.replace('/editor?', '/preview?'))
  await expect(page.getByTestId('preview-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('preview-asset-select')).toBeEnabled()
  for (const id of ['preview-ensure', 'preview-cleanup']) await expect(page.getByTestId(id)).toHaveCount(0)
  await capture(page, 'viewer-preview')
  await checkOriginal(page, s, capture)
  await checkEmptyViewer(page, editor.replace(s.projectId, blank.id), capture)
}

test('CY 窄屏图书交接复用同一修订，桌面可回访并拖放素材', async ({ page }) => {
  const s = await startDeliveryWebServices()
  try {
    const blocked = await isolate(page, s)
    await loginDelivery(page, s)
    const seed = {
      kind: 'book-draft' as const,
      sourceId: 'editor-ux-book',
      sourceTitle: '镜头与书页',
      projectName: '剪辑交接',
      initialSubtitle: '书页',
      bookId: s.book.id,
    }
    await initializeSourceEditor(page, s, s.bookSource, '原始字幕')
    await checkInterrupt(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: '工程交接', exact: true }).press('Enter')
    await expect(page.getByTestId('editor-handoff-panel')).toBeFocused()
    const target = await submitNewHandoff(page, s.bookSource, seed)
    await verifyProjectListed(page, s, target, seed.projectName)
    await submitRepeatedHandoff(page, s, s.bookSource, seed, target)
    await page.getByTestId('editor-handoff-notice').scrollIntoViewIfNeeded()
    await checkContrast(page)
    // 查看已交接工程，拖入当前素材。

    await page.setViewportSize({ width: 1440, height: 900 })
    await openTargetFromHistory(page, s, s.bookSource, target, seed.projectName)
    await waitReadyPreview(page)
    const media = page.getByRole('button', { name: /插入 /u }).first()
    await media.dragTo(page.locator('[data-track="picture"]'))
    await expect(page.getByTestId('editor-replacement-from')).toHaveValue('24')
    await expect(page.getByTestId('editor-replacement-to')).toHaveValue('48')
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function checkContrast(page: Page) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await page.screenshot({ path: capturePath('handoff', 390, colorScheme) })
    const contrast = await page.getByTestId('editor-handoff-open-target').evaluate((button) => {
      const luminance = (color: string) => {
        const values = (color.match(/\d+/gu) ?? [])
          .map((value) => Number(value) / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        return 0.2126 * values[0]! + 0.7152 * values[1]! + 0.0722 * values[2]!
      }
      const style = getComputedStyle(button)
      const a = luminance(style.color),
        b = luminance(style.backgroundColor)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    })
    console.log('交接按钮对比度', colorScheme, contrast)
    expect.soft(contrast).toBeGreaterThanOrEqual(4.5)
  }
}

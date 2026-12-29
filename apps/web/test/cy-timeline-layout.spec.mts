import { expect, test as base, type Page } from '@playwright/test'
import { createSessionAccount, inviteMember, removeMember } from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import { openEditor, initializeRevisionZero, waitReadyPreview } from './support/cy-001-editor-flow.mts'

async function checkViews(page: Page) {
  const region = (name: string) => page.getByRole('region', { name, exact: true })
  await expect(region('播放器').getByTestId('editor-preview-video')).toBeVisible()
  await expect(region('修订与预览操作').getByTestId('editor-preview-status')).toBeVisible()
  await expect(region('时间线').getByRole('slider', { name: '工程播放头' })).toHaveValue('58')
  await expect(region('工程素材')).toHaveCount(1)
  await expect(region('剪辑参数与修订')).toHaveCount(1)
  const screens = [
    { width: 1440, height: 960, reducedMotion: 'no-preference' },
    { width: 820, height: 960, reducedMotion: 'no-preference' },
    { width: 390, height: 844, reducedMotion: 'reduce' },
  ] as const
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const { width, height, reducedMotion } of screens) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme, reducedMotion })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(region('工程时间轴')).toBeInViewport({ ratio: 0.98 })
      await expect(region('播放器')).toBeInViewport({ ratio: 0.98 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect(page.getByRole('button', { name: '插入 首秒替换图' })).toBeInViewport({ ratio: 0.99 })
      const slider = region('时间线').getByRole('slider', { name: '工程播放头' })
      await slider.click({ trial: true, timeout: 2000 })
      await page.screenshot({
        path: test.info().outputPath('timeline-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
}

const test = base.extend<{ editor: EditorWebServices }>({
  editor: [
    async ({ page }, use) => {
      const s = await startEditorWebServices()
      const blocked: string[] = []
      try {
        await blockExternal(
          page,
          s.webBase,
          blocked,
          [s.platform.url, s.simulator.url].map((url) => new URL(url).origin),
        )
        await openEditor(page, s)
        await initializeRevisionZero(page)
        await waitReadyPreview(page)
        await use(s)
        expect(blocked).toEqual([])
      } finally {
        await s.close()
      }
    },
    { auto: true },
  ],
})

test('CY-001 剪辑台变宽和收放后保留草稿、播放器与定位，不重复读取或提交', async ({ page }) => {
  const video = page.getByTestId('editor-preview-video')
  const original = await video.elementHandle()
  const field = page.getByTestId('editor-draft-subtitle-text').first()
  await field.fill('待保存的字幕')
  const slider = page.getByRole('slider', { name: '工程播放头' })
  await slider.press('End')
  await slider.press('ArrowLeft')
  const calls: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.includes('/api/')) calls.push(r.url())
  })
  const grip = page.getByRole('separator', { name: '调整剪辑参数与修订宽度' })
  await grip.press('Home')
  await grip.press('ArrowLeft')
  await page.getByRole('button', { name: '折叠剪辑参数与修订' }).press('Enter')
  await page.getByRole('button', { name: '展开剪辑参数与修订' }).press('Enter')
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => !el.seeking && el.readyState >= 2))
    .toBe(true)
  await checkViews(page)
  await page.setViewportSize({ width: 1440, height: 960 })
  await expect(grip).toHaveAttribute('aria-valuenow', '238')
  await expect(field).toHaveValue('待保存的字幕')
  await expect(slider).toHaveValue('58')
  expect(await video.evaluate((el, start) => el === start, original)).toBe(true)
  expect(calls).toEqual([])
})

test('CY-001 只读可看修订，撤权刷新不再展示工程和播放地址', async ({ page, editor: s }) => {
  const viewer = await createSessionAccount(s.apiBase, 'timeline-viewer@example.test', '只读审片')
  await inviteMember(s.apiBase, s.cookie, s.workspaceId, viewer.email, 'viewer')
  const projectUrl = page.url()
  await page.context().clearCookies()
  await loginBrowserAccount(page, s.webBase, viewer.email)
  await page.goto(projectUrl)
  await expect(page.getByTestId('editor-draft-readonly')).toBeVisible()
  await expect(page.getByTestId('editor-history-panel')).toBeVisible()
  await expect(page.getByTestId('editor-save')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-ensure')).toHaveCount(0)
  await removeMember(s.apiBase, s.cookie, s.workspaceId, viewer.userId)
  await page.reload()
  await expect(page.getByTestId('editor-denied')).toBeVisible()
  await expect(page.getByTestId('editor-workspace')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-video')).toHaveCount(0)
})

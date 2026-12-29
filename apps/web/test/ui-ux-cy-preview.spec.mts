import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { assignMemberByEmail, createSessionAccount, removeMember } from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { startEditorWebServices, type EditorWebServices } from './support/editor-web-services.mts'
import { openEditor } from './support/cy-001-editor-flow.mts'
import { deferred } from '../../api/test/support/worker-platform-proxy.mts'

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
async function inspect(page: Page, info: TestInfo, kind: 'failure' | 'preview') {
  for (const width of [390, 820, 1440]) {
    const height = width === 390 ? 844 : 960
    await page.setViewportSize({ width, height })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: info.outputPath(kind + '-' + width + '-' + colorScheme + '.png') })
      const box = await page.getByTestId(kind === 'preview' ? 'preview-video' : 'preview-empty').boundingBox()
      if (!box) throw new Error('未显示预览或恢复提示')
      console.log(kind, width, colorScheme, box)
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if (kind === 'preview') {
        expect.soft(box.y).toBeLessThan(height * 0.4)
        expect.soft(box.y + box.height).toBeLessThan(height)
      } else expect.soft(box.height).toBeLessThan(height * 0.2)
    }
  }
}
test('CY 代理预览首屏保留选片与播放，失败就地恢复且不重复提交', async ({ page }, info) => {
  const s = await startEditorWebServices()
  const gate = deferred()
  try {
    const blocked: string[] = []
    await blockExternal(
      page,
      s.webBase,
      blocked,
      [s.platform.url, s.simulator.url].map((u) => new URL(u).origin),
    )
    await openEditor(page, s)
    await page.goto(page.url().replace('/editor?', '/preview?') + '&assetId=' + s.sourceAssetId)
    const ensure = page.getByTestId('preview-ensure')
    await expect(ensure).toBeEnabled()
    let requests = 0
    await page.route(
      '**/versions/*/preview',
      async (route) => {
        requests++
        await gate.promise
        await route.fulfill({ status: 503, json: { message: '预览暂不可用' } })
      },
      { times: 1 },
    )
    await ensure.tap()
    await expect(ensure).toBeDisabled()
    await page.screenshot({ path: info.outputPath('loading.png') })
    await page.keyboard.press('Enter')
    gate.resolve()
    await expect(page.getByTestId('preview-error')).toContainText('预览暂不可用')
    expect(requests).toBe(1)
    await inspect(page, info, 'failure')
    await ensure.press('Enter')
    await expect(page.getByTestId('preview-video')).toHaveAttribute('data-metadata', 'true', {
      timeout: 20000,
    })
    await expect(page.getByTestId('preview-error')).toHaveCount(0)
    await checkPlayback(page, info)
    await checkReader(page, s)
    expect(blocked).toEqual([])
  } finally {
    gate.resolve()
    await s.close()
  }
})

async function checkPlayback(page: Page, info: TestInfo) {
  const video = page.getByTestId('preview-video')
  const position = await video.evaluate(async (node) => {
    const media = node as HTMLVideoElement
    await media.play()
    await new Promise<void>((resolve) => {
      function onTime() {
        if (media.currentTime < 0.35) return
        media.removeEventListener('timeupdate', onTime)
        media.pause()
        resolve()
      }
      media.addEventListener('timeupdate', onTime)
    })
    return media.currentTime
  })
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/assets')) calls.push(request.method() + ' ' + request.url())
  })
  await inspect(page, info, 'preview')
  await expect(page.locator('[data-layout="browser"]')).toHaveCount(1)
  await page.setViewportSize({ width: 390, height: 844 })
  const toggle = page.getByRole('button', { name: '帧映射与缓存' })
  await toggle.press('Enter')
  const time = page.getByTestId('preview-map-seconds')
  await time.fill('0.25')
  await time.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(time).toBeHidden()
  await toggle.press('Enter')
  await expect(time).toHaveValue('0.25')
  await expect(video).toHaveJSProperty('currentTime', position)
  expect(calls).toEqual([])
}

async function checkReader(page: Page, s: EditorWebServices) {
  const viewer = await createSessionAccount(s.apiBase, 'preview-reader@example.test', '预览只读')
  const id = await assignMemberByEmail(s.apiBase, s.workspaceId, viewer.email, 'viewer')
  await login(page, s.webBase, viewer.cookie)
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/assets/')) calls.push(new URL(r.url()).pathname)
  })
  await page.reload()
  const open = page.getByRole('button', { name: '查看原片' })
  await expect(open).toBeVisible()
  await expect(page.getByTestId('preview-ensure')).toHaveCount(0)
  await expect(page.getByTestId('preview-cleanup')).toHaveCount(0)
  expect(calls).toEqual([])
  await open.press('Enter')
  await expect(page.getByTestId('preview-original')).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 960 })
  await expect(page.getByTestId('preview-original')).toBeVisible()
  await removeMember(s.apiBase, s.cookie, s.workspaceId, id)
  await page.reload()
  await expect(page.getByTestId('preview-denied')).toBeVisible()
  await expect(page.getByTestId('preview-workspace')).toHaveCount(0)
  expect(calls).toEqual([expect.stringMatching(/\/read-grants$/u)])
}

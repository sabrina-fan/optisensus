import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startEditorWebServices } from './support/editor-web-services.mts'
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
    await inspect(page, info, 'preview')
    expect(blocked).toEqual([])
  } finally {
    gate.resolve()
    await s.close()
  }
})

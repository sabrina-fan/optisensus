import { test, expect, type Page, type Locator, type Request } from '@playwright/test'
import { loginOwner, selectModel, fillPrompt } from './support/ic-008-video-flow.mts'
import { setupVideoRuntime, IC008_MODELS } from './support/ic-008-video-runtime.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'
import { login, openWorkflowPage } from './support/sh-005-workflow-web-flow.mts'

test.use({ hasTouch: true })

async function resize(page: Page, field: Locator, action: Locator) {
  const draft = await field.inputValue()
  const requests: string[] = []
  const observe = (req: Request) => {
    const path = new URL(req.url()).pathname
    if (req.method() !== 'GET' || path.startsWith('/api/workbench/')) requests.push(req.method() + ' ' + path)
  }
  page.on('request', observe)
  await field.focus()
  const position = await field.evaluate((el: HTMLInputElement | HTMLTextAreaElement) => el.selectionStart)
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(field).toBeFocused()
      expect(await field.evaluate((el: HTMLInputElement | HTMLTextAreaElement) => el.selectionStart)).toBe(
        position,
      )
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: test.info().outputPath(width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      await expect(field).toHaveValue(draft)
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      if (width === 1440) await expect.soft(field).toBeInViewport({ ratio: 1, timeout: 300 })
      await expect.soft(action).toBeInViewport({ ratio: 1, timeout: 300 })
    }
  }
  page.off('request', observe)
  expect(requests).toEqual([])
}

test('视频变宽与收窄保留输入焦点，首屏可核价', async ({ page }) => {
  const s = await setupVideoRuntime()
  try {
    await loginOwner(page, s)
    await page.goto(page.url() + '&studio=1')
    await selectModel(page, IC008_MODELS.full)
    await fillPrompt(page, '合成镜头 · 海岸日出')
    await resize(page, page.getByTestId('video-param-prompt'), page.getByTestId('video-submit'))
    const info = page.getByTestId('video-model-info')
    await info.locator('summary').tap()
    await expect(info).toHaveJSProperty('open', true)
    expect(s.services.blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('编排切换宽度不重读或丢草稿，首屏可运行样例', async ({ page }) => {
  const blocked: string[] = []
  const s = await startWorkflowWebServices()
  try {
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    await openWorkflowPage(page, s, 'cy')
    await page.goto(page.url() + '&studio=1')
    const name = page.getByLabel('工作流名称')
    await name.fill('合成未发布草稿')
    await resize(page, name, page.getByTestId('workflow-start-run'))
    await page.getByText('编排与依赖', { exact: true }).tap()
    await expect(page.getByTestId('workflow-definition-steps')).toBeVisible()
    await page.getByRole('button', { name: '发布新工作流' }).tap()
    await expect(page.getByText('当前版本 v1')).toBeVisible()
    await page.getByRole('button', { name: '运行已发布版本' }).press('Enter')
    const run = page.getByTestId('workflow-run')
    await expect(run).toContainText('定义 v1')
    const runId = await run.getAttribute('data-run-id')
    await page.getByRole('button', { name: '发布新版本' }).tap()
    await expect(page.getByText('当前版本 v2')).toBeVisible()
    await page.reload()
    await expect(page.getByText('当前版本 v2')).toBeVisible()
    await expect(run).toHaveAttribute('data-run-id', runId!)
    await expect(run).toContainText('定义 v1')
    await expect(page.getByTestId('workflow-run-item')).toHaveAttribute('aria-pressed', 'true')
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

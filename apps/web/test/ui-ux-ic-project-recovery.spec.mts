import { test, expect, type Page, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import { login } from './support/ic-006-image-workflow-web-flow.mts'

function watch(page: Page) {
  const writes: string[] = []
  page.on('request', (req) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) writes.push(new URL(req.url()).pathname)
  })
  return writes
}
async function shots(page: Page, stage: string, target: Locator) {
  for (const width of [390, 820, 1440]) {
    const reducedMotion = width === 390 ? 'reduce' : 'no-preference'
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => scrollTo(0, 0))
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(page.getByTestId('image-workflow-run-empty')).toBeHidden()
      await expect(target).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: test.info().outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
}

test('只读工作流初次加载失败不显示虚假空历史，键盘重试只重读一次', async ({ page }) => {
  const blocked: string[] = []
  const s = await startImageWorkflowWebServices()
  try {
    await blockExternal(page, s.webBase, blocked)
    await login(page, s, s.viewerEmail)
    const writes = watch(page)
    let reads = 0
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/image-workflows/runs', async (route) => {
      reads++
      if (reads !== 1) return route.continue()
      await pending
      await route.fulfill({
        status: 503,
        json: { code: 'WORKBENCH_UPSTREAM_UNAVAILABLE', message: '运行记录暂不可用' },
      })
    })
    const path = '/workbench/ic/projects/' + s.projectId + '/image-workflows?workspaceId=' + s.workspaceId
    await page.goto(s.webBase + path, { waitUntil: 'domcontentloaded' })
    const title = page.getByRole('heading', { level: 1 })
    await expect(title).toBeVisible()
    await expect(page.getByTestId('image-workflow-loading')).toBeVisible()
    await shots(page, 'loading-flow', page.getByTestId('image-workflow-loading'))
    release()
    await expect(page.getByTestId('image-workflow-error')).toBeVisible()
    await shots(page, 'failed-flow', page.getByRole('button', { name: '重新加载工作流' }))
    await expect.soft(page.getByTestId('image-workflow-run-empty')).toBeHidden({ timeout: 500 })
    expect(reads).toBe(1)
    const retry = page.getByRole('button', { name: '重新加载工作流' })
    await expect(retry).toBeVisible()
    const before = page.url()
    await retry.press('Enter')
    await expect(page).toHaveURL(before)
    await expect(page.getByTestId('image-workflow-run-empty')).toBeVisible()
    await expect(page.getByTestId('image-workflow-error')).toBeHidden()
    await expect(page.getByTestId('image-workflow-bind-button')).toBeDisabled()
    expect(reads).toBe(2)
    expect([...writes, ...blocked]).toEqual([])
  } finally {
    await s.close()
  }
})

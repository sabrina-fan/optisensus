import { test, expect, type Page, type Locator } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'
import {
  login,
  bindConfigNodeInUi,
  fillRunItem,
  openImageWorkflowsPage,
} from './support/ic-006-image-workflow-web-flow.mts'

function watch(page: Page) {
  const writes: string[] = []
  page.on('request', (req) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) writes.push(new URL(req.url()).pathname)
  })
  return writes
}
async function shots(page: Page, stage: string, target: Locator, hidden: Locator) {
  for (const width of [390, 820, 1440]) {
    const reducedMotion = width === 390 ? 'reduce' : 'no-preference'
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => scrollTo(0, 0))
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(hidden).toBeHidden()
      await expect(target).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: test.info().outputPath(stage + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
}

async function openSharedWorkflowLayout(page: Page) {
  const surface = page.getByTestId('image-workflows-page')
  await expect(surface).toHaveCSS('container-type', 'inline-size')
  const layout = page.locator('[data-mode="embedded"][data-layout="canvas"]')
  await expect(layout).toHaveCount(1)
  await expect(layout).toHaveAttribute('data-scroll', 'shared')
  await expect(layout).toHaveAttribute('data-container', 'none')
  const assets = layout.getByRole('region', { name: '模板与画布' })
  const assetPanel = assets.locator('..')
  await expect(assets).toBeVisible()
  await expect(assetPanel).toHaveAttribute('data-collapsible', 'false')
  await expect(assetPanel).toHaveAttribute('data-presentation', 'inline')
  await expect(layout.getByRole('button', { name: '模板与画布', exact: true })).toHaveCount(0)
  const main = layout.locator('[data-workspace-main]')
  expect(await main.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible')
  const assetsNode = await assetPanel.elementHandle()
  if (!assetsNode) throw new Error('常驻模板区未挂载')
  return {
    assets,
    assetPanel,
    assetsNode,
    template: page.getByTestId('image-workflow-template-select'),
    error: page.getByTestId('image-workflow-error'),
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
    const empty = page.getByTestId('image-workflow-run-empty')
    await shots(page, 'loading-flow', page.getByTestId('image-workflow-loading'), empty)
    release()
    await expect(page.getByTestId('image-workflow-error')).toBeVisible()
    await shots(page, 'failed-flow', page.getByRole('button', { name: '重新加载工作流' }), empty)
    await expect.soft(page.getByTestId('image-workflow-run-empty')).toBeHidden({ timeout: 500 })
    expect(reads).toBe(1)
    const retry = page.getByRole('button', { name: '重新加载工作流' })
    await expect(retry).toBeVisible()
    const before = page.url()
    await retry.press('Enter')
    await expect(page).toHaveURL(before)
    await expect(page.getByTestId('image-workflow-run-empty')).toBeVisible()
    await expect(page.getByTestId('image-workflow-error')).toBeHidden()
    await expect(page.getByTestId('image-workflow-bind-button')).toHaveCount(0)
    await expect(page.getByTestId('image-workflow-bindings')).toHaveCount(0)
    await expect(page.getByTestId('image-workflow-composer')).toHaveCount(0)
    expect(reads).toBe(2)
    expect([...writes, ...blocked]).toEqual([])
  } finally {
    await s.close()
  }
})

test('画布切换宽度与键盘查看运行记录保留编辑选区、绑定和请求标识', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await login(page, s)
    await page.setViewportSize({ width: 390, height: 900 })
    await openImageWorkflowsPage(page, s)
    const { assetPanel, assetsNode, template, error } = await openSharedWorkflowLayout(page)
    await shots(page, 'unbound', template, error)
    await page.setViewportSize({ width: 820, height: 900 })
    await expect(template).toBeInViewport()
    const node = await template.elementHandle()
    await page.setViewportSize({ width: 1180, height: 760 })
    await bindConfigNodeInUi(page, { ...s.syncTemplate, ...s.syncCanvas, templateName: s.syncTemplate.name })
    await expect(assetPanel).toHaveAttribute('data-narrow-placement', 'after')
    expect(await assetsNode.evaluate((el) => el.isConnected)).toBe(true)
    await fillRunItem(page, 0, '海岸灯塔', { subject: '海边的白色灯塔' })
    const history = page.getByTestId('image-workflow-run-history')
    await expect(history).toBeVisible()
    const writes = watch(page)
    const requestCount = s.simulator.requests.length
    const reads: string[] = []
    page.on('request', (req) => {
      if (req.method() === 'GET' && req.url().includes('/image-workflows')) reads.push(req.url())
    })
    const label = page.getByTestId('image-workflow-item-label-0')
    const key = page.getByTestId('image-workflow-idempotency-key')
    const original = (await key.textContent()) ?? ''
    expect(original).not.toBe('')
    await label.focus()
    await label.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 3))
    await shots(page, 'canvas', label, error)
    await expect(page.getByText(/生成可能消耗模型额度/)).toBeInViewport({ ratio: 1 })
    expect(await node?.evaluate((el) => el.isConnected)).toBe(true)
    await expect(template).toHaveCount(1)
    await expect(label).toBeFocused()
    expect(await label.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
      1, 3,
    ])
    await page.setViewportSize({ width: 390, height: 900 })
    await expect(template).toBeVisible()
    expect(await template.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThan(
      await label.evaluate((el) => el.getBoundingClientRect().bottom),
    )
    await checkHistory(page, history)
    await expect(page.getByText(/生成可能消耗模型额度/)).toBeVisible()
    await expect(label).toHaveValue('海岸灯塔')
    await expect(page.getByTestId('image-workflow-binding-item')).toHaveAttribute('aria-pressed', 'true')
    await expect(key).toHaveText(original)
    await expect(page.getByTestId('image-workflow-run-button')).toHaveCount(1)
    expect([...reads, ...writes, ...blocked]).toEqual([])
    expect(s.simulator.requests).toHaveLength(requestCount)
    expect(s.simulator.requests).not.toContainEqual(
      expect.objectContaining({ method: 'POST', path: '/v1/models/invocations' }),
    )
  } finally {
    await s.close()
  }
})

async function checkHistory(page: Page, history: Locator) {
  const toggle = page.getByRole('button', { name: '运行记录', exact: true })
  await expect(toggle).toBeVisible({ timeout: 1500 })
  await expect(history).toBeHidden()
  await toggle.press('Enter')
  await expect(history).toBeVisible()
  await toggle.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(history).toBeHidden()
}

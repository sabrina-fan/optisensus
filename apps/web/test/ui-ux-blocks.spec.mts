import { test, expect, type Page, type Locator, type Request } from '@playwright/test'
import { loginOwner, selectModel, fillPrompt } from './support/ic-008-video-flow.mts'
import { setupVideoRuntime, IC008_MODELS } from './support/ic-008-video-runtime.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWorkflowWebServices } from './support/sh-005-workflow-web-services.mts'
import { login, openWorkflowPage } from './support/sh-005-workflow-web-flow.mts'

import { publish, setup } from './sh-workflow-run-fixture.mts'
import { assertPageHealthy } from './support/ui-001-layout-audit.mts'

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
  for await (const { width, colorScheme } of screenSizes(page)) {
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
    await assertPageHealthy(page, '工作区' + width, colorScheme)
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (width === 1440) await expect.soft(field).toBeInViewport({ ratio: 1, timeout: 300 })
    await expect.soft(action).toBeInViewport({ ratio: 1, timeout: 300 })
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

test('只读工作流优先展示步骤名称，高级验证可展开但不可提交', async ({ page }) => {
  const blocked: string[] = []
  const services = await startWorkflowWebServices()
  try {
    await blockExternal(page, services.webBase, blocked)
    await login(page, services, services.viewerEmail)
    await openWorkflowPage(page, services, 'cy')
    await page.getByText('编排与依赖', { exact: true }).press('Enter')
    const steps = page.getByTestId('workflow-definition-steps')
    await expect(steps).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('viewer.png') })
    expect(await steps.innerText()).not.toContain('draft-preview')
    const cycle = page.getByTestId('workflow-demo-cycle')
    await expect(cycle).toBeHidden()
    await page.getByText('高级验证', { exact: true }).press('Enter')
    await expect(cycle).toBeVisible()
    await expect(cycle).toBeDisabled()
    await expect(page.getByTestId('workflow-demo-missing')).toBeDisabled()
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

test('成员编辑媒体版本与原始参数双向同步，运行保留已发布版本', async ({ page }) => {
  const s = await startWorkflowWebServices()
  const blocked: string[] = []
  try {
    await blockExternal(page, s.webBase, blocked)
    const ctx = await setup(s)
    await publish(page, ctx, ctx.cy)
    const version = page.getByLabel('媒体版本编号')
    const raw = page.locator('textarea[name="inputs"]')
    await expect(raw).toBeHidden()
    await version.fill('av-edited')
    await version.press('Enter')
    await expect(page.getByTestId('workflow-run')).toHaveCount(0)
    await page.getByText('原始参数（JSON）', { exact: true }).press('Enter')
    const value: unknown = JSON.parse(await raw.inputValue())
    if (
      !value ||
      typeof value !== 'object' ||
      !('source' in value) ||
      !value.source ||
      typeof value.source !== 'object' ||
      !('versionId' in value.source)
    )
      throw new Error('缺少样例版本')
    expect(value.source.versionId).toBe('av-edited')
    await raw.fill('{')
    await expect(version).toBeDisabled()
    await raw.fill(JSON.stringify({ ...value, source: { ...value.source, versionId: 'av-from-json' } }))
    await expect(version).toHaveValue('av-from-json')
    await page.getByText('原始参数（JSON）', { exact: true }).tap()
    await version.fill('av-final')
    expect(JSON.parse(await raw.inputValue())).toEqual({
      ...value,
      source: { ...value.source, versionId: 'av-final' },
    })
    await version.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath('member.png') })
    await inspectWidths(page, '成员输入')
    await page.getByRole('button', { name: '运行已发布版本' }).press('Enter')
    await expect(page.getByTestId('workflow-run')).toContainText('定义 v2')
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function inspectWidths(page: Page, label: string) {
  for await (const { width, colorScheme } of screenSizes(page)) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({
      path: test.info().outputPath(label + width + colorScheme + '.png'),
      fullPage: true,
      animations: 'disabled',
    })
    await assertPageHealthy(page, label + width, colorScheme)
  }
}

async function* screenSizes(page: Page) {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      yield { width, colorScheme }
    }
  }
}
test('项目视频只滑到声明时长，切到底部不重挂或发请求', async ({ page }) => {
  const s = await setupVideoRuntime()
  try {
    await loginOwner(page, s)
    await selectModel(page, IC008_MODELS.full)
    await fillPrompt(page, '保留镜头')
    const slider = page.getByRole('slider', { name: '时长档位' })
    await slider.press('ArrowRight', { timeout: 3000 })
    const duration = page.getByTestId('video-param-duration')
    await expect(duration).toHaveValue('10')
    await duration.selectOption('6')
    await expect(slider).toHaveAttribute('aria-valuetext', '6 秒')
    const prompt = page.getByTestId('video-param-prompt')
    const node = await prompt.elementHandle()
    const requests: string[] = []
    page.on('request', (r) => requests.push(r.url()))
    const bottom = page.getByRole('button', { name: '底部', exact: true })
    await bottom.tap()
    await expect(bottom).toHaveAttribute('aria-pressed', 'true')
    expect((await prompt.boundingBox())!.y).toBeGreaterThan(
      (await page.getByTestId('video-task-panel').boundingBox())!.y,
    )
    await page.screenshot({ path: test.info().outputPath('bottom.png'), fullPage: true })
    await inspectWidths(page, '底部布局')
    await page.getByRole('button', { name: '侧边', exact: true }).press('Enter')
    expect(await node!.evaluate((el) => el.isConnected)).toBe(true)
    await expect(prompt).toHaveValue('保留镜头')
    expect(requests).toEqual([])
    expect(s.services.blocked).toEqual([])
  } finally {
    await s.close()
  }
})

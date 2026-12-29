import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

async function mount(page: Page) {
  const input = fileURLToPath(new URL('./support/ui-foundation.tsx', import.meta.url))
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    oxc: { jsx: { runtime: 'automatic' } },
    build: { write: false, rolldownOptions: { input } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('公共组件样例构建失败')
  await page.route('**/*', (route) => route.abort())
  page.on('pageerror', (error) => {
    throw error
  })
  for (const path of [
    '../../packages/ui/src/tokens.css',
    '../../packages/ui/src/styles.css',
    'app/globals.css',
  ])
    await page.addStyleTag({ path })
  await page.addScriptTag({ content: result.output[0].code })
  await expect(page.getByRole('heading', { name: '交付记录', exact: true })).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await mount(page)
})

test('表单默认非必填，信息提示与小尺寸动作保留可访问语义', async ({ page }) => {
  const name = page.getByTestId('name')
  await expect(name).not.toHaveAttribute('required')
  await expect(name).toHaveAccessibleDescription('可稍后补充')
  await expect(page.getByTestId('info-notice')).toHaveAttribute('data-tone', 'info')
  await expect(page.getByTestId('info-notice')).toHaveRole('status')
  await expect(page.getByTestId('small-action')).toHaveClass(/os-button--small/)
})

test('公共组件在三宽双主题容纳长文，业务样式不泄露', async ({ page }, info) => {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t
      }, theme)
      await page.screenshot({
        path: info.outputPath(width + '-' + theme + '.png'),
        fullPage: true,
        animations: 'disabled',
      })
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  }
  await expect(page.locator('.head')).not.toHaveCSS('display', 'flex')
  await expect(page.locator('code').first()).toHaveCSS('padding-left', '0px')
})

test('嵌套抽屉捕获焦点，未保存拦截 Esc 和关闭，逐层返回', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const edit = page.getByRole('button', { name: '编辑', exact: true })
  await edit.click()
  const text = page.getByLabel('说明', { exact: true })
  await expect(text).toBeFocused()
  await text.fill('未保存')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '关闭' }).click()
  await expect(text).toHaveValue('未保存')
  const check = page.getByRole('button', { name: '核对', exact: true })
  await check.click()
  const drawer = page.getByRole('dialog', { name: '资源信息' })
  await expect(drawer).toHaveCSS('animation-name', 'none')
  await page.keyboard.press('Tab')
  await expect(drawer.getByRole('button')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(drawer.getByRole('button')).toBeFocused()
  await page.screenshot({ path: info.outputPath('drawer.png') })
  await page.keyboard.press('Escape')
  await expect(check).toBeFocused()
  await text.fill('')
  await page.keyboard.press('Escape')
  await expect(edit).toBeFocused()
})

test('菜单键盘跳过禁用项，选择和 Esc 返回触发器', async ({ page }) => {
  const trigger = page.getByRole('button', { name: '更多' })
  await trigger.press('Enter')
  await expect(page.getByRole('menuitem', { name: '复制' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: '查看' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(trigger).toBeFocused()
  await expect(page.locator('output')).toHaveText('查看')
  await trigger.press('Space')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('重试未结束只发一次，字段错误可读，技术详情按需展开', async ({ page }) => {
  for (const kind of [
    'loading',
    'empty',
    'forbidden',
    'error',
    'session-expired',
    'offline-recovery',
    'in-progress',
  ]) {
    await expect(page.locator('[data-kind="' + kind + '"]')).toBeVisible()
  }
  await expect(page.getByRole('combobox')).toHaveAccessibleDescription('缺少授权')
  const retry = page.getByRole('button', { name: '重试', exact: true })
  await retry.evaluate((node: HTMLButtonElement) => {
    node.click()
    node.click()
  })
  await expect(page.getByText('请求 1 次')).toBeVisible()
  await expect(page.getByRole('button', { name: /重试/ })).toBeDisabled()
  await page.getByText('结束请求').click()
  await expect(retry).toBeEnabled()
  const summary = page.getByText('技术详情')
  await summary.press('Enter')
  await expect(page.getByRole('alert').getByText(/^clip-/)).toBeVisible()
})

test('撤权立即卸载，触发器消失后回到相邻操作，迟到确认不执行', async ({ page }) => {
  await page.getByRole('button', { name: '受限操作' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByText('核对 1 次')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('核对 1 次')).toBeVisible()
  await page.getByRole('button', { name: '撤销授权' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '受限操作' })).toHaveCount(0)
  const fallback = page.getByRole('button', { name: '返回列表' })
  await expect(fallback).toBeFocused()
  await fallback.press('Enter')
  await expect(page.getByText('确认 0 次')).toBeVisible()
})

test.describe('触控和断点切换', () => {
  test.use({ hasTouch: true })
  test('切换宽度和字体回退保留输入，触摸遮罩尊重未保存保护', async ({ page }, info) => {
    await page.setViewportSize({ width: 820, height: 820 })
    await page.getByRole('button', { name: '编辑', exact: true }).tap()
    const field = page.getByLabel('说明', { exact: true })
    await field.fill('未存 Studio 01 / 320 ms')
    await page.touchscreen.tap(4, 4)
    await expect(field).toHaveValue('未存 Studio 01 / 320 ms')
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--os-font-sans', 'missing-test-font, sans-serif'),
    )
    for (const width of [390, 620, 621, 820, 1440]) {
      await page.setViewportSize({ width, height: 820 })
      await expect(field).toHaveValue('未存 Studio 01 / 320 ms')
      await expect(page.getByRole('button', { name: '关闭' })).toBeInViewport({ ratio: 1 })
    }
    await page.screenshot({ path: info.outputPath('fallback.png') })
    await field.fill('')
    await page.touchscreen.tap(4, 4)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

test('技术详情首次折叠不读取，展开后换主题和宽度不重读，收起卸载再开仅一次', async ({ page }) => {
  const summary = page.getByText('任务信息')
  await expect(page.getByText('读取 0 次')).toBeVisible()
  await summary.press('Enter')
  await expect(page.getByText('读取 1 次')).toBeVisible()
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })
    await expect(summary).toBeFocused()
    await expect(page.getByText('读取 1 次')).toBeVisible()
  }
  await summary.press('Space')
  await expect(
    page
      .locator('details')
      .filter({ has: summary })
      .getByText(/^clip-/),
  ).toHaveCount(0)
  await summary.press('Enter')
  await expect(page.getByText('读取 2 次')).toBeVisible()
})

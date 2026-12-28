import { expect, test, type Page } from '@playwright/test'
import { deferred } from '../../api/test/support/worker-platform-proxy.mts'
import { login, withAssistant } from './support/qa-ica-browser.mts'

async function checkFocus(page: Page, focusShot: string) {
  const overlay = page.getByTestId('director-overlay')
  const close = page.getByTestId('director-close')
  const trigger = page.getByTestId('canvas-director-new')
  const stage = page.getByTestId('director-stage')
  const batch = overlay.getByRole('button', { name: /批量截图/ })
  const model = deferred()
  await page.route(
    '**/ic-005/models/*.glb',
    async (route) => {
      await model.promise
      await route.fallback()
    },
    { times: 1 },
  )
  try {
    await trigger.press('Enter')
    await expect(close).toBeFocused()
    await expect(page.getByTestId('director-stage-canvas')).toBeVisible()
    await expect(stage).toHaveAttribute('data-ready', 'false')
    await page.keyboard.press('Shift+Tab')
    await expect(overlay.locator(':focus')).toHaveCount(1)
    await expect(close).not.toBeFocused()
    await expect(batch).toBeFocused()
    await expect(batch).toBeDisabled()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('director-capture-status')).toHaveAttribute('data-state', 'idle')
  } finally {
    model.resolve()
  }
  await expect(stage).toHaveAttribute('data-ready', 'true')
  await expect(page.getByTestId('director-capture')).toBeEnabled()
  await expect(batch).toBeEnabled()
  await expect(batch).toBeFocused()
  await page.screenshot({ path: focusShot, animations: 'disabled' })
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(batch).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByTestId('director-capture')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(overlay.getByRole('button', { name: '保存工程与机位' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.getByTestId('archive-export-button').evaluate((el) => el.focus())
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(overlay).toHaveCount(0)
  await expect(trigger).toBeFocused()
}
test('IC-005 导演台隔离背景导出，循环焦点，返回原入口', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('stage')
    await login(page, origin, group.account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    await page.getByRole('button', { name: '新建空白画布' }).click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    const exports: string[] = []
    await page.route('**/archive', async (route) => {
      exports.push(route.request().method())
      await route.abort()
    })
    const trigger = page.getByTestId('canvas-director-new')
    for (const theme of ['light', 'dark']) {
      for (let n = 0; n < 3 && (await page.locator('html').getAttribute('data-theme')) !== theme; n++)
        await page.getByTestId('theme-toggle').first().click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await checkFocus(page, info.outputPath(theme + '-keyboard.png'))
      await trigger.click()
      const overlay = page.getByTestId('director-overlay')
      await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
        await expect.poll(() => overlay.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
        await page.screenshot({ path: info.outputPath(theme + '-' + width + '.png'), animations: 'disabled' })
      }
      await page.getByTestId('archive-export-button').evaluate((el) => el.focus())
      await expect(page.getByTestId('director-close')).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(trigger).toBeFocused()
    }
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    await trigger.press('Enter')
    await page.getByRole('button', { name: '保存工程与机位' }).click()
    await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('canvas-version')).toHaveText('v2')
    await expect(page.getByTestId('canvas-director-director-1')).toBeFocused()
    expect(exports).toEqual([])
  })
})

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
    (url) => url.pathname === '/api/ic/director/actor',
    async (route) => {
      expect(route.request().method()).toBe('POST')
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

async function openObjects(page: Page, run: () => Promise<void>) {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('objects')
    await login(page, origin, group.account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    await page.getByRole('button', { name: '新建空白画布' }).click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    await page.getByTestId('canvas-director-new').click()
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
    await run()
  })
}

async function reopenObjects(page: Page) {
  await page.getByRole('button', { name: '保存工程与机位' }).click()
  await expect(page.getByTestId('director-capture-status')).toContainText('已保存')
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await page.reload()
  await page.getByTestId('canvas-director-director-1').click()
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
}

test('IC-DIR/06 六种几何体可独立变换、着色、复制并随画布重开', async ({ page }, info) => {
  await openObjects(page, async () => {
    const editor = page.getByTestId('director-edit-object')
    const stage = page.getByTestId('director-stage-canvas')
    const image = () => stage.evaluate((el: HTMLCanvasElement) => el.toDataURL())
    for (const shape of ['立方体', '球体', '圆柱体', '环状体', '圆锥', '棱锥']) {
      const before = await image()
      await page.getByRole('button', { name: '添加' + shape, exact: true }).click({ timeout: 5000 })
      await expect(editor.locator('option:checked')).toHaveText(shape + ' 1')
      await expect.poll(async () => (await image()) !== before).toBe(true)
    }
    await stage.screenshot({ path: info.outputPath('shapes.png') })
    const original = await editor.inputValue()
    await page.getByTestId('director-position-x').fill('1.75')
    await page.getByTestId('director-rotation-y').fill('35')
    await page.getByTestId('director-scale-z').fill('1.2')
    await page.getByTestId('director-object-color').fill('#aabbcc')
    await page.getByRole('button', { name: '复制所选', exact: true }).click()
    const copy = await editor.inputValue()
    expect(copy).not.toBe(original)
    await page.getByTestId('director-object-color').fill('#aa0044')
    await reopenObjects(page)
    await expect(editor.locator('option')).toHaveCount(8)
    await editor.selectOption(original)
    await expect(page.getByTestId('director-position-x')).toHaveValue('1.75')
    await expect(page.getByTestId('director-rotation-y')).toHaveValue('35')
    await expect(page.getByTestId('director-scale-z')).toHaveValue('1.2')
    await expect(page.getByTestId('director-object-color')).toHaveValue('#aabbcc')
    await editor.selectOption(copy)
    await expect(page.getByTestId('director-object-color')).toHaveValue('#aa0044')
    await expect(page.getByTestId('director-capture')).toBeEnabled()
  })
})

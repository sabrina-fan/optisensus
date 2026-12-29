import { expect, test, type Page } from '@playwright/test'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'

async function enter(page: Page, h: Harness, origin: string) {
  const { group, project } = await h.scenario('jm-architecture', 'jm')
  await login(page, origin, group.account.cookie)
  await page.goto(
    origin + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + group.workspaceId,
  )
  await expect(page.getByTestId('narration-task-script')).toBeEditable()
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
}

async function picture(page: Page, name: string) {
  await page.evaluate(async () => {
    window.scrollTo(0, 0)
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await page.screenshot({
    path: test.info().outputPath(name + '.png'),
    animations: 'disabled',
    fullPage: true,
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()?.width)
}

test('JM · 口播不预取带看目录，首次带看后切栏与换宽复用目录', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const reads: string[] = []
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.endsWith('/tour/catalog')) reads.push(r.method())
    })
    await enter(page, h, origin)
    await picture(page, 'empty')
    expect.soft(reads).toEqual([])
    await page.getByRole('button', { name: '新建带看' }).click()
    const tour = page.getByRole('button', { name: '行程安排', exact: true })
    await tour.press('Enter')
    await expect(page.getByTestId('tour-theme').locator('option').nth(1)).toBeAttached()
    await page.keyboard.press('Escape')
    await expect(tour).toBeFocused()
    await page.getByRole('button', { name: '新建口播' }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '新建带看' }).click()
    await tour.press('Enter')
    await expect(page.getByTestId('tour-theme').locator('option').nth(1)).toBeAttached()
    expect(reads).toEqual(['GET'])
    expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
  })
})

test('JM · 语速与模板保留输入和焦点，Tab 双向跳过未展开的工具', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await enter(page, h, origin)
    const script = page.getByTestId('narration-task-script')
    const copy = '海岸晨光。\n' + '沿台阶前往山顶 Seaside 2026。'.repeat(18)
    await script.fill(copy)
    const speed = page.getByRole('button', { name: '语速校准与均衡分段', exact: true })
    await speed.press('Enter')
    const rate = page.getByTestId('narration-task-speed')
    await rate.fill('5')
    await page.keyboard.press('Escape')
    await expect(speed).toBeFocused()
    const template = page.getByRole('button', { name: '使用模板', exact: true })
    await template.press('Enter')
    await expect(
      page.getByRole('dialog', { name: '使用模板' }).getByRole('button', { name: '关闭', exact: true }),
    ).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(template).toBeFocused()
    await expect(template).toBeInViewport()
    await expect(script).toHaveValue(copy)
    await expect(rate).toHaveValue('5')
    const menu = page.getByText('全部制作工具', { exact: true })
    await menu.press('Tab')
    const shelf = page.getByRole('region', { name: '制作工具' })
    expect.soft(await shelf.evaluate((el) => el.contains(document.activeElement))).toBe(false)
    await page.keyboard.press('Shift+Tab')
    await expect(menu).toBeFocused()
    expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
  })
})

test('JM · 编辑区换宽保持单实例、选区和草稿，人物音色按需打开并原位返回', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await enter(page, h, origin)
    const script = page.getByTestId('narration-task-script')
    const copy = '海岸晨光。沿台阶前往山顶，迎接新的一天。'
    await script.fill(copy)
    const toggle = page.getByRole('button', { name: '选择人物与音色', exact: true })
    const library = page.getByTestId('narration-library-select')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(library).toHaveCount(0)
    await toggle.press('Enter')
    await expect(library).toBeVisible()
    await toggle.press('Tab')
    await expect(library).toBeFocused()
    await library.press('Escape')
    await expect(toggle).toBeFocused()
    await expect(library).toBeHidden()
    await expect(page.getByTestId('narration-task-media')).toBeVisible()
    const original = await library.elementHandle()
    const rail = page.getByRole('region', { name: '任务与项目' })
    const newTask = rail.getByTestId('narration-task-new')
    await expect(newTask).toBeVisible()
    const trigger = await newTask.elementHandle()
    await script.focus()
    await script.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 6))
    for (const width of [1440, 1180, 820, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await expect(
        page.getByRole('region', { name: '稿件与分镜' }).getByTestId('narration-task-script'),
      ).toHaveValue(copy)
      await expect(script).toBeFocused()
      expect(
        await script.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]),
      ).toEqual([2, 6])
      await expect(library).toHaveCount(1)
      expect(await original?.evaluate((el) => el.isConnected)).toBe(true)
      await expect(newTask).toBeVisible()
      expect(await trigger?.evaluate((el) => el.isConnected)).toBe(true)
      const bounds = (await newTask.boundingBox())!
      const editor = (await script.boundingBox())!
      if (width > 940) expect(bounds.x + bounds.width).toBeLessThanOrEqual(editor.x)
      else expect(bounds.y + bounds.height).toBeLessThanOrEqual(editor.y)
      if (width > 940) await expect(library).toBeVisible()
      else await expect(library).toBeHidden()
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        await picture(page, 'editor-' + width + '-' + colorScheme)
      }
    }
    expect(h.modelSimulator.requests.filter((r) => r.method === 'POST')).toEqual([])
  })
})

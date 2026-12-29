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

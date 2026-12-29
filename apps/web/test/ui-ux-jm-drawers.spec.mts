import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { createDraft, loginNarration, waitNarrationPage } from './support/jm-001-narration-web-flow.mts'
import { startNarrationWebServices } from './support/jm-001-narration-web-services.mts'

async function checkEntries(page: Page, width: number, theme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
  await page.emulateMedia({
    colorScheme: theme,
    reducedMotion: theme === 'light' ? 'reduce' : 'no-preference',
  })
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  const entries = page.locator('button[aria-controls^=jm-][aria-haspopup=dialog]:visible')
  const inline = page.locator('div[id^=jm-] button[aria-haspopup=dialog]:visible')
  await expect(inline).toHaveCount(12)
  const count = await entries.count()
  expect(count).toBeGreaterThanOrEqual(27)
  const missed: string[] = []
  for (let i = 0; i < count; i++) {
    const entry = entries.nth(i)
    await entry.scrollIntoViewIfNeeded()
    const id = await entry.getAttribute('aria-controls')
    const label = [width, theme, i, id].join('-')
    const embedded = await entry.evaluate((el) => !!el.closest('div[id^=jm-]'))
    await entry.press(theme === 'light' ? 'Space' : 'Enter')
    const drawer = page.locator('#' + id + '[role=dialog]')
    const close = drawer.getByRole('button', { name: '关闭', exact: true })
    await expect(close).toBeFocused()
    if (embedded) {
      await page.screenshot({ path: test.info().outputPath(label + '.png'), animations: 'disabled' })
    }
    expect(await drawer.evaluate((el) => el.scrollWidth - el.clientWidth), label).toBe(0)
    if (theme === 'light') await close.click()
    else await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    if (id === 'jm-settings' && embedded) {
      await page.screenshot({ path: test.info().outputPath(label + '-returned.png'), animations: 'disabled' })
    }
    if (!(await entry.evaluate((el) => document.activeElement === el))) missed.push(label)
  }
  expect.soft(missed).toEqual([])
}

test('JM-001 · 每个展开入口关闭后原位复焦，草稿与费用不变', async ({ page }) => {
  const services = await startNarrationWebServices({ screenshotDir: test.info().outputDir })
  const blocked: string[] = []
  try {
    await blockExternal(page, services.webBase, blocked)
    await loginNarration(page, services)
    await page.goto(
      services.webBase +
        '/workbench/jm/projects/' +
        services.projectId +
        '/narration?workspaceId=' +
        services.workspaceId,
    )
    await waitNarrationPage(page, services, true)
    const task = await createDraft(page)
    const budget = page.getByTestId('narration-budget')
    await expect(page.getByTestId('narration-budget-account')).toHaveCount(2)
    const original = await budget.innerText()
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST') writes.push(new URL(r.url()).pathname)
    })
    await page.setViewportSize({ width: 1440, height: 960 })
    await checkSwitching(page)
    await page.reload()
    await waitNarrationPage(page, services, true)
    await page.locator('[data-testid="narration-task-item"][data-task-id="' + task + '"]').click()
    await expect(page.getByTestId('narration-task-script')).toHaveValue('合成口播文案第一版')
    for (const width of [390, 768, 1440]) {
      await checkEntries(page, width, 'dark')
      await checkEntries(page, width, 'light')
    }
    await expect(page.getByTestId('narration-task-script')).toHaveValue('合成口播文案第一版')
    await expect(page.getByTestId('narration-task-budget')).toHaveValue('320')
    expect(await budget.innerText()).toBe(original)
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function checkSwitching(page: Page) {
  const settings = page.getByRole('button', { name: '作品设置', exact: true })
  const scene = page.getByRole('button', { name: '场景描述', exact: true })
  const open = page.locator('#jm-settings button[aria-haspopup=dialog]')
  const script = page.getByTestId('narration-task-script')
  const dialog = page.getByRole('dialog')
  await expect(open).toHaveAccessibleDescription('作品设置')
  await open.click()
  await expect(dialog).toHaveAccessibleName('作品设置')
  await page.keyboard.press('Tab')
  await expect(dialog.getByTestId('narration-task-credit-budget')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
  await settings.press('Enter')
  await scene.press('Enter')
  await expect(dialog.getByRole('button', { name: '关闭' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(scene).toBeFocused()
  await settings.press('Enter')
  await page.getByRole('button', { name: '使用模板', exact: true }).press('Enter')
  await expect(dialog).toHaveAccessibleName('使用模板')
  await script.click({ position: { x: 12, y: 12 } })
  await expect(dialog).toHaveCount(0)
  await expect(script).toBeFocused()
  await open.press('Enter')
  const next = page.getByTestId('narration-task-new')
  await next.press('Enter')
  await expect(script).toHaveValue('')
  await expect(dialog).toHaveCount(0)
  await expect(open).not.toBeFocused()
  await page.getByRole('radio', { name: '场景带看' }).check()
  const tour = page.locator('#jm-tour button[aria-haspopup=dialog]')
  await tour.press('Enter')
  await expect(dialog).toHaveAccessibleName('行程安排')
  await page.keyboard.press('Escape')
  await expect(tour).toBeFocused()
}

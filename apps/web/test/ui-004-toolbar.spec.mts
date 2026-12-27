import { expect, test, type Page } from '@playwright/test'
import { login, withAssistant } from './support/qa-ica-browser.mts'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function menus(page: Page) {
  const add = button(page, '新建节点')
  await add.press('Enter')
  await expect(button(page, '添加文本')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(add).toBeFocused()
  await add.click()
  await button(page, '取消').click()
  await expect(add).toBeFocused()
  const tools = button(page, '创作工具')
  await tools.press('Enter')
  await expect(page.locator('a:focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(tools).toBeFocused()
  await tools.click()
  await button(page, '地图').click()
  await expect(tools).toHaveAttribute('aria-expanded', 'false')
  const map = button(page, '小地图定位')
  await expect(map).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(map).toHaveCount(0)
  await expect(button(page, '地图')).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(map).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(map).toHaveCount(0)
  await expect(button(page, '地图')).toBeFocused()
  await expect(page.getByTestId('board-node')).toHaveCount(0)
}

async function jump(page: Page, name: string, id: string) {
  const trigger = button(page, name)
  await trigger.press('Enter')
  await expect(page.locator(id)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(trigger).toBeFocused()
  await expect(trigger).toBeInViewport()
}

test('UI-004 窄屏工具可操作，折叠菜单与跳转返回原入口', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('toolbar')
    await login(page, origin, group.account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    await button(page, '新建空白画布').click()
    await menus(page)
    await jump(page, '画布库', '#canvas-library')
    await jump(page, '节点工具', '#canvas-project-tools')
    await button(page, '地图').press('Enter')
    for (const [width, height] of [
      [390, 844],
      [768, 900],
      [1440, 900],
      [720, 450],
      [384, 450],
      [195, 422],
    ] as const) {
      await checkDocks(page, width, height)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await button(page, '添加文本').click()
    await expect(page.getByTestId('board-node')).toBeFocused()
    await button(page, '新建节点').press('Enter')
    await page.keyboard.press('Delete')
    await expect(page.getByTestId('board-node')).toHaveCount(1)
    await expect(button(page, '添加文本')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button(page, '新建节点')).toBeFocused()
  })
})

async function checkDocks(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => window.scrollTo(0, 0))
  const surface = page.getByTestId('board')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  await expect
    .poll(() =>
      surface.evaluate((el) => {
        const controls = el.parentElement!.querySelectorAll('button,select')
        return Array.from(controls)
          .filter((item) => {
            if (!item.getClientRects().length || item.closest('article')) return false
            const r = item.getBoundingClientRect()
            return !item.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
          })
          .map((item) => item.ariaLabel || item.textContent)
      }),
    )
    .toEqual([])
  const before = await surface.getAttribute('data-view')
  await button(page, '小地图定位').click({ position: { x: 12, y: 15 } })
  await expect(surface).not.toHaveAttribute('data-view', before!)
  await button(page, '放大画布').press('Enter')
  await expect(button(page, '125%')).toBeVisible()
  await button(page, '缩小画布').click()
  await expect(button(page, '100%')).toBeVisible()
  await button(page, '适应画布').click()
  await expect(surface).toHaveAttribute('data-view', before!)
}

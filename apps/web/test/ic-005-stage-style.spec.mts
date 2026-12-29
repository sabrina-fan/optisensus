import { expect, test, type Locator } from '@playwright/test'
import { login, withAssistant } from './support/qa-ica-browser.mts'

async function scrollRegion(item: Locator) {
  return item.evaluateHandle((el) => {
    let parent = el.parentElement
    while (parent && getComputedStyle(parent).overflowY !== 'auto') parent = parent.parentElement
    return parent
  })
}

test('IC-005 窄屏工具共用滚动区，导入标签可见回焦且跟随减少动效', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('stage-controls')
    await login(page, origin, group.account.cookie)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    await page.getByRole('button', { name: '新建空白画布' }).click()
    const launch = page.getByTestId('canvas-director-new')
    await launch.click()
    const stage = page.getByTestId('director-stage')
    await expect(stage).toHaveAttribute('data-ready', 'true')
    const tools = stage.getByRole('navigation', { name: '导演台工具' })
    const library = stage.getByRole('complementary', { name: '场景与素材' })
    const inspector = stage.getByRole('complementary', { name: '导演台检查器' })
    const timeline = stage.getByRole('slider', { name: '分镜播放头' })
    const region = await scrollRegion(library.getByRole('heading', { name: '场景对象' }))
    for (const item of [inspector, timeline]) {
      expect(await item.evaluate((el, panel) => panel?.contains(el), region)).toBe(true)
    }
    await tools.getByRole('button', { name: '轨道' }).press('Enter')
    await expect(timeline).toBeInViewport()
    await tools.getByRole('button', { name: '添加' }).press('Enter')
    const input = page.getByTestId('director-local-file')
    const label = library.locator('label').filter({ has: input })
    await input.focus()
    await expect(label).toBeInViewport()
    await expect(label).toHaveCSS('outline-style', 'solid')
    expect(await label.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s')
    await page.keyboard.press('Escape')
    await expect(launch).toBeFocused()
  })
})

import { expect, test } from '@playwright/test'
import { login, withAssistant } from './support/qa-ica-browser.mts'

test('IC-005 调整属性、切换工具和尺寸时，仍能看到取景、返回和截图，未改写工程', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('stage-layout')
    await login(page, origin, group.account.cookie)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    await page.getByRole('button', { name: '新建空白画布' }).click()
    const by = (name: string) => page.getByTestId('director-' + name)
    const writes: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'PUT' && request.url().endsWith('/document')) writes.push(request.url())
    })
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    await page.getByTestId('canvas-director-new').click({ timeout: 8000 })
    await expect(by('stage')).toHaveAttribute('data-ready', 'true')
    const canvas = by('stage-canvas')
    const initial = await canvas.elementHandle()
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
        const tools = page.getByRole('navigation', { name: '导演台工具' })
        await tools.getByRole('button', { name: '对象' }).click()
        await page.screenshot({ path: info.outputPath(width + '-' + colorScheme + '.png') })
        await expect(by('capture')).toBeInViewport({ ratio: 1 })
        await tools.getByRole('button', { name: '属性' }).click()
        await page.keyboard.press('Tab')
        await expect(by('edit-object')).toBeFocused()
        await by('position-x').click()
        await page.screenshot({ path: info.outputPath('properties-' + width + '-' + colorScheme + '.png') })
        expect(await by('stage').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
        await expect(canvas).toBeInViewport({ ratio: 0.99 })
        await expect(by('close')).toBeInViewport({ ratio: 1 })
        await expect(by('capture')).toBeInViewport({ ratio: 1 })
        expect(await canvas.evaluate((el, first) => el === first, initial)).toBe(true)
      }
    }
    await page.getByRole('navigation', { name: '导演台工具' }).getByRole('button', { name: '机位' }).click()
    await expect(by('add-camera')).toBeInViewport()
    await by('close').click()
    await expect(page.getByTestId('canvas-director-new')).toBeFocused()
    expect(writes).toEqual([])
  })
})

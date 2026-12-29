import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { directorServices, owner, create } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function compareTray(page: Page, info: TestInfo) {
  const tray = page.getByRole('region', { name: '截图暂存' })
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 950 })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await tray.evaluate((e) => e.scrollIntoView({ block: 'center' }))
      await page.screenshot({ path: info.outputPath(theme + width + '.png') })
      expect.soft(await tray.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
    }
  }
}
async function inspectZoom(page: Page, info: TestInfo) {
  const trigger = button(page, '放大 90°')
  const close = button(page, '收起大图')
  await trigger.focus()
  await trigger.press('Enter')
  await expect(close).toBeFocused()
  await page.keyboard.press('Tab')
  await page.screenshot({ path: info.outputPath('zoom-tab.png') })
  const trapped = await close.evaluate((e) => document.activeElement === e)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pending-preview')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('returned.png') })
  expect.soft(trapped).toBeTruthy()
  await expect.soft(trigger).toBeFocused({ timeout: 1000 })
  await page.keyboard.press('Tab')
  await expect
    .soft(page.getByTestId('pending-shot').nth(1).getByRole('checkbox'))
    .toBeFocused({ timeout: 1000 })
}

async function controls(page: Page) {
  const library = page.getByTestId('director-open-library')
  await library.click()
  await expect(page.getByTestId('director-library-status')).toContainText('已刷新')
  await expect.soft(library).toBeFocused({ timeout: 1000 })
  const crowd = button(page, '添加群众阵列')
  await crowd.click()
  await button(page, '取消阵列').click()
  await expect.soft(crowd).toBeFocused({ timeout: 1000 })
}

test('IC-005 暂存放大键盘回焦，删除、清空撤销与写回隔离', async ({ page }, info) => {
  const services = await directorServices()
  try {
    const { webBase, apiBase, blocked } = services
    await blockExternal(page, webBase, blocked)
    const user = await owner(apiBase, 'trayfocus')
    const canvas = await create(user, '镜头焦点', true)
    const cookie = user.headers.Cookie
    const pos = cookie.indexOf('=')
    await page
      .context()
      .addCookies([{ name: cookie.slice(0, pos), value: cookie.slice(pos + 1), url: webBase }])
    page.setDefaultTimeout(8000)
    await page.setViewportSize({ width: 1440, height: 980 })
    await page.goto(webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + canvas.id)
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvas.id)
    await page.getByTestId('canvas-director-left').click()
    await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
    await page.setViewportSize({ width: 390, height: 844 })
    await controls(page)
    await exerciseTray(page, info)
    const res = await fetch(user.base + '/' + canvas.id, { headers: user.headers })
    const saved = parseCanvas(asRecord(await res.json())?.canvas)
    expect(saved?.version).toBe(canvas.version + 1)
    expect(saved?.document.edges).toHaveLength(1)
    await verifyExit(page)
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function verifyExit(page: Page) {
  const shots = page.getByTestId('pending-shot')
  const messages: string[] = []
  page.on('dialog', async (d) => {
    messages.push(d.message())
    if (messages.length === 1) await d.dismiss()
    else await d.accept()
  })
  await page.keyboard.press('Escape')
  await expect(shots).toHaveCount(2)
  expect(messages[0]).toContain('2 张截图未写回')
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('director-overlay')).toHaveCount(0)
  expect(messages).toEqual([messages[0], messages[0]])
  await page.setViewportSize({ width: 1440, height: 980 })
  await page.reload()
  await page.getByTestId('canvas-director-left').click()
  await expect(page.getByTestId('director-stage')).toHaveAttribute('data-ready', 'true')
  await expect(shots).toHaveCount(0)
  await expect(button(page, '撤销清空')).toHaveCount(0)
  await expect(page.getByTestId('director-last-capture')).toBeVisible()
  await page.getByTestId('director-close').click()
  await expect(page.getByTestId('director-overlay')).toHaveCount(0)
  expect(messages).toHaveLength(2)
}

async function exerciseTray(page: Page, info: TestInfo) {
  await button(page, '暂存当前机位').click()
  const single = page.getByTestId('pending-shot').getByRole('checkbox')
  await expect(single).toBeVisible({ timeout: 20000 })
  await single.scrollIntoViewIfNeeded()
  await expect(single).toBeInViewport()
  await single.press('Space')
  await expect(single).toBeChecked()
  await page.screenshot({ path: info.outputPath('single.png') })
  await single.uncheck()
  await button(page, '清空暂存').click()
  await button(page, '环绕四方位').click()
  await expect(button(page, '撤销清空')).toHaveCount(0, { timeout: 30000 })
  const shots = page.getByTestId('pending-shot')
  await expect(shots).toHaveCount(4, { timeout: 30000 })
  await inspectZoom(page, info)
  await shots.nth(1).getByRole('checkbox').check()
  await compareTray(page, info)
  await button(page, '删除 180°').click()
  await expect.soft(button(page, '放大 270°')).toBeFocused({ timeout: 1000 })
  await button(page, '清空暂存').click()
  await expect(shots).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('cleared.png') })
  const undo = button(page, '撤销清空')
  await expect(undo).toBeFocused()
  await undo.press('Enter')
  await expect(shots).toHaveCount(3)
  await expect(shots.nth(1).getByRole('checkbox')).toBeChecked()
  await button(page, '写回所选（1）').click()
  await expect(shots).toHaveCount(2)
}

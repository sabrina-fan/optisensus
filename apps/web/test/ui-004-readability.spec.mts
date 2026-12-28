import { expect, test, type Page } from '@playwright/test'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { chatControls, login, withAssistant } from './support/qa-ica-browser.mts'
import { readable } from './support/qa-business-visual.mts'

async function openCanvas(page: Page, origin: string, workspaceId: string, cookie: string) {
  await login(page, origin, cookie)
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + workspaceId)
  await page.getByRole('button', { name: '新建空白画布' }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
}

async function theme(page: Page, value: string) {
  const html = page.locator('html')
  for (let n = 0; n < 3 && (await html.getAttribute('data-theme')) !== value; n++)
    await page.getByTestId('theme-toggle').first().click()
  await expect(html).toHaveAttribute('data-theme', value)
}

test('UI-004 正式画布中两轮对话的历史、当前回复及用量清晰可读', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('history')
    seedLProfile(h.modelSimulator, group.namespace, {
      profileKey: 'canvas-chat',
      modelId: 'vendor-l-canvas-chat-v1',
    })
    await openCanvas(page, origin, group.workspaceId, group.account.cookie)
    const trigger = page.getByRole('button', { name: '画布助手', exact: true })
    await trigger.press('Enter')
    const { field, panel, requests, send } = chatControls(page)
    await field('model-profile-select').selectOption('canvas-chat')
    await send('海边镜头如何构图')
    await send('沿用上一轮的构图')
    await expect(panel).toContainText('第 2 轮')
    await expect(field('run-reply')).not.toBeEmpty()
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      for (const mode of ['dark', 'light']) {
        await theme(page, mode)
        await readable(panel.getByText(/第 1 轮/))
        await readable(panel.locator('p').first())
        for (const id of ['run-reply', 'run-invocation', 'tool-results-empty', 'run-no-change'])
          await readable(field(id))
      }
    }
    await field('assistant-message').press('Escape')
    await expect(trigger).toBeFocused()
    await page.reload()
    await trigger.click()
    await expect(panel).toContainText('第 2 轮')
    expect(requests).toHaveLength(2)
  })
})

async function checkGuide(page: Page) {
  const map = page.getByRole('button', { name: '小地图定位' })
  await expect(map).toBeVisible()
  const box = await map.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect()
    return { left, right, top, bottom }
  })
  for (const text of ['从一个节点开始', '从上方添加节点，或拖入图片、音频和视频']) {
    const guide = page.getByText(text, { exact: true })
    await expect(guide).toBeInViewport({ ratio: 1 })
    const overlap = await guide.evaluate((node, rect) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return Array.from(range.getClientRects()).some(
        (line) =>
          line.left < rect.right &&
          line.right > rect.left &&
          line.top < rect.bottom &&
          line.bottom > rect.top,
      )
    }, box)
    expect.soft(overlap, text + ' 被地图挡住').toBe(false)
  }
}

test('UI-004 空画布打开小地图后仍能读到引导并用键盘返回创建节点', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('toolbar')
    await openCanvas(page, origin, group.workspaceId, group.account.cookie)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('地图').press('Enter')
    for (const [width, height] of [
      [720, 450],
      [384, 450],
      [195, 422],
    ] as const) {
      await page.setViewportSize({ width, height })
      for (const mode of ['light', 'dark']) {
        await theme(page, mode)
        await checkGuide(page)
      }
    }
    await button('小地图定位').press('Escape')
    await expect(button('地图')).toBeFocused()
    await button('添加文本').press('Enter')
    await expect(page.getByTestId('board-node')).toBeFocused()
    await expect(page.getByText('从一个节点开始')).toHaveCount(0)
  })
})

test('UI-004 明亮画布节点类型清晰可读，归档选择器可按名称识别', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('toolbar')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await openCanvas(page, origin, group.workspaceId, group.account.cookie)
    await theme(page, 'light')
    await page.getByRole('button', { name: '添加文本', exact: true }).press('Enter')
    await readable(page.getByTestId('board-node').locator('header small'), 'light')
    await expect(page.getByTestId('archive-file-input')).toHaveAccessibleName('选择画布归档文件（ZIP）')
  })
})

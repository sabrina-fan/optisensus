import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
} from '../../api/test/support/permissions-http-flow.mts'
import { login, withAssistant, type Harness } from './support/qa-ica-browser.mts'
import {
  button,
  center,
  checkDoubleClick,
  checkTouchDrag,
  checkReadOnlyDrag,
} from './support/ui-004-node-gestures.mts'

const evidence = fileURLToPath(new URL('../../../.cache/ui-004-close/', import.meta.url))

test.beforeAll(async () => {
  await mkdir(evidence, { recursive: true })
})

async function openBlank(page: Page, h: Harness, origin: string, tag: string) {
  const { group } = await h.scenario(tag)
  await login(page, origin, group.account.cookie)
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
  await button(page, '新建空白画布').click()
  await expect(page.getByTestId('board')).toBeVisible()
  return group
}

async function twoNodes(page: Page) {
  await button(page, '添加文本').click()
  await button(page, '添加图片').click()
  const nodes = page.getByTestId('board-node')
  await expect(nodes).toHaveCount(2)
  await button(page, '适应').click()
  return nodes
}

async function dragOutToInput(page: Page, nodes: Locator) {
  const from = await center(nodes.first().getByLabel('输出端口'))
  const to = await center(nodes.last().getByLabel('输入端口'))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await expect(page.getByTestId('link-preview')).toBeVisible()
  await page.mouse.up()
}

test.use({ viewport: { width: 1440, height: 900 } })

test('UI-004 输出端口拖出后原路松手取消预览，单击仍可继续连线', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await openBlank(page, h, origin, 'close-port-cancel')
    const nodes = await twoNodes(page)
    const source = await center(nodes.first().getByLabel('输出端口'))
    await page.mouse.move(source.x, source.y)
    await page.mouse.down()
    await page.mouse.move(source.x + 70, source.y - 36, { steps: 8 })
    await expect(page.getByTestId('link-preview')).toBeVisible()
    await page.mouse.move(source.x, source.y, { steps: 8 })
    await page.mouse.up()
    await expect(page.getByTestId('link-preview')).toHaveCount(0)
    await expect(page.getByTestId('board-edge')).toHaveCount(0)

    await page.mouse.click(source.x, source.y)
    await expect(page.getByTestId('link-preview')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('link-preview')).toHaveCount(0)
  })
})

test('UI-004 连线工具经端口连接成功后退出连线模式', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await openBlank(page, h, origin, 'close-wiring-mode')
    const nodes = await twoNodes(page)
    const wire = button(page, '连线')
    await wire.click()
    await expect(page.getByTestId('board')).toHaveAttribute('data-wiring', 'true')
    await dragOutToInput(page, nodes)
    await expect(page.getByTestId('board-edge')).toHaveCount(1)
    await expect(page.getByTestId('board')).toHaveAttribute('data-wiring', 'false')
    await expect(wire).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('link-preview')).toHaveCount(0)
  })
})

test('UI-004 拖动、框选和平移中断后不提交残留状态', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await openBlank(page, h, origin, 'close-interrupt')
    const nodes = await twoNodes(page)
    const surface = page.getByTestId('board')
    await nodes.first().focus()
    await expect(nodes.first()).toHaveAttribute('data-selected', 'true')

    const before = await nodes.last().boundingBox()
    expect(before).not.toBeNull()
    const grab = { x: before!.x + before!.width * 0.5, y: before!.y + before!.height * 0.55 }
    await page.mouse.move(grab.x, grab.y)
    await page.mouse.down()
    await page.mouse.move(grab.x + 60, grab.y + 32, { steps: 10 })
    await page.keyboard.press('Escape')
    await page.mouse.move(grab.x + 80, grab.y + 48, { steps: 4 })
    await page.mouse.up()
    await expect(nodes).toHaveCount(2)
    await expect(nodes.first()).toHaveAttribute('data-selected', 'true')
    const restored = await nodes.last().boundingBox()
    expect(Math.abs(restored!.x - before!.x)).toBeLessThan(1)
    expect(Math.abs(restored!.y - before!.y)).toBeLessThan(1)

    const area = await surface.boundingBox()
    expect(area).not.toBeNull()
    await page.mouse.move(area!.x + area!.width - 90, area!.y + area!.height - 100)
    await page.mouse.down()
    await page.mouse.move(area!.x + 40, area!.y + 40, { steps: 10 })
    await expect(surface.locator('[class*="box"]')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(surface.locator('[class*="box"]')).toHaveCount(0)
    await page.mouse.up()
    await expect(nodes.first()).toHaveAttribute('data-selected', 'true')

    const pan = button(page, '平移')
    await pan.click()
    const view = await surface.getAttribute('data-view')
    await page.mouse.move(area!.x + area!.width - 160, area!.y + area!.height - 140)
    await page.mouse.down()
    await page.mouse.move(area!.x + area!.width - 80, area!.y + area!.height - 90, { steps: 8 })
    await expect(surface).not.toHaveAttribute('data-view', view!)
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(surface).toHaveAttribute('data-view', view!)
    await pan.click()
  })
})

test('UI-004 拖动提交后的撤销重做恢复位置并保持受动节点焦点', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await openBlank(page, h, origin, 'close-drag-history')
    const nodes = await twoNodes(page)
    await nodes.first().focus()
    await expect(nodes.first()).toHaveAttribute('data-selected', 'true')
    const before = await nodes.last().boundingBox()
    expect(before).not.toBeNull()
    const grab = { x: before!.x + before!.width * 0.5, y: before!.y + before!.height * 0.55 }
    await page.mouse.move(grab.x, grab.y)
    await page.mouse.down()
    await page.mouse.move(grab.x + 48, grab.y + 26, { steps: 10 })
    await page.mouse.up()
    const moved = await nodes.last().boundingBox()
    expect(Math.abs(moved!.x - before!.x)).toBeGreaterThan(5)
    await expect(nodes.last()).toBeFocused()
    await expect(nodes).toHaveCount(2)

    await page.keyboard.press('Control+z')
    await expect(nodes.last()).toBeFocused()
    const undone = await nodes.last().boundingBox()
    expect(Math.abs(undone!.x - before!.x)).toBeLessThan(1)
    expect(Math.abs(undone!.y - before!.y)).toBeLessThan(1)
    await page.keyboard.press('Control+Shift+z')
    await expect(nodes.last()).toBeFocused()
    const redone = await nodes.last().boundingBox()
    expect(Math.abs(redone!.x - moved!.x)).toBeLessThan(1)
    expect(Math.abs(redone!.y - moved!.y)).toBeLessThan(1)
  })
})

type BoardParts = { nodes: Locator; surface: Locator; edges: Locator }

async function openTwoNodeBoard(page: Page, h: Harness, origin: string, tag: string): Promise<BoardParts> {
  await openBlank(page, h, origin, tag)
  const nodes = await twoNodes(page)
  return { nodes, surface: page.getByTestId('board'), edges: page.getByTestId('board-edge') }
}

async function verifyPorts(page: Page, nodes: Locator, width: number) {
  for (const port of [nodes.first().getByLabel('输出端口'), nodes.last().getByLabel('输入端口')]) {
    const point = await center(port)
    expect(point.x).toBeGreaterThanOrEqual(0)
    expect(point.x).toBeLessThanOrEqual(width)
    const hit = await port.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })
    expect(hit).toBe(true)
  }
}

async function checkResponsiveConnections(page: Page, { nodes, surface, edges }: BoardParts) {
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      while ((await page.locator('html').getAttribute('data-theme')) !== theme)
        await page.getByTestId('theme-toggle').first().click()
      await button(page, '适应').click()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await verifyPorts(page, nodes, width)
      await dragOutToInput(page, nodes)
      await expect(edges).toHaveCount(1)
      expect((await edges.getAttribute('d'))?.length).toBeGreaterThan(20)
      await nodes.last().getByLabel('输入端口').click()
      await expect(edges).toHaveCount(0)
      const status = page.getByTestId('board-status')
      await expect(status).toContainText('已断开输入连线')
      await page.keyboard.press('Control+z')
      await expect(edges).toHaveCount(1)
      await expect(status).toContainText('已撤销 · 当前 1 条连线')
      await page.keyboard.press('Control+Shift+z')
      await expect(edges).toHaveCount(0)
      await expect(status).toContainText('已重做 · 当前 0 条连线')
      await page.keyboard.press('Control+z')
      await expect(edges).toHaveCount(1)
      await expect(status).toContainText('已撤销 · 当前 1 条连线')
      await page.screenshot({
        path: evidence + 'close-' + theme + '-' + width + '.png',
        animations: 'disabled',
      })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await button(page, '适应').click()
  await expect(surface).toHaveAttribute('data-view', /"k":1\.5/)
}

async function checkNavigation(page: Page, { nodes, surface }: BoardParts) {
  await button(page, '保存画布').click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  const newMenu = button(page, '新建节点')
  await newMenu.press('Enter')
  await expect(button(page, '添加文本')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(newMenu).toBeFocused()

  await button(page, '画布库').press('Enter')
  await expect(page.locator('#canvas-library')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(button(page, '画布库')).toBeFocused()
  await button(page, '节点工具').press('Enter')
  await expect(page.locator('#canvas-project-tools')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(button(page, '节点工具')).toBeFocused()

  await button(page, '地图').click()
  const map = button(page, '小地图定位')
  const beforeMap = await surface.getAttribute('data-view')
  await map.click({ position: { x: 12, y: 14 } })
  await expect(surface).not.toHaveAttribute('data-view', beforeMap!)
  await page.keyboard.press('Escape')
  await expect(map).toHaveCount(0)
  await expect(button(page, '地图')).toBeFocused()
  await button(page, '适应').click()

  await nodes.first().click({ button: 'right', position: { x: 120, y: 90 } })
  const nodeMenu = page.getByRole('group', { name: '节点操作' })
  await expect(nodeMenu).toBeVisible()
  await expect(nodeMenu.getByRole('button').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(nodeMenu).toHaveCount(0)
  await expect(surface).toBeFocused()
}

async function checkNodeTools(page: Page, { nodes }: BoardParts) {
  await nodes.first().focus()
  await expect(button(page, '属性')).toBeVisible()
  await button(page, '属性').click()
  const dialog = page.getByRole('dialog', { name: '节点属性' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await nodes.first().focus()
  await button(page, '复制').click()
  await expect(nodes).toHaveCount(3)
  await page.keyboard.press('Control+z')
  await expect(nodes).toHaveCount(2)

  await button(page, '画布助手').click()
  await expect(page.getByTestId('assistant-run-panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('assistant-run-panel')).toHaveCount(0)
  await expect(button(page, '画布助手')).toBeFocused()

  await button(page, '添加文本').click()
  await expect(button(page, '画布库')).toBeDisabled()
  await expect(page.locator('#canvas-library')).toHaveAttribute('inert', '')
  await page.keyboard.press('Control+z')
  await expect(nodes).toHaveCount(2)
  await button(page, '适应').click()
  await expect(page.getByTestId('board-status')).toContainText('已保存')
  await expect(button(page, '画布库')).toBeEnabled()
}

test('UI-004 三宽双主题可连线，画布入口、地图、右键、节点工具与助手可达', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const board = await openTwoNodeBoard(page, h, origin, 'close-entries')
    await checkResponsiveConnections(page, board)
    await checkNavigation(page, board)
    await checkNodeTools(page, board)
  })
})

type Box = { x: number; y: number; width: number; height: number }
async function dropSyntheticImage(page: Page, surface: Locator, nodes: Locator, area: Box) {
  const data = await page.evaluateHandle(async () => {
    const tile = document.createElement('canvas')
    tile.width = 320
    tile.height = 160
    const context = tile.getContext('2d')!
    context.fillStyle = '#da8150'
    context.fillRect(0, 0, 320, 160)
    context.fillStyle = '#fff4ce'
    context.beginPath()
    context.arc(220, 68, 16, 0, Math.PI * 2)
    context.fill()
    const blob = await new Promise<Blob>((resolve) => tile.toBlob((value) => resolve(value!), 'image/png'))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], '合成海岸.png', { type: 'image/png' }))
    return transfer
  })
  await surface.dispatchEvent('drop', {
    clientX: area.x + area.width - 260,
    clientY: area.y + 130,
    dataTransfer: data,
  })
  await expect(nodes).toHaveCount(3)
  await expect(nodes.last().getByRole('img')).toBeVisible()
}

async function checkSnap(page: Page, nodes: Locator, surface: Locator) {
  const first = await nodes.first().boundingBox()
  const second = await nodes.nth(1).boundingBox()
  expect(first && second).not.toBeNull()
  const grab = { x: second!.x + second!.width * 0.5, y: second!.y + second!.height * 0.55 }
  await page.mouse.move(grab.x, grab.y)
  await page.mouse.down()
  await page.mouse.move(grab.x, first!.y + 5 + second!.height * 0.55, { steps: 10 })
  await page.mouse.up()
  const snapped = await nodes.nth(1).boundingBox()
  expect(Math.abs(snapped!.y - first!.y)).toBeLessThan(1)
  await expect(nodes).toHaveCount(3)
  await expect(surface.locator('[data-selected=true]')).toHaveCount(1)
}

async function viewOf(surface: Locator) {
  return JSON.parse((await surface.getAttribute('data-view'))!) as { x: number; y: number; k: number }
}

async function checkZoomPan(page: Page, surface: Locator, nodes: Locator, area: Box) {
  const anchor = { x: area.x + 620, y: area.y + 320 }
  const initial = await viewOf(surface)
  const world = {
    x: (anchor.x - area.x - initial.x) / initial.k,
    y: (anchor.y - area.y - initial.y) / initial.k,
  }
  await page.mouse.move(anchor.x, anchor.y)
  for (const delta of [-120, -120, 120, 120]) {
    const prior = await viewOf(surface)
    await page.mouse.wheel(0, delta)
    await expect.poll(async () => (await viewOf(surface)).k).not.toBe(prior.k)
    const next = await viewOf(surface)
    expect(Math.abs((anchor.x - area.x - next.x) / next.k - world.x)).toBeLessThan(0.15)
    expect(Math.abs((anchor.y - area.y - next.y) / next.k - world.y)).toBeLessThan(0.15)
  }
  const pan = button(page, '平移')
  await pan.click()
  const beforePan = await viewOf(surface)
  await page.mouse.move(area.x + area.width - 160, area.y + area.height - 140)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width - 100, area.y + area.height - 100, { steps: 8 })
  await page.mouse.up()
  const afterPan = await viewOf(surface)
  expect(Math.abs(afterPan.x - beforePan.x - 60)).toBeLessThan(1)
  expect(Math.abs(afterPan.y - beforePan.y - 40)).toBeLessThan(1)
  await pan.click()
  await expect(nodes).toHaveCount(3)
}

test('UI-004 素材拖入、吸附、框选、连续缩放平移不误建节点', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    await openBlank(page, h, origin, 'close-media-gestures')
    const nodes = page.getByTestId('board-node')
    const surface = page.getByTestId('board')
    await button(page, '添加文本').click()
    await button(page, '添加文本').click()
    await button(page, '适应').click()
    await expect(nodes).toHaveCount(2)
    const area = await surface.boundingBox()
    expect(area).not.toBeNull()
    await dropSyntheticImage(page, surface, nodes, area!)
    await checkSnap(page, nodes, surface)
    await checkZoomPan(page, surface, nodes, area!)
  })
})

test('UI-004 文本正文与标题双击编辑，单击只选中，键盘可再次打开', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { nodes } = await openTwoNodeBoard(page, h, origin, 'close-double')
    await checkDoubleClick(page, nodes, info.outputPath('double-click.png'))
  })
})

test.describe('UI-004 触屏节点', () => {
  test.use({ hasTouch: true })

  test('触摸移动预览可取消，重新拖动只在松手后提交', async ({ page }) => {
    await withAssistant(page, async (h, origin) => {
      const { nodes } = await openTwoNodeBoard(page, h, origin, 'close-touch')
      await checkTouchDrag(page, nodes)
    })
  })
})

test('UI-004 只读用户双击仅查看，拖动无法更改位置', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const group = await openBlank(page, h, origin, 'close-read')
    await button(page, '添加文本').click()
    await button(page, '保存画布').click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v2')
    const ctx = h.context()
    const reader = await createActiveAccount(ctx, 'viewer@example.test', '画布查看者')
    const invite = await inviteMember(ctx, group.account.cookie, group.workspaceId, reader.email, 'viewer')
    await acceptInvitation(ctx, reader.cookie, invite)
    await login(page, origin, reader.cookie)
    await page.reload()
    await expect(page.getByTestId('board-status')).toContainText('只读')
    await checkReadOnlyDrag(page)
  })
})

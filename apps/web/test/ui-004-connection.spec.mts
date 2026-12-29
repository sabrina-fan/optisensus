import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
} from '../../api/test/support/permissions-http-flow.mts'
import { login, withAssistant } from './support/qa-ica-browser.mts'

test.use({ viewport: { width: 1440, height: 900 } })
async function link(page: Page, source: Locator, target: Locator | { x: number; y: number }) {
  const port = source.getByLabel('输出端口')
  await port.hover()
  await page.mouse.down()
  if ('hover' in target) await target.hover({ force: true })
  else await page.mouse.move(target.x, target.y, { steps: 10 })
  await expect(page.getByTestId('link-preview')).toBeVisible()
  await page.mouse.up()
}
async function checkBodies(page: Page) {
  const nodes = page.getByTestId('board-node'),
    edges = page.getByTestId('board-edge')
  await link(page, nodes.first(), nodes.last())
  await expect(edges).toHaveCount(1)
  await link(page, nodes.first(), nodes.last().getByLabel('输入端口'))
  await expect(page.getByTestId('board-status')).toContainText('节点已连接')
  await link(page, nodes.last(), nodes.first())
  await expect(page.getByTestId('board-status')).toContainText('不能连接自身或产生循环')
  await expect(edges).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(edges).toHaveCount(0)
  await link(page, nodes.first(), nodes.last().getByLabel('输出端口'))
  await expect(edges).toHaveCount(0)
  await expect(page.getByTestId('link-preview')).toHaveCount(0)
}
test('IC-003 本体与端口校验一致，空白选定后才一次创建节点和连线', async ({ page }, info) => {
  await withAssistant(page, async (h, origin) => {
    const { group } = await h.scenario('wire')
    await login(page, origin, group.account.cookie)
    await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('新建空白画布').click()
    await button('添加文本').click()
    await button('添加图片').click()
    await checkBodies(page)
    const nodes = page.getByTestId('board-node'),
      edges = page.getByTestId('board-edge')
    const point = { x: 970, y: 540 }
    await page.mouse.move(point.x, point.y)
    await page.mouse.wheel(0, 120)
    await expect(page.getByTestId('board')).not.toHaveAttribute('data-view', /"k":1}/)
    const menu = page.getByRole('dialog', { name: '引用该节点生成' })
    await link(page, nodes.first(), point)
    await expect(menu).toBeVisible()
    await expect(menu.locator('[data-kind]')).toHaveCount(7)
    await page.screenshot({ path: info.outputPath('menu.png') })
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(nodes).toHaveCount(2)
    await expect(edges).toHaveCount(0)
    await link(page, nodes.first(), point)
    await menu.getByRole('button', { name: '添加音频' }).press('Enter')
    await expect(nodes).toHaveCount(3)
    await expect(edges).toHaveCount(1)
    const rect = await nodes.last().boundingBox()
    expect(Math.abs(rect!.x - point.x)).toBeLessThan(3)
    expect(Math.abs(rect!.y - point.y)).toBeLessThan(3)
    await page.keyboard.press('Control+z')
    await expect(nodes).toHaveCount(2)
    await expect(edges).toHaveCount(0)
    await page.keyboard.press('Control+Shift+z')
    await button('保存画布').click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v2')
    await page.reload()
    await expect(nodes).toHaveCount(3)
    await expect(edges).toHaveCount(1)
    await page.screenshot({ path: info.outputPath('saved.png') })
    await narrowMenu(page, info.outputPath('dark-390.png'))
    const ctx = h.context()
    const reader = await createActiveAccount(ctx, 'wire-viewer@example.test', '连线查看者')
    const invite = await inviteMember(ctx, group.account.cookie, group.workspaceId, reader.email, 'viewer')
    await acceptInvitation(ctx, reader.cookie, invite)
    await login(page, origin, reader.cookie)
    await page.reload()
    await expect(page.getByTestId('board-status')).toContainText('只读')
    await expect(nodes.first().getByLabel('输出端口')).toBeDisabled()
    await expect(edges).toHaveCount(1)
  })
})

async function narrowMenu(page: Page, path: string) {
  for (let i = 0; i < 3 && (await page.locator('html').getAttribute('data-theme')) !== 'dark'; i++)
    await page.getByTestId('theme-toggle').first().click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByRole('button', { name: '适应画布' }).click()
    await page.evaluate(() => window.scrollTo(0, 55))
    const surface = page.getByTestId('board')
    // At 768px the original y=575 may now lie on the saved audio node.
    const point = await surface.evaluate((board, x) => {
      const { top, bottom } = board.getBoundingClientRect()
      for (let delta = 0; delta < bottom - top; delta += 24) {
        for (const y of [575 + delta, 575 - delta]) {
          if (document.elementFromPoint(x, y) === board) return { x, y }
        }
      }
      throw new Error('画布右侧没有可供连线的空白位置，x=' + x)
    }, width - 60)
    expect(
      await surface.evaluate((board, { x, y }) => document.elementFromPoint(x, y) === board, point),
    ).toBe(true)
    const nodes = page.getByTestId('board-node')
    await link(page, nodes.first(), point)
    const menu = page.getByRole('dialog', { name: '引用该节点生成' })
    await expect(menu).toBeInViewport({ ratio: 1 })
    if (width === 390) await page.screenshot({ path, animations: 'disabled' })
    await menu.getByRole('button', { name: '取消' }).click()
    await expect(nodes).toHaveCount(3)
    await expect(page.getByTestId('board-edge')).toHaveCount(1)
  }
}

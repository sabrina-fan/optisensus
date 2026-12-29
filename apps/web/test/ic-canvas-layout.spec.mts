import { expect, test, type Locator, type Page } from '@playwright/test'
import { directorServices, create, owner } from './support/ic-005-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { screenSizes } from './support/ui-ux-block-sizes.mts'
import { login } from './support/qa-ica-browser.mts'

test('IC-001 全幅画布跨宽度和主题保持节点坐标、键盘入口和单一检查器', async ({ page }, info) => {
  const services = await directorServices(true)
  try {
    const { apiBase, webBase, blocked, assets } = services
    const user = await owner(apiBase, 'layout-board')
    const draft = await create(user, '分镜 · 海岸', true)
    await blockExternal(page, webBase, blocked, [new URL(assets.url).origin])
    await login(page, webBase, user.headers.Cookie)
    await page.goto(webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + draft.id)
    const board = page.getByTestId('board')
    const node = board.getByRole('article', { name: 'left' })
    await expect(node).toBeVisible()
    const initial = await board.elementHandle()
    const transform = draft.document.viewport
    const source = draft.document.nodes.find((item) => item.id === 'left')!
    const view = JSON.stringify(transform)
    const writes: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'PUT') writes.push(r.url())
    })
    for await (const { width, colorScheme } of screenSizes(page)) {
      await page.screenshot({
        path: info.outputPath('board-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      const bounds = await board.boundingBox()
      expect(await initial?.evaluate((el) => el.isConnected)).toBe(true)
      await expect(board).toHaveAttribute('data-view', view)
      const position = await node.boundingBox()
      console.log('board', width, colorScheme, bounds, position, view)
      expect(position!.x - bounds!.x).toBeCloseTo(transform.x + source.position.x * transform.k, 1)
      expect(position!.y - bounds!.y).toBeCloseTo(transform.y + source.position.y * transform.k, 1)
      const save = page.getByTestId('board-save')
      const footer = await page.getByTestId('board-status').boundingBox()
      expect(bounds!.x + bounds!.width).toBeCloseTo(width, 0)
      expect(bounds!.y + bounds!.height).toBeCloseTo(footer!.y, 0)
      await expect(save).toBeInViewport()
    }
    await inspectNode(page, node)
    await expect(page.getByRole('region', { name: '无限画布工作区' }).getByTestId('board')).toBeVisible({
      timeout: 1000,
    })
    expect(writes).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await services.close()
  }
})

async function inspectNode(page: Page, node: Locator) {
  const edit = node.getByRole('button', { name: '编辑left' })
  await edit.press('Enter')
  const dialog = page.getByRole('dialog', { name: '节点属性' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('节点名称').fill('临时草稿')
  await page.setViewportSize({ width: 1440, height: 844 })
  await expect(dialog.getByLabel('节点名称')).toHaveValue('临时草稿')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(edit).toBeFocused()
}

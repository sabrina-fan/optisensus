import { expect, test, type Page } from '@playwright/test'
import { boardPair, asViewer } from './ic-board-support.mts'
import { fixtures, button, picture, save, read } from './support/ic-002-board-tools.mts'

fixtures()
test.use({ viewport: { width: 1600, height: 1000 }, actionTimeout: 5000 })

async function preferences(page: Page) {
  await button(page, '返回画布编辑区').click()
  await page.reload()
  await button(page, '展开图层').click()
  const grip = page.getByRole('separator', { name: '调整侧栏宽度' })
  const rect = (await grip.boundingBox())!
  await grip.hover()
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + 70, rect.y + rect.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(grip).toHaveAttribute('aria-valuenow', '350')
  await page.reload()
  await expect(grip).toHaveAttribute('aria-valuenow', '350')
}

async function shortcuts(page: Page) {
  const help = button(page, '快捷键帮助')
  await help.click()
  const dialog = page.getByRole('dialog', { name: '画布快捷键' })
  await expect(dialog).toContainText('撤销')
  await expect(dialog).toContainText('重做')
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()
}

async function nodeDetails(page: Page) {
  const board = page.getByTestId('board')
  await board.dblclick({ position: { x: 680, y: 400 } })
  await board.locator('[data-panel]').getByRole('button', { name: '添加文本' }).click()
  const text = page.getByTestId('board-node').last()
  await text.hover()
  await text.getByRole('button', { name: '节点信息' }).click()
  const info = page.getByRole('region', { name: '节点信息' })
  await expect(info).toContainText('文本')
  await page
    .getByRole('list', { name: '画布元素' })
    .getByRole('button', { name: /晨光/ })
    .click()
  await expect(info).toContainText('晨光.png')
  await button(page, '自定义工具栏').click({ trial: true })
  await page.screenshot({ path: '../../.cache/board/panels.png', animations: 'disabled' })
  await button(page, '关闭节点信息').click()
  await expect(board).toBeFocused()
  const search = page.getByLabel('查找画布节点')
  await search.fill('文本')
  await search.press('Backspace')
  await expect(page.getByTestId('board-node')).toHaveCount(2)
  await board.press('Control+z')
  await expect(page.getByTestId('board-node')).toHaveCount(1)
}

test('IC-BOARD-PANELS 侧栏按账号和画布隔离，图片显隐、焦点与节点切换', async ({ page }) => {
  const { react, user, blocked, doc } = await boardPair(page, 'boardpanels')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT' || r.method() === 'POST') writes.push(r.url())
  })
  await preferences(page)
  await shortcuts(page)
  await button(page, '图片信息').click()
  expect(writes).toEqual([])
  await button(page, '保存画布').click()
  await expect(page.locator('output')).toHaveText('已保存')
  expect((await read(user, doc.id)).showImageInfo).toBe(false)
  await page.getByRole('separator', { name: '调整侧栏宽度' }).press('Home')
  await react()
  await preferences(page)
  await shortcuts(page)
  expect(writes).toHaveLength(1)
  const img = await picture(page)
  await save(page)
  const before = await read(user, doc.id)
  const caption = img.getByText('821 × 821')
  await expect(caption).toBeHidden()
  await button(page, '图片信息').click()
  await expect(caption).toBeVisible()
  await button(page, '撤销').click()
  await expect(caption).toBeHidden()
  await button(page, '重做').click()
  await expect(caption).toBeVisible()
  await save(page)
  await expect(caption).toBeVisible()
  expect(await read(user, doc.id)).toEqual({ ...before, showImageInfo: true })
  await nodeDetails(page)
  await button(page, '返回画布编辑区').click()
  await asViewer(page, user.workspace, 'panelviewer')
  await expect(page.getByRole('separator', { name: '调整侧栏宽度' })).toHaveAttribute('aria-valuenow', '280')
  await expect(button(page, '图片信息')).toBeDisabled()
  expect(blocked).toEqual([])
})

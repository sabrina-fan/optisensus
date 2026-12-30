import { expect, test } from '@playwright/test'
import { boardPair, asViewer } from './ic-board-support.mts'
import { buildWebPersonalInsertPackage } from './support/personal-assets-web-fixtures.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { button, fixtures, read, save, services } from './support/ic-002-board-tools.mts'
fixtures()
test.use({ viewport: { width: 1500, height: 960 }, actionTimeout: 4000 })
test('IC-BOARD-QUICKADD 缩放平移后空白双击添加一次，取消、节点和素材撤销', async ({ page }) => {
  const { user, doc, react, blocked } = await boardPair(page, 'quickadd')
  const position = { x: 252, y: 180 }
  await page.locator('main').dblclick({ position })
  await button(page, '添加文本').click()
  await button(page, '保存画布').click()
  await expect(page.locator('output')).toHaveText('已保存')
  expect((await read(user, doc.id)).nodes[0]?.position).toEqual({ x: 200, y: 140 })
  await react()
  const board = page.getByTestId('board')
  const add = board.locator('[data-panel]').getByRole('button', { name: '添加文本' })
  await board.dblclick({ position: { x: 670, y: 210 } })
  await expect(add).toBeVisible()
  await board.locator('[data-panel]').getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByTestId('board-save')).toBeDisabled()
  await button(page, '放大画布').click()
  const rect = (await board.boundingBox())!
  await page.mouse.move(rect.x + 600, rect.y + 400)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(rect.x + 645, rect.y + 430, { steps: 5 })
  await page.mouse.up({ button: 'middle' })
  await expect(add).toHaveCount(0)
  const view = await board.evaluate(
    (el) => JSON.parse(el.dataset.view!) as { x: number; y: number; k: number },
  )
  expect(view.k).toBeGreaterThan(1.25)
  await page.mouse.dblclick(980, 310)
  await expect(add).toBeVisible()
  await page.screenshot({ path: '../../.cache/board/quickadd.png' })
  await add.dblclick()
  await expect(page.getByTestId('board-node')).toHaveCount(2)
  await expect(page.getByRole('dialog', { name: '节点属性' })).toHaveCount(0)
  await save(page)
  const nodes = (await read(user, doc.id)).nodes
  expect(nodes).toHaveLength(2)
  expect(nodes[1]!.position.x * view.k + view.x).toBeCloseTo(980 - rect.x, 5)
  expect(nodes[1]!.position.y * view.k + view.y).toBeCloseTo(310 - rect.y, 5)
  await board.dblclick({ position: { x: 135, y: 100 } })
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-panel]').getByRole('button', { name: '导入素材' }).click()
  await (await chooser).setFiles('public/ic-004/fixtures/grid.png')
  await expect(page.getByTestId('board-node')).toHaveCount(3)
  await button(page, '撤销').click()
  await expect(page.getByTestId('board-node')).toHaveCount(2)
  await page.getByTestId('board-node').first().dblclick()
  await expect(add).toHaveCount(0)
  await page.keyboard.press('Escape')
  await asViewer(page, user.workspace, 'quickreader')
  await board.dblclick({ position: { x: 135, y: 100 } })
  await expect(add).toHaveCount(0)
  expect(blocked).toEqual([])
})

test('IC-BOARD-QUICKADD 素材库插入可撤销，保存不提交已撤销的引用', async ({ page }) => {
  const { user, doc, react, blocked } = await boardPair(page, 'boardlibrary')
  const fixture = await buildWebPersonalInsertPackage()
  const imported = await permissionApiRequest(
    services.apiBase,
    '/v1/workbench/workspaces/' + user.workspace + '/workbenches/ic/personal-assets/import',
    {
      method: 'POST',
      cookie: user.headers.Cookie,
      body: { fileName: '合成素材.zip', contentBase64: fixture.archive.toString('base64') },
    },
  )
  expect(imported.status, imported.text).toBe(201)
  await react()
  await button(page, '创作工具').click()
  await button(page, '我的素材').click()
  await page
    .getByTestId('personal-asset-item')
    .filter({ hasText: '插入文字素材' })
    .getByTestId('personal-asset-insert')
    .click()
  await expect(page.getByTestId('board-node')).toHaveCount(1)
  await button(page, '撤销').click()
  await expect(page.getByTestId('board-node')).toHaveCount(0)
  await page.getByTestId('board-background').selectOption('dots')
  const request = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/document'))
  await save(page)
  expect((await request).postDataJSON()).not.toHaveProperty('imports')
  expect(await read(user, doc.id)).toEqual({ ...doc.document, backgroundMode: 'dots' })
  expect(blocked).toEqual([])
})

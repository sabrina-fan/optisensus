import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { boardPair, asViewer } from './ic-board-support.mts'
import { button, fixtures, graph, read, save } from './support/ic-002-board-tools.mts'
import { create } from './support/ic-005-services.mts'
import { connect, createNode, groupNodes } from '../app/ic-001/canvas/board-model.ts'
import type { CanvasProject } from '../lib/canvas-archive-types.ts'

fixtures()
test.use({ viewport: { width: 1500, height: 960 }, actionTimeout: 5000 })

async function write(page: Page, workspace: string, doc: CanvasProject) {
  return page.evaluate(
    async ({ workspace, doc, path }) => {
      const { canvas } = (await import(path)) as typeof import('../lib/business-api/ic.ts')
      return canvas.saveCanvasDocument(workspace, doc.id, doc.version, doc.document)
    },
    { workspace, doc, path: '/ic.js' },
  )
}
async function setup(page: Page) {
  const state = await boardPair(page, 'boardclear')
  const { user, doc } = state
  const left = createNode('text', { x: 125, y: 135 })
  const right = createNode('image', { x: 515, y: 120 })
  right.metadata = {
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,' + readFileSync('public/ic-004/fixtures/grid.png', 'base64'),
  }
  const nodes = [left, right]
  const edge = connect({ nodes, edges: [] }, left.id, right.id, 'out', 'in')
  const group = groupNodes({ nodes, edges: [edge], selection: nodes.map((n) => n.id) })
  const seeded = await write(page, user.workspace, {
    ...doc,
    document: { ...doc.document, nodes: group.nodes, edges: group.edges },
  })
  if (!seeded.ok) throw Error(seeded.error.code)
  await page.reload()
  await expect(page.locator('article')).toHaveCount(3)
  return { ...state, seeded: seeded.value }
}

async function restoreHtml(page: Page) {
  const image = page.locator('article').filter({ has: page.locator('img') })
  await expect(image).toContainText('1024 × 512')
  await image.getByRole('button', { name: '节点信息' }).click()
  await expect(page.getByRole('region', { name: '节点信息' })).toContainText('图片')
  await button(page, '关闭节点信息').click()
  await expect(page.locator('main')).toBeFocused()
  await button(page, '图片信息').click()
  await expect(image).not.toContainText('1024 × 512')
  await button(page, '图片信息').click()
  await button(page, '清空画布').click()
  await button(page, '确认清空').click()
  await expect(page.locator('article')).toHaveCount(0)
  await button(page, '撤销').click()
  await expect(page.locator('article')).toHaveCount(3)
  await button(page, '保存画布').click()
  await expect(page.locator('output')).toHaveText('已保存')
}

test('IC-BOARD-CLEAR 取消、清空、整图撤销和版本冲突', async ({ page }) => {
  const { user, doc, react, blocked, seeded } = await setup(page)
  const other = await create(user, '另一张', false)
  const clear = button(page, '清空画布')
  await restoreHtml(page)
  expect(await read(user, doc.id)).toEqual(seeded.document)
  await react()
  await clear.click()
  await button(page, '取消').click()
  await graph(page, 3, 1)
  await expect(page.getByTestId('board-save')).toBeDisabled()
  await clear.click()
  await page.screenshot({ animations: 'disabled', path: '../../.cache/board/clear.png' })
  await button(page, '确认清空').click()
  await graph(page, 0, 0)
  await button(page, '撤销').click()
  await graph(page, 3, 1)
  await page.getByTestId('board-background').selectOption('dots')
  await save(page)
  await graph(page, 3, 1)
  const restored = await read(user, doc.id)
  expect(restored).toEqual({ ...seeded.document, backgroundMode: 'dots' })
  await clear.click()
  await button(page, '确认清空').click()
  const newer = await write(page, user.workspace, {
    ...seeded,
    version: seeded.version + 2,
    document: { ...restored, backgroundMode: 'blank' },
  })
  expect(newer.ok).toBe(true)
  const response = page.waitForResponse((r) => r.url().endsWith('/document'))
  await page.getByTestId('board-save').click()
  const conflict = await response
  expect(conflict.status()).toBe(412)
  expect(await conflict.text()).toContain('CANVAS_VERSION_CONFLICT')
  await button(page, '撤销').click()
  await graph(page, 3, 1)
  expect(await read(user, doc.id)).toEqual({ ...restored, backgroundMode: 'blank' })
  expect(await read(user, other.id)).toEqual(other.document)
  await page.reload()
  await clear.click()
  await button(page, '确认清空').click()
  await save(page)
  await graph(page, 0, 0)
  expect(await read(user, doc.id)).toEqual({ ...restored, backgroundMode: 'blank', nodes: [], edges: [] })
  await asViewer(page, user.workspace, 'clearreader')
  await expect(clear).toBeDisabled()
  const denied = await write(page, user.workspace, {
    ...seeded,
    version: seeded.version + 4,
    document: restored,
  })
  expect(denied).toMatchObject({ ok: false, error: { status: 403 } })
  expect((await read(user, doc.id)).nodes).toHaveLength(0)
  expect(blocked).toEqual([])
})

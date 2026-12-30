import { blockExternal } from './identity-web-support.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import {
  createSessionAccount,
  inviteMember,
  acceptInvitation,
  updateMemberRole,
} from './permissions-web-api.mts'
import { root } from './identity-fixtures.mts'
import { owner, create, type Owner } from './ic-005-services.mts'
import { openProject } from './ic-005-migration.mts'
import { startWebServices } from './identity-web-services.mts'
import { parseCanvas, asRecord } from '../../lib/canvas-archive-wire.ts'
const dir = resolve(root, '.cache/clipboard')
async function seed(user: Owner) {
  const canvas = await create(user, '剪贴板', false)
  const document = canvas.document
  document.viewport = { x: 0, y: 0, k: 1 }
  document.nodes = ['text', 'image', 'video', 'text'].map((type, i) => ({
    id: 'n' + i,
    type,
    title: ['提示词', '图片', '视频', '外部'][i]!,
    position: { x: 140 + i * 250, y: 120 },
    width: 210,
    height: 136,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata:
      i === 1
        ? {
            status: 'loading',
            taskId: 'testing',
            generationInvocationId: 'testing',
            composerContent: '@[node:n0]',
            klingImageNodeIds: ['n0'],
          }
        : { content: '合成' },
  }))
  document.edges = [0, 1, 2].map((i) => ({
    id: 'e' + i,
    fromNodeId: 'n' + i,
    fromPortId: 'out',
    toNodeId: 'n' + (i + 1),
    toPortId: 'in',
  }))
  const url = user.base + '/' + canvas.id
  const result = await fetch(url + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ document, expectedVersion: canvas.version }),
  })
  assert.equal(result.status, 200, await result.text())
  return url
}
async function exercise(page: Page, base: string, user: Owner) {
  const surface = page.getByTestId('board')
  const nodes = page.getByTestId('board-node')
  const edges = page.getByTestId('board-edge')
  await expect(nodes).toHaveCount(4)
  await surface.scrollIntoViewIfNeeded()
  await surface.screenshot({ path: resolve(dir, 'start.png') })
  const rect = (await surface.boundingBox())!
  await page.mouse.move(rect.x + 112, rect.y + 94)
  await page.mouse.down()
  await page.mouse.move(rect.x + 868, rect.y + 272, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('[data-node][data-selected=true]')).toHaveCount(3)
  await surface.focus()
  await surface.screenshot({ path: resolve(dir, 'before.png') })
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(nodes).toHaveCount(7)
  await expect(page.getByTestId('board-status')).toContainText(/已复制|已粘贴/u)
  await crossTab(page, base, user)
  await page.bringToFront()
  await surface.focus()
  await expect(edges).toHaveCount(5)
  await page.keyboard.press('ControlOrMeta+g')
  await expect(nodes).toHaveCount(8)
  await page.keyboard.press('ControlOrMeta+c')
  for (const n of [12, 16]) {
    await page.keyboard.press('ControlOrMeta+v')
    await expect(nodes).toHaveCount(n)
  }
  await expect(edges).toHaveCount(9)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(nodes).toHaveCount(12)
  await expect(edges).toHaveCount(7)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(nodes).toHaveCount(16)
  await surface.screenshot({ path: resolve(dir, 'after.png') })
  const last = nodes.filter({ hasText: '提示词' }).last()
  await last.focus()
  await page.keyboard.press('Enter')
  const title = page.getByLabel('节点名称', { exact: true })
  await title.fill('独立')
  await title.selectText()
  await page.keyboard.press('ControlOrMeta+c')
  await title.press('ArrowRight')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(title).toHaveValue('独立独立')
  await page.getByRole('button', { name: '应用修改' }).click()
  await expect(nodes.filter({ hasText: '提示词' })).toHaveCount(3)
  await page.getByTestId('board-save').click()
  await expect(page.getByTestId('board-status')).toContainText('已保存')
  await page.reload()
  await expect(nodes).toHaveCount(16)
  await expect(edges).toHaveCount(9)
}
test('IC-CLIPBOARD 框选与分组粘贴只复制内部连线，整份撤销重做并保存重开', { timeout: 150000 }, async (t) => {
  await mkdir(dir, { recursive: true })
  const services = await startWebServices()
  t.after(() => services.close())
  const browser = await chromium.launch({
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  t.after(() => browser.close())
  const user = await owner(services.apiBase, 'clipboard')
  const url = await seed(user)
  const page = await openProject(browser, services.webBase, user, '剪贴板')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(r.method() + ' ' + new URL(r.url()).pathname)
  })
  await exercise(page, services.webBase, user)
  const saved = parseCanvas(asRecord(await (await fetch(url, { headers: user.headers })).json())?.canvas)
  assert.ok(saved)
  const { nodes, edges } = saved.document
  assert.equal(new Set(nodes.map((n) => n.id)).size, 16)
  assert.equal(new Set(edges.map((e) => e.id)).size, 9)
  assert.equal(nodes.filter((n) => n.type === 'group').length, 3)
  for (const group of nodes.filter((n) => n.type === 'group')) {
    const members = nodes.filter((n) => n.metadata.groupId === group.id)
    assert.equal(members.length, 3)
    const ids = members.map((n) => n.id)
    assert.deepEqual(
      edges
        .filter((e) => ids.includes(e.fromNodeId))
        .map((e) => [ids.indexOf(e.fromNodeId), ids.indexOf(e.toNodeId)]),
      [
        [0, 1],
        [1, 2],
      ],
    )
    assert.equal(members[1]?.metadata.composerContent, '@[node:' + ids[0] + ']')
    assert.deepEqual(members[1]?.metadata.klingImageNodeIds, [ids[0]])
    assert.equal(members[1]!.position.x - members[0]!.position.x, 250)
    assert.equal(members[1]?.metadata.taskId, undefined)
    assert.equal(members[1]?.metadata.generationInvocationId, undefined)
  }
  assert.equal(nodes.filter((n) => n.title === '独立独立').length, 1)
  await verifyBoundaries(services, user, page)
  await writeFile(resolve(dir, 'requests.json'), JSON.stringify(writes))
  assert.deepEqual(
    writes.map((w) => w.split('/').at(-1)),
    ['copy', 'document', 'copy', 'paste'],
  )
})
async function verifyBoundaries(services: { apiBase: string; webBase: string }, user: Owner, page: Page) {
  const api = services.apiBase
  const second = await create(user, '其他画布', false)
  const surface = page.getByTestId('board')
  await surface.focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+c')
  await expect(page.getByTestId('board-status')).toContainText('已复制')
  const go = async (id: string) =>
    page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + id)
  await go(second.id)
  await surface.focus()
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByTestId('board-status')).toContainText('已粘贴 16 个节点')
  await expect(page.getByTestId('board-node')).toHaveCount(16)
  const guest = await createSessionAccount(api, 'copyguest@example.test', 'copyguest')
  await acceptInvitation(
    api,
    guest.cookie,
    await inviteMember(api, user.headers.Cookie, user.workspace, guest.email, 'member'),
  )
  const guestPage = await page.context().browser()!.newPage({ serviceWorkers: 'block' })
  await blockExternal(guestPage, services.webBase, [])
  await loginBrowserAccount(guestPage, services.webBase, guest.email)
  await guestPage.goto(services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace)
  await guestPage.getByTestId('canvas-item').filter({ hasText: '剪贴板' }).click()
  const board = guestPage.getByTestId('board')
  await expect(guestPage.getByTestId('board-node')).toHaveCount(16)
  await board.focus()
  await guestPage.keyboard.press('ControlOrMeta+a')
  await guestPage.keyboard.press('ControlOrMeta+c')
  await expect(guestPage.getByTestId('board-status')).toContainText('已复制')
  await updateMemberRole(api, user.headers.Cookie, user.workspace, guest.userId, 'viewer')
  await guestPage.keyboard.press('ControlOrMeta+v')
  await expect(guestPage.getByTestId('board-status')).toContainText('权限已变化')
  await expect(guestPage.getByTestId('board-node')).toHaveCount(16)
  await guestPage.reload()
  await expect(guestPage.getByTestId('board-status')).toContainText('只读')
  await board.focus()
  await guestPage.keyboard.press('ControlOrMeta+v')
  await expect(guestPage.getByTestId('board-save')).toBeDisabled()
}
async function crossTab(source: Page, base: string, user: Owner) {
  const context = source.context()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  await expect.poll(() => source.evaluate(() => navigator.clipboard.readText())).toMatch(/^cbc_[\w-]{43}$/u)
  const popup = source.waitForEvent('popup')
  await source.evaluate(() => {
    window.open('about:blank', '_blank')
  })
  const tab = await popup
  await blockExternal(tab, base, [])
  const board = tab.getByTestId('board')
  const nodes = tab.getByTestId('board-node')
  for (const width of [1440, 820, 390]) {
    await tab.setViewportSize({ width, height: 900 })
    for (const theme of ['light', 'dark'] as const) {
      const target = await create(user, '目标 ' + width + ' ' + theme, false)
      await tab.emulateMedia({ colorScheme: theme })
      await tab.goto(base + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + target.id)
      await expect(tab.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(board).toHaveAccessibleName('无限画布编辑区')
      await board.focus()
      await tab.screenshot({ path: resolve(dir, 'before-' + width + '-' + theme + '.png') })
      await tab.keyboard.press('ControlOrMeta+v')
      await expect(nodes).toHaveCount(3)
      await expect(tab.getByTestId('board-edge')).toHaveCount(2)
      await expect(board).toBeFocused()
      await expect(tab.getByTestId('board-status')).toContainText('已粘贴 3 个节点')
      await tab.screenshot({ path: resolve(dir, 'cross-' + width + '-' + theme + '.png') })
      await tab.reload()
      await expect(nodes).toHaveCount(3)
      await board.focus()
      await tab.keyboard.press('ControlOrMeta+v')
      await expect(nodes).toHaveCount(6)
      await tab.keyboard.press('ControlOrMeta+z')
      await expect(nodes).toHaveCount(3)
      await board.focus()
      await tab.keyboard.press('ControlOrMeta+v')
      await expect(tab.getByTestId('board-status')).toContainText('请先保存')
      await tab.screenshot({ path: resolve(dir, 'error-' + width + '-' + theme + '.png') })
      await tab.getByTestId('board-save').click()
      await expect(tab.getByTestId('board-status')).toContainText('已保存')
      await tab.reload()
      await expect(nodes).toHaveCount(3)
    }
  }
  await tab.close()
}

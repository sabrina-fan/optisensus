import {
  createSessionAccount,
  assignMemberByEmail,
  updateMemberRole,
} from './support/permissions-web-api.mts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { expect, test, type Page } from '@playwright/test'
import { owner, create } from './support/ic-005-services.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'

test.use({ actionTimeout: 5000, viewport: { width: 1440, height: 900 }, trace: 'off', video: 'off' })
let services: Awaited<ReturnType<typeof startWebServices>>
test.beforeAll(async () => {
  services = await startWebServices()
})
test.afterAll(async () => {
  await services?.close()
})

async function open(page: Page, name: string) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const user = await owner(services.apiBase, name)
  const doc = await create(user, '光影练习', false)
  await login(page, services.webBase, user.headers.Cookie)
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + doc.id)
  await expect(page.getByTestId('board')).toBeVisible()
  return { user, doc, blocked }
}
async function picture(page: Page, noise = false) {
  const bytes = await page.evaluate((noise) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = noise ? 320 : 821
    const ctx = canvas.getContext('2d')!
    const img = ctx.createImageData(canvas.width, canvas.height)
    let seed = 7
    for (let y = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++) {
        const index = (y * canvas.width + x) * 4
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        const color = noise
          ? [seed >>> 24, (seed >>> 16) & 255, (seed >>> 8) & 255]
          : [30 + Math.floor(x / 4), 30 + Math.floor(y / 4), x < 411 ? (y < 411 ? 200 : 96) : 50]
        img.data.set([...color, 255], index)
      }
    ctx.putImageData(img, 0, 0)
    return canvas.toDataURL().split(',')[1]!
  }, noise)
  const buffer = Buffer.from(bytes, 'base64')
  expect(buffer.length).toBeLessThanOrEqual(512 * 1024)
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 })
  await page.getByRole('button', { name: /导入素材$/u }).click()
  await (await chooser).setFiles({ name: '晨光.png', mimeType: 'image/png', buffer })
  const source = page.getByTestId('board-node').first()
  await expect(source.locator('img')).toBeVisible()
  return source
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test('IC-003 原图菜单及键盘入口', async ({ page }) => {
  const { blocked } = await open(page, 'ictools-menu')
  const source = await picture(page)
  await source.click({ button: 'right' })
  await expect(page.getByText('节点属性', { exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('menu.png') })
  for (const label of ['反推提示词', '裁剪', '切图', '本地放大'])
    await expect.soft(button(page, label)).toBeVisible({ timeout: 500 })
  await page.keyboard.press('Escape')
  await source.press('Shift+F10')
  await expect.soft(button(page, '切图')).toBeVisible({ timeout: 500 })
  expect(blocked).toEqual([])
})

async function tool(page: Page, label: string) {
  await page.getByTestId('board-node').first().click({ button: 'right' })
  await button(page, label).click()
  return page.getByRole('dialog', { name: label, exact: true })
}
async function save(page: Page) {
  const saved = page.waitForResponse((r) => r.url().endsWith('/document') && r.request().method() === 'PUT', {
    timeout: 7000,
  })
  await page.getByTestId('board-save').click()
  expect((await saved).status()).toBe(200)
  await expect(page.getByTestId('board-status')).toContainText('已保存')
  await page.reload()
}
async function graph(page: Page, nodes: number, edges: number) {
  await expect(page.getByTestId('board-node')).toHaveCount(nodes)
  await expect(page.getByTestId('board-edge')).toHaveCount(edges)
}
test('IC-003 821² 切图一笔撤销、重做和重开逐像素回读', async ({ page }) => {
  const { blocked } = await open(page, 'ictools-split')
  const source = await picture(page)
  const initial = await source.locator('img').getAttribute('src')
  const dialog = await tool(page, '切图')
  await expect(dialog.getByLabel('行数')).toHaveValue('2')
  await expect(dialog.getByLabel('列数')).toHaveValue('2')
  await dialog.screenshot({ path: test.info().outputPath('grid.png') })
  await button(page, '确认切图').press('Enter')
  await graph(page, 5, 4)
  await page.keyboard.press('Meta+z')
  await graph(page, 1, 0)
  await page.keyboard.press('Meta+Shift+z')
  await graph(page, 5, 4)
  await save(page)
  await graph(page, 5, 4)
  await expect(button(page, '撤销')).toBeDisabled()
  await expect(source.locator('img')).toHaveAttribute('src', initial!)
  await page.screenshot({ path: test.info().outputPath('pieces.png') })
  const result = await pixels(page)
  console.log(JSON.stringify(result))
  expect(result).toEqual({
    sizes: [
      [411, 411],
      [410, 411],
      [411, 410],
      [410, 410],
    ],
    different: 0,
    pixels: 674041,
  })
  expect(blocked).toEqual([])
})
async function pixels(page: Page) {
  return page
    .getByTestId('board-node')
    .locator('img')
    .evaluateAll(async (elements) => {
      const images = elements.map((el) => el as HTMLImageElement)
      await Promise.all(images.map((img) => img.decode()))
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 821
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(images[0]!, 0, 0)
      const expected = ctx.getImageData(0, 0, 821, 821).data
      ctx.clearRect(0, 0, 821, 821)
      const sizes = images.slice(1).map((img, i) => {
        ctx.drawImage(img, i % 2 ? 411 : 0, i >= 2 ? 411 : 0)
        return [img.naturalWidth, img.naturalHeight]
      })
      const actual = ctx.getImageData(0, 0, 821, 821).data
      let different = 0
      for (let i = 0; i < actual.length; i++) if (actual[i] !== expected[i]) different++
      return { sizes, different, pixels: actual.length / 4 }
    })
}

test('IC-003 高熵 4K 超出无损保存上限时保留原图', async ({ page }) => {
  const { blocked } = await open(page, 'ictools-entropy')
  await picture(page, true)
  await save(page)
  await graph(page, 1, 0)
  const dialog = await tool(page, '本地放大')
  await dialog.getByLabel('目标长边').selectOption('4096')
  await dialog.getByLabel('插值方式').selectOption('high')
  await button(page, '确认放大').click()
  await expect(dialog.getByRole('alert')).toContainText('无损保存')
  console.log(await dialog.getByRole('alert').textContent())
  await dialog.screenshot({ path: test.info().outputPath('limit.png') })
  await page.keyboard.press('Escape')
  await graph(page, 1, 0)
  await expect(page.getByTestId('board-save')).toBeDisabled()
  expect(blocked).toEqual([])
})
test('IC-002 反推连入文本配置，连线菜单撤销，复制配置不复制媒体', async ({ page }) => {
  const { blocked, user, doc } = await open(page, 'ictools-reverse')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' || r.method() === 'PUT') writes.push(r.method())
  })
  const source = await picture(page)
  await source.click({ button: 'right' })
  await button(page, '反推提示词').press('Enter')
  await graph(page, 3, 2)
  await expect(page.getByTestId('board-node').last()).toHaveAttribute('data-selected', 'true')
  await expect(page.getByTestId('board-status')).toContainText('授权')
  await page.screenshot({ path: test.info().outputPath('reverse.png') })
  await page.keyboard.press('Control+z')
  await graph(page, 1, 0)
  await page.keyboard.press('Control+y')
  await graph(page, 3, 2)
  await page.getByTestId('board-edge').first().press('Shift+F10')
  await button(page, '删除连线').press('Enter')
  await graph(page, 3, 1)
  await page.keyboard.press('Control+z')
  await graph(page, 3, 2)
  await source.click({ button: 'right' })
  await button(page, '复制生成配置').click()
  await graph(page, 4, 2)
  await expect(page.getByTestId('board-node').last().locator('img')).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await graph(page, 3, 2)
  expect(writes).toEqual([])
  await save(page)
  await graph(page, 3, 2)
  const saved = await read(user, doc.id)
  const [image, text, config] = saved.nodes
  expect(saved.nodes.map((n) => n.type)).toEqual(['image', 'text', 'config'])
  expect(config?.metadata).toMatchObject({ generationMode: 'text', count: 1 })
  expect(config?.metadata.composerContent).toContain('@[node:' + image!.id + ']')
  expect(config?.metadata.composerContent).toContain('@[node:' + text!.id + ']')
  expect(saved.edges.map((e) => [e.fromNodeId, e.toNodeId])).toEqual([
    [image!.id, config!.id],
    [text!.id, config!.id],
  ])
  expect(writes).toEqual(['PUT'])
  expect(blocked).toEqual([])
})
async function read(user: Awaited<ReturnType<typeof owner>>, id: string) {
  const response = await fetch(user.base + '/' + id, { headers: user.headers })
  expect(response.status).toBe(200)
  const data: unknown = await response.json()
  const canvas = parseCanvas(asRecord(data)?.canvas)
  if (!canvas) throw Error('画布回读失败')
  return canvas.document
}
test('IC-003 裁剪精确选区，键盘取消和应用，双击只创建一份', async ({ page }) => {
  const { blocked } = await open(page, 'ictools-crop')
  await picture(page)
  let dialog = await tool(page, '裁剪')
  await dialog.getByLabel('宽度').fill('311')
  await page.keyboard.press('Escape')
  await graph(page, 1, 0)
  dialog = await tool(page, '裁剪')
  for (const [name, value] of [
    ['左边距', '71'],
    ['上边距', '123'],
    ['宽度', '311'],
    ['高度', '240'],
  ] as const)
    await dialog.getByLabel(name).fill(value)
  await dialog.screenshot({ path: test.info().outputPath('crop.png') })
  await button(page, '确认裁剪').dblclick()
  await graph(page, 2, 1)
  await save(page)
  await graph(page, 2, 1)
  const size = await page
    .getByTestId('board-node')
    .last()
    .locator('img')
    .evaluate(async (el) => {
      const img = el as HTMLImageElement
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return [img.naturalWidth, img.naturalHeight, ...ctx.getImageData(0, 0, 1, 1).data]
    })
  expect(size).toEqual([311, 240, 47, 60, 200, 255])
  expect(blocked).toEqual([])
})

test('IC-002 右键连线只删除该线，键盘可还原', async ({ page }) => {
  const { blocked } = await open(page, 'ictools-edge')
  await button(page, '添加文本').click()
  await button(page, '添加图片').click()
  const nodes = page.getByTestId('board-node')
  await nodes.first().getByLabel('输出端口').press('Enter')
  await nodes.last().getByLabel('输入端口').press('Enter')
  await graph(page, 2, 1)
  const edge = page.getByTestId('board-edge')
  const p = await edge.evaluate((el) => {
    const path = el as SVGPathElement
    const pt = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!)
    return { x: pt.x, y: pt.y }
  })
  await page.mouse.click(p.x, p.y, { button: 'right' })
  await expect.soft(button(page, '删除连线')).toBeVisible({ timeout: 600 })
  await page.keyboard.press('Escape')
  await nodes.last().click({ button: 'right' })
  await expect.soft(button(page, '复制生成配置')).toBeVisible({ timeout: 600 })
  await page.keyboard.press('Escape')
  await edge.press('Delete')
  await graph(page, 2, 0)
  await page.keyboard.press('Control+z')
  await graph(page, 2, 1)
  expect(blocked).toEqual([])
})

test('IC-003 三种插值的长边、原图和 4K 保存回读', async ({ page }) => {
  const { blocked } = await open(page, 'ictools-scale')
  await picture(page)
  for (const [method, edge] of [
    ['high', 1024],
    ['linear', 2048],
    ['nearest', 4096],
  ] as const) {
    const dialog = await tool(page, '本地放大')
    await dialog.getByLabel('目标长边').selectOption(String(edge))
    await dialog.getByLabel('插值方式').selectOption(method)
    await button(page, '确认放大').click()
    await graph(page, 2, 1)
    await expect(page.getByTestId('board-node').last().locator('img')).toHaveJSProperty('naturalWidth', edge)
    if (edge !== 4096) {
      await page.keyboard.press('Control+z')
      await graph(page, 1, 0)
    }
  }
  await save(page)
  await graph(page, 2, 1)
  await expect(page.getByTestId('board-node').last().locator('img')).toHaveJSProperty('naturalWidth', 4096)
  expect(blocked).toEqual([])
})

test('IC-003 切图确认前撤权保留草稿，读者不能改图', async ({ page }) => {
  const { user, doc, blocked } = await open(page, 'ictools-lock')
  await picture(page)
  await save(page)
  const api = services.apiBase
  const editor = await createSessionAccount(api, 'ictools-edit@example.test', '合成作者')
  const member = await assignMemberByEmail(api, user.workspace, editor.email, 'member')
  await login(page, services.webBase, editor.cookie)
  await page.reload()
  await graph(page, 1, 0)
  await button(page, '添加文本').click()
  const dialog = await tool(page, '切图')
  await updateMemberRole(api, user.headers.Cookie, user.workspace, member, 'viewer')
  await button(page, '确认切图').click()
  await expect(dialog.getByRole('alert')).toContainText('权限')
  await page.keyboard.press('Escape')
  await graph(page, 2, 0)
  expect((await read(user, doc.id)).nodes).toHaveLength(1)
  await page.reload()
  await graph(page, 1, 0)
  await expect(page.getByTestId('board-status')).toContainText('只读')
  await page.getByTestId('board-node').press('Shift+F10')
  for (const name of ['切图', '裁剪', '本地放大', '反推提示词'])
    await expect(button(page, name)).toBeDisabled()
  expect(blocked).toEqual([])
})

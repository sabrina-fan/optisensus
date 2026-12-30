import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { buildZip } from '../../api/test/support/imports-zip-builder.mts'
import { create, owner } from './support/ic-005-services.mts'
import { button, read, save } from './support/ic-002-board-tools.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createSessionAccount, revokeEntitlement } from './support/permissions-web-api.mts'
import { createNode } from '../app/ic-001/canvas/board-model.ts'
import { verifyPanoramaHtml } from './support/panorama-immersive-html.mts'
import { login } from './support/qa-ica-browser.mts'

const grid = readFileSync('public/ic-004/fixtures/grid.png')
const other = readFileSync('public/ic-004/fixtures/grid-alt.png')
const white = [250, 250, 250, 255]
let services: Awaited<ReturnType<typeof startWebServices>>
test.use({ trace: 'off', actionTimeout: 7000, viewport: { width: 1440, height: 1000 } })
test.beforeAll(async () => {
  services = await startWebServices({ readThroughPlatform: true })
})
test.afterAll(async () => {
  await services?.close()
})

function archive(extra: Record<string, unknown>) {
  const file = { storageKey: 'private-grid', mimeType: 'image/png', bytes: grid.length }
  const path = 'projects/scene/files/grid.png'
  const exportedAt = '2026-12-22T10:00:00.000Z'
  const node = {
    id: 'view',
    type: 'image',
    title: '归档经纬图',
    position: { x: 140, y: 100 },
    width: 360,
    height: 240,
    metadata: { ...file, prompt: '保留原文\n海湾', ...extra },
  }
  const project = {
    id: 'scene',
    title: '全景练习',
    createdAt: exportedAt,
    updatedAt: exportedAt,
    connections: [],
    viewport: { x: 0, y: 0, k: 1 },
    nodes: [node],
  }
  const manifest = {
    exportedAt,
    app: 'infinite-canvas',
    version: 3,
    projects: [{ project, files: [{ path, ...file }] }],
  }
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    { name: path, data: grid },
  ])
}

async function setup(page: Page, name: string, extra: Record<string, unknown> = {}) {
  const { apiBase, webBase } = services
  const blocked: string[] = []
  await blockExternal(page, webBase, blocked)
  const user = await owner(apiBase, name)
  await login(page, webBase, user.headers.Cookie)
  await page.goto(webBase + '/ic-001/canvas?workspaceId=' + user.workspace)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'grid.zip', mimeType: 'application/zip', buffer: archive(extra) })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  const node = page.getByTestId('board-node')
  const img = node.locator('img')
  await expect(img).toHaveAttribute('src', /media\/preview\?version=1&nodeId=view/u)
  const src = (await img.getAttribute('src'))!
  const id = src.split('/canvases/')[1]!.split('/')[0]!
  const load = () => read(user, id)
  return { user, blocked, load, node, src, id }
}

async function inspect(page: Page, index = 0) {
  await page.getByTestId('board-node').nth(index).press('Enter')
  const panel = page.getByRole('dialog', { name: '节点属性' })
  await panel.getByLabel('全景图').check()
  return { panel, canvas: panel.getByLabel('拖动旋转全景') }
}
async function center(canvas: Locator) {
  return canvas.evaluate((el: HTMLCanvasElement) =>
    Array.from(el.getContext('2d')!.getImageData(el.width / 2, el.height / 2, 1, 1).data),
  )
}

test('IC-003 归档图片转全景，拖动缩放撤销重做与保存重开', async ({ page }) => {
  const { node, load, blocked, src } = await setup(page, 'pano-roundtrip', {
    assetReference: { assetId: 'legacy', versionId: 'old' },
  })
  const before = await load()
  expect(before.nodes[0]!.metadata.assetReference).toMatchObject({
    assetId: expect.stringMatching(/^ast_/u),
    versionId: expect.stringMatching(/^av_/u),
  })
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'fetch' && r.url().includes('/media/preview?')) requests.push(r.url())
  })
  const { panel, canvas } = await inspect(page)
  await expect(canvas).toBeVisible()
  expect(await center(canvas)).toEqual(white)
  await panel.getByLabel('水平角').fill('90')
  await expect.poll(() => center(canvas)).toEqual([235, 45, 45, 255])
  await canvas.scrollIntoViewIfNeeded()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 75, box.y + box.height / 2 + 40, { steps: 4 })
  await page.mouse.up()
  await page.mouse.wheel(0, -100)
  await expect(panel.getByLabel('视野')).toHaveValue('56')
  await expect(panel.getByLabel('水平角')).not.toHaveValue('90')
  await expect(panel.getByLabel('俯仰角')).not.toHaveValue('0')
  const changed = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  expect(requests).toEqual([services.webBase + src])
  await canvas.screenshot({ path: test.info().outputPath('drag.png') })
  await button(page, '应用修改').click()
  await expect(node).toHaveAttribute('data-kind', 'panorama')
  await node.press('ControlOrMeta+z')
  await expect(node).toHaveAttribute('data-kind', 'image')
  await node.press('ControlOrMeta+Shift+z')
  await expect(node).toHaveAttribute('data-kind', 'panorama')
  await save(page)
  const after = await load()
  expect(after.media).toEqual(before.media)
  expect(after.nodes[0]!.metadata).toMatchObject({
    ...before.nodes[0]!.metadata,
    panoramaProjection: 'equirectangular',
    panoramaView: { fov: 56 },
  })
  expect(after.nodes[0]!.metadata.dataUrl).toBeUndefined()
  expect((await page.request.get(services.webBase + src)).status()).toBe(412)
  await node.press('Enter')
  await expect(panel.getByLabel('全景图')).toBeChecked()
  await expect(canvas).toBeVisible()
  expect(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).toBe(changed)
  expect(requests).toEqual([services.webBase + src, services.webBase + src.replace('version=1', 'version=2')])
  console.log('保存重开', after.nodes[0]!.metadata.panoramaView, '实际预览次数', requests.length)
  await panel.screenshot({ path: test.info().outputPath('restored.png') })
  expect(blocked).toEqual([])
})

test('IC-003 撤权唤醒清除已绘像素，原预览拒绝读取', async ({ page }) => {
  const { user, blocked, src } = await setup(page, 'pano-revoke')
  const { canvas } = await inspect(page)
  await expect(canvas).toBeVisible()
  expect(await center(canvas)).toEqual(white)
  const previous = await canvas.elementHandle()
  await button(page, '沉浸式查看').click()
  const immersive = page.getByRole('dialog', { name: '全景沉浸查看' }).locator('canvas')
  await expect.poll(() => center(immersive)).toEqual(white)
  const expanded = await immersive.elementHandle()
  await revokeEntitlement(services.apiBase, user.headers.Cookie, user.workspace, 'ic')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('账号或画布权限已变化。', { exact: false })).toBeVisible()
  await expect(canvas).toHaveCount(0)
  expect(
    await previous!.evaluate((el: HTMLCanvasElement) =>
      Array.from(el.getContext('2d')!.getImageData(210, 118, 1, 1).data),
    ),
  ).toEqual([0, 0, 0, 0])
  await expect(immersive).toHaveCount(0)
  expect(await expanded!.evaluate((el: HTMLCanvasElement) => el.width)).toBe(0)
  expect((await page.request.get(services.webBase + src)).status()).toBe(403)
  expect(blocked).toEqual([])
})

test('IC-003 账号切换后迟到的旧预览不绘制', async ({ page }) => {
  const { blocked, src } = await setup(page, 'pano-account')
  const otherUser = await createSessionAccount(services.apiBase, 'pano-other@example.test', 'pano-other')
  let delayed = 0
  await page.route(services.webBase + src, async (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue()
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    await page.context().clearCookies()
    await login(page, services.webBase, otherUser.cookie)
    delayed++
    await route.fulfill({ response })
  })
  const { canvas, panel } = await inspect(page)
  await expect(panel.getByRole('alert')).toContainText('无法预览')
  expect(delayed).toBe(1)
  await expect(canvas).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('账号或画布权限已变化。', { exact: false })).toBeVisible()
  expect(blocked).toEqual([])
})

test('IC-003 归档同长度错图、旧版本和重定向均拒绝，不重复加载', async ({ page }) => {
  const { blocked, src } = await setup(page, 'pano-mismatch')
  const wrong = Buffer.alloc(grid.length)
  readFileSync('public/ic-003/fixtures/mask-sample.png').copy(wrong)
  let requests = 0
  const unwanted = services.webBase + '/other-image.png'
  let external = 0
  await page.route(unwanted, (route) => {
    external++
    return route.abort()
  })
  await page.route(services.webBase + src, async (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue()
    requests++
    if (requests === 1) return route.fulfill({ contentType: 'image/png', body: wrong })
    if (requests === 2) return route.fulfill({ status: 412 })
    if (requests === 3) return route.fulfill({ status: 302, headers: { location: unwanted } })
    return route.continue()
  })
  for (let i = 1; i <= 3; i++) {
    const { canvas, panel } = await inspect(page)
    await expect(panel.getByRole('alert')).toContainText('无法预览')
    await expect(canvas).toHaveCount(0)
    expect(requests).toBe(i)
    await page.keyboard.press('Escape')
  }
  const { canvas } = await inspect(page)
  await expect(canvas).toBeVisible()
  expect(await center(canvas)).toEqual(white)
  expect(requests).toBe(4)
  expect(external).toBe(0)
  expect(blocked).toEqual([])
})

test('IC-003 内嵌旧图及空存储键可读，任意地址和未绑定素材不发起预览', async ({ page }) => {
  const { webBase, apiBase } = services
  const blocked: string[] = []
  await blockExternal(page, webBase, blocked)
  const user = await owner(apiBase, 'pano-legacy')
  const doc = await create(user, '旧图', false)
  const dataUrl = 'data:image/png;base64,' + other.toString('base64')
  const metadata = [
    { dataUrl },
    { dataUrl, storageKey: '' },
    { dataUrl: 'https://invalid.example/other.png' },
    { assetReference: { assetId: 'a', versionId: 'v' }, dataUrl: '/api/invalid-picture' },
  ]
  const nodes = metadata.map((m, i) => ({ ...createNode('image', { x: 80 + i * 165, y: 80 }), metadata: m }))
  const response = await fetch(user.base + '/' + doc.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ expectedVersion: doc.version, document: { ...doc.document, nodes } }),
  })
  expect(response.status).toBe(200)
  await login(page, webBase, user.headers.Cookie)
  const requests: string[] = []
  page.on('request', (r) => {
    if (/invalid-picture|media\/preview/u.test(r.url())) requests.push(r.url())
  })
  await page.goto(webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + doc.id)
  for (const i of [0, 1, 2, 3]) {
    const { canvas, panel } = await inspect(page, i)
    if (i < 2) {
      await expect(canvas).toBeVisible()
      expect(await center(canvas)).toEqual([250, 230, 40, 255])
    } else {
      await expect(panel.getByRole('alert')).toContainText('无法预览')
      await expect(canvas).toHaveCount(0)
    }
    await page.keyboard.press('Escape')
  }
  expect(requests).toEqual([])
  expect(blocked).toEqual([])
})

test('IC-003 归档与旧内嵌图冲突时核对真实版本，错误引用不回退', async ({ page }) => {
  const { user, load, id, blocked } = await setup(page, 'pano-conflict', {
    assetReference: { assetId: 'previous', versionId: 'previous' },
  })
  const document = await load()
  const metadata = document.nodes[0]!.metadata
  metadata.dataUrl = 'data:image/png;base64,' + other.toString('base64')
  async function update(expectedVersion: number) {
    const reply = await fetch(user.base + '/' + id + '/document', {
      method: 'PUT',
      headers: user.headers,
      body: JSON.stringify({ expectedVersion, document }),
    })
    expect(reply.status).toBe(200)
    await page.reload()
  }
  await update(1)
  const { canvas, panel } = await inspect(page)
  await expect(canvas).toBeVisible()
  expect(await center(canvas)).toEqual(white)
  await page.keyboard.press('Escape')
  metadata.assetReference = { assetId: 'wrong', versionId: 'wrong' }
  await update(2)
  const denied = page.waitForResponse(
    (r) => r.url().includes('/media/preview?version=3&nodeId=view') && r.request().resourceType() === 'fetch',
  )
  await inspect(page)
  expect((await denied).status()).toBe(404)
  await expect(panel.getByRole('alert')).toContainText('无法预览')
  await expect(canvas).toHaveCount(0)
  expect(blocked).toEqual([])
})

async function disableFullscreen(page: Page) {
  await page.route('**/ic-001/canvas?*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'permissions-policy': 'fullscreen=()' },
    })
  })
}

test('IC-PANORAMA-FULLSCREEN 禁止系统全屏时仍可旋转、退出和重开', async ({ page }) => {
  await disableFullscreen(page)
  const { node, blocked, load, src, user } = await setup(page, 'pano-immersive')
  expect(await page.evaluate(() => document.fullscreenEnabled)).toBe(false)
  await node.focus()
  const bounds = await node.boundingBox()
  const before = await load()
  await verifyPanoramaHtml(page, src, before.media[0]!)
  const { panel, canvas } = await inspect(page)
  await expect(canvas).toBeVisible()
  const calls: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/canvases/')) calls.push(r.method() + ' ' + r.url())
  })
  const enter = button(page, '沉浸式查看')
  await expect(enter).toBeVisible()
  await enter.click()
  const viewer = page.getByRole('dialog', { name: '全景沉浸查看' })
  const surface = viewer.locator('canvas')
  await expect(surface).toBeVisible()
  await expect.poll(() => center(surface)).toEqual(white)
  await page.mouse.move(720, 500)
  await page.mouse.down()
  await page.mouse.move(1120, 630, { steps: 4 })
  await page.mouse.up()
  await page.screenshot({ path: test.info().outputPath('immersive.png') })
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
  await expect(enter).toBeFocused()
  await expect(panel.getByLabel('水平角')).not.toHaveValue('0')
  const changed = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await canvas.dblclick()
  await button(page, '退出沉浸查看').click()
  await expect(enter).toBeFocused()
  await expect(node).toHaveAttribute('data-selected', 'true')
  expect(await node.boundingBox()).toEqual(bounds)
  expect(calls).toEqual([])
  expect(await load()).toEqual(before)
  await panel.screenshot({ path: test.info().outputPath('returned.png') })
  await button(page, '应用修改').click()
  await save(page)
  expect((await load()).nodes[0]!.metadata.panoramaView).toMatchObject({
    yaw: expect.any(Number),
    pitch: expect.any(Number),
    fov: 60,
  })
  await inspect(page)
  await expect(canvas).toBeVisible()
  expect(await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).toBe(changed)
  await enter.click()
  await expect(surface).toBeVisible()
  const second = await create(user, '空白项目', false)
  await page.goto(
    services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + second.id,
  )
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(viewer).toHaveCount(0)
  await expect(node).toHaveCount(0)
  expect(blocked).toEqual([])
})

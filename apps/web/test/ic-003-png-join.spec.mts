import { createCanvas } from '../../api/test/support/canvas-http-client.mts'
import { startBoard, inspectTiles } from './support/ic-003-png-join.mts'
import { login, observePosts } from './support/qa-ica-browser.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { modelRequests } from '../../api/test/support/script-video-http-model-helpers.mts'
import { save } from './support/ic-002-board-tools.mts'
import { createActiveAccount, revokeEntitlement } from '../../api/test/support/permissions-http-flow.mts'
import { buildZip } from '../../api/test/support/imports-zip-builder.mts'
import { readZipEntry } from '../lib/manuscript-zip.ts'
import { open, fixtures } from './support/ic-003-png-join.mts'
import { createNamedProject } from '../../api/test/support/projects-http-flow.mts'
import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { graph, picture, button, tool, read } from './support/ic-002-board-tools.mts'

fixtures()
test.use({ actionTimeout: 6000, viewport: { width: 1440, height: 900 }, trace: 'off', video: 'off' })
function writes(page: Page) {
  const types: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/media/png?')) types.push(r.headers()['content-type']!)
  })
  return types
}
async function store(page: Page) {
  const submit = button(page, '保存画布并追加原件')
  await expect(submit).toBeVisible({ timeout: 3000 })
  const response = page.waitForResponse((r) => r.url().includes('/media/png?'), { timeout: 45000 })
  await submit.evaluate((el) => {
    if (!(el instanceof HTMLButtonElement)) throw Error('保存入口无效')
    el.click()
    el.click()
  })
  const reply = await response
  console.log(reply.status(), reply.request().headers()['content-type'])
  expect(reply.status()).toBe(200)
}
test('IC-003 高熵 4K 追加及 ZIP 四块保存、历史、原件下载', async ({ page }) => {
  test.setTimeout(135000)
  const { blocked, user, doc } = await open(page, 'join-large')
  const types = writes(page)
  const source = await picture(page, true)
  const original = await source.locator('img').getAttribute('src')
  const dlg = await tool(page, '本地放大')
  await dlg.getByLabel('目标长边').selectOption('4096')
  await dlg.getByLabel('插值方式').selectOption('high')
  await button(page, '确认放大').click()
  await expect(dlg.getByRole('alert')).toContainText('无损保存', { timeout: 15000 })
  await page.screenshot({ path: test.info().outputPath('limit.png') })
  expect(types).toEqual([])
  await store(page)
  await graph(page, 2, 1)
  await button(page, '撤销').click()
  await graph(page, 1, 0)
  await button(page, '撤销').click()
  await graph(page, 0, 0)
  await button(page, '重做').click()
  await graph(page, 1, 0)
  await button(page, '重做').click()
  await graph(page, 2, 1)
  await page.reload()
  await graph(page, 2, 1)
  const large = page.getByTestId('board-node').last()
  await expect(large.locator('img')).toHaveJSProperty('naturalWidth', 4096, { timeout: 16000 })
  const saved = await read(user, doc.id)
  expect(saved.nodes[0]!.metadata.dataUrl === original).toBe(true)
  const image = saved.nodes[1]!
  expect(image.metadata.dataUrl).toBeUndefined()
  await large.hover()
  const download = page.waitForEvent('download', { timeout: 20000 })
  await large.getByLabel('下载素材').click()
  const bytes = await readFile(await (await download).path())
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(image.metadata.sha256)
  console.log('download bytes', bytes.length)
  await large.press('Shift+F10')
  await button(page, '切图').click()
  await button(page, '确认切图').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('无损保存', { timeout: 16000 })
  await store(page)
  await graph(page, 6, 5)
  await button(page, '撤销').click()
  await graph(page, 2, 1)
  await button(page, '重做').click()
  await graph(page, 6, 5)
  await page.reload()
  await graph(page, 6, 5)
  const result = await read(user, doc.id)
  expect(result.edges.filter((e) => e.fromNodeId === image.id)).toHaveLength(4)
  expect(types).toEqual(['image/png', 'application/zip'])
  await button(page, '适应').click()
  const actual = await inspectTiles(page)
  console.log(JSON.stringify(actual))
  await page.screenshot({ path: test.info().outputPath('tiles.png') })
  expect(actual).toEqual({ sizes: Array(4).fill([2048, 2048]), differences: 0, overlap: false })
  expect(blocked).toEqual([])
})
async function importViews(page: Page) {
  const data = await readFile('public/ic-003/fixtures/mask-sample.png')
  const metadata = { storageKey: 'private-cover', mimeType: 'image/png', bytes: data.length }
  const exportedAt = '2026-12-22T10:00:00.000Z'
  const path = 'projects/scene/files/cover.png'
  const nodes = ['panorama', 'image'].map((type, index) => ({
    type,
    id: 'photo' + index,
    title: '海岸',
    position: { x: 130 + index * 310, y: 145 },
    width: 288,
    height: 210,
    metadata,
  }))
  const project = {
    id: 'scene',
    title: '日光',
    createdAt: exportedAt,
    updatedAt: exportedAt,
    connections: [],
    nodes,
    viewport: { x: 0, y: 0, k: 1 },
  }
  const manifest = {
    exportedAt,
    app: 'infinite-canvas',
    version: 3,
    projects: [{ project, files: [{ path, ...metadata }] }],
  }
  const buffer = buildZip([
    { name: 'projects.json', data: JSON.stringify(manifest) },
    { name: path, data },
  ])
  await page
    .getByTestId('archive-file-input')
    .setInputFiles({ name: 'scene.zip', mimeType: 'application/zip', buffer })
  await page.getByTestId('archive-import-button').click()
  await expect(page.getByTestId('archive-import-status')).toHaveAttribute('data-state', 'success')
  await graph(page, 2, 0)
  return data
}
test('IC-003 归档全景经预览取原件，分组保留中文名称并去重', async ({ page }) => {
  const { blocked } = await open(page, 'join-panoramas')
  const data = await importViews(page)
  const panorama = page.locator('[data-node][data-kind=panorama]')
  await panorama.hover()
  const link = panorama.getByLabel('下载素材')
  await expect(link).toHaveAttribute('href', /\/media\/preview\?version=\d+&nodeId=photo0/)
  const download = page.waitForEvent('download')
  await link.click()
  expect((await readFile(await (await download).path())).equals(data)).toBe(true)
  await panorama.focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+g')
  const group = page.locator('[data-node][data-kind=group]')
  await group.press('Enter')
  await page.getByLabel('节点名称').fill('旅行记录')
  await button(page, '应用修改').click()
  await group.press('Shift+F10')
  const result = page.waitForEvent('download')
  await button(page, '下载整组').click()
  const file = await result
  expect(file.suggestedFilename()).toBe('旅行记录.zip')
  const zip = await readFile(await file.path())
  for (const name of ['海岸.png', '海岸 (2).png'])
    expect(await readZipEntry(zip, name, 1024 * 1024)).toEqual(new Uint8Array(data))
  expect(blocked).toEqual([])
})

test('IC-003 历史在切号和撤权后不可恢复，重开不继承', async ({ page }) => {
  const { blocked, user, origin, ctx } = await open(page, 'join-actor')
  const other = await createActiveAccount(ctx, 'switch-png@example.test', '切号')
  const source = await picture(page)
  await source.press('Shift+F10')
  await button(page, '新建授权副本').click()
  await store(page)
  await graph(page, 2, 1)
  await login(page, origin, other.cookie)
  await button(page, '撤销').click()
  await expect(page.getByTestId('board-status')).toContainText('无法恢复历史')
  await graph(page, 2, 1)
  await login(page, origin, user.headers.Cookie)
  await button(page, '撤销').click()
  await graph(page, 1, 0)
  await revokeEntitlement(ctx, user.headers.Cookie, user.workspace, 'ic')
  await button(page, '重做').click()
  await expect(page.getByTestId('board-status')).toContainText('无法恢复历史')
  await graph(page, 1, 0)
  expect(blocked).toEqual([])
})
test('IC-003 旧稿同时有本地旧图和归档新图时统一按归档，空键沿用本地', async ({ page }) => {
  const { blocked, user } = await open(page, 'join-old')
  const data = await importViews(page)
  const panorama = page.locator('[data-node][data-kind=panorama]')
  const href = await panorama.getByLabel('下载素材').getAttribute('href')
  const id = href!.split('/canvases/')[1]!.split('/')[0]!
  const document = await read(user, id)
  const local = await page.evaluate(() => {
    const c = window.document.createElement('canvas')
    c.width = 9
    c.height = 5
    return c.toDataURL()
  })
  document.nodes[0]!.metadata.dataUrl = local
  const second = document.nodes[1]!
  second.metadata = { storageKey: '', dataUrl: local, mimeType: 'image/png' }
  const update = await fetch(user.base + '/' + id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ document, expectedVersion: 1 }),
  })
  expect(update.status).toBe(200)
  await page.goto(page.url().split('?')[0] + '?workspaceId=' + user.workspace + '&canvasId=' + id)
  await graph(page, 2, 0)
  await expect(page.getByTestId('board-node').last().locator('img')).toHaveJSProperty('naturalWidth', 9)
  await expect(panorama.getByLabel('下载素材')).toHaveAttribute('href', /media\/preview\?version=2/)
  await panorama.hover()
  const download = page.waitForEvent('download')
  await panorama.getByLabel('下载素材').click()
  expect((await readFile(await (await download).path())).equals(data)).toBe(true)
  expect(blocked).toEqual([])
})
test('IC-003 已写入但响应丢失只回读一次，切图授权副本不替换旧节点', async ({ page }) => {
  const { user, doc, blocked } = await open(page, 'join-drop')
  const types = writes(page)
  await picture(page)
  await tool(page, '切图')
  await button(page, '确认切图').click()
  await graph(page, 5, 4)
  const piece = page.getByTestId('board-node').last()
  const id = await piece.getAttribute('data-node')
  const old = await piece.locator('img').getAttribute('src')
  await piece.press('Shift+F10')
  await button(page, '新建授权副本').click()
  let reads = 0
  page.on('request', (r) => {
    if (r.method() === 'GET' && r.url().endsWith('/canvases/' + doc.id)) reads++
  })
  await page.route('**/media/png?*', async (route) => {
    const res = await route.fetch({ maxRetries: 0 })
    expect(res.status()).toBe(200)
    await route.abort('failed')
  })
  await button(page, '保存画布并追加原件').click()
  await graph(page, 6, 5)
  expect(types).toEqual(['image/png'])
  expect(reads).toBe(1)
  const snapshot = await read(user, doc.id)
  expect(snapshot.nodes[4]!.metadata.dataUrl === old).toBe(true)
  expect(snapshot.edges.at(-1)!.fromNodeId).toBe(id)
  await button(page, '撤销').click()
  await graph(page, 5, 4)
  await button(page, '撤销').click()
  await graph(page, 1, 0)
  await save(page)
  await graph(page, 1, 0)
  expect((await read(user, doc.id)).media).toHaveLength(0)
  expect(blocked).toEqual([])
})
async function rejectWrongProject(page: Page, project: string) {
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('图片授权项目').selectOption(project)
  await panel.getByLabel('模型档案').selectOption('local-vision')
  const response = page.waitForResponse((r) => r.url().endsWith('/projects/' + project + '/models/vision'))
  await button(page, '提交生成').click()
  const status = (await response).status()
  console.log('ungranted project', status)
  expect(status).toBe(403)
}
test('IC-003 复制其他画布的版本字段不能借用原画布的授权', async ({ page }) => {
  const { blocked, user, doc, ctx, group, origin } = await open(page, 'join-spoof')
  const target = await createNamedProject(ctx, group, '未授权')
  const source = await picture(page)
  await source.press('Shift+F10')
  await button(page, '新建授权副本').click()
  await store(page)
  await graph(page, 2, 1)
  const document = await read(user, doc.id)
  const other = await createCanvas(ctx, group, { name: '另一张画布', document })
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + user.workspace + '&canvasId=' + other.id)
  await graph(page, 2, 1)
  const requests = observePosts(page, '/references')
  await page.getByTestId('board-node').last().press('Shift+F10')
  await button(page, '授权给项目').click()
  await page.getByLabel('目标项目').selectOption(target.id)
  await button(page, '确认授权').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('原件')
  expect(requests).toHaveLength(0)
  expect(blocked).toEqual([])
})
test('IC-003 追加前切号拒绝写稿，过期画布不覆盖另一个版本', async ({ page }) => {
  const { user, doc, ctx, origin, blocked } = await open(page, 'join-version')
  const other = await createActiveAccount(ctx, 'join-other@example.test', '另一账号')
  const source = await picture(page)
  const types = writes(page)
  await source.press('Shift+F10')
  await button(page, '新建授权副本').click()
  await login(page, origin, other.cookie)
  const submit = button(page, '保存画布并追加原件')
  await submit.click()
  const alert = page.getByRole('dialog').getByRole('alert')
  await expect(alert).toContainText('写入权限')
  await login(page, origin, user.headers.Cookie)
  const current = await read(user, doc.id)
  expect(current.nodes).toHaveLength(0)
  current.viewport.x = 933
  const url = user.base + '/' + doc.id + '/document'
  const result = await fetch(url, {
    headers: user.headers,
    method: 'PUT',
    body: JSON.stringify({ expectedVersion: 1, document: current }),
  })
  expect(result.status).toBe(200)
  const response = page.waitForResponse((r) => r.url().endsWith('/document'))
  await submit.click()
  expect((await response).status()).toBe(412)
  await expect(submit).toBeEnabled()
  await button(page, '取消').click()
  await graph(page, 1, 0)
  await expect(page.getByTestId('board-save')).toBeEnabled()
  expect((await read(user, doc.id)).viewport.x).toBe(933)
  expect(types).toEqual([])
  expect(blocked).toEqual([])
})
test('IC-003 本地图手动授权副本与项目授权分开', async ({ page }) => {
  const { user, doc, blocked, ctx, group, sim } = await open(page, 'join-copy')
  test.setTimeout(90000)
  const project = await createNamedProject(ctx, group, '测试项目')
  const other = await createNamedProject(ctx, group, '未授权项目')
  await page.reload()
  const types = writes(page)
  const source = await picture(page)
  await source.press('Shift+F10')
  await page.screenshot({ path: test.info().outputPath('menu.png') })
  await button(page, '新建授权副本').click()
  expect(types).toEqual([])
  await store(page)
  await graph(page, 2, 1)
  const copy = page.getByTestId('board-node').last()
  await copy.press('Shift+F10')
  await button(page, '授权给项目').click()
  const confirm = button(page, '确认授权')
  await expect(confirm).toBeDisabled()
  await page.getByLabel('目标项目').selectOption(project.id)
  await confirm.click()
  await expect(page.getByTestId('board-status')).toContainText('已授权')
  const saved = await read(user, doc.id)
  expect(saved.nodes[0]!.metadata.assetReference).toBeUndefined()
  expect(saved.nodes[1]!.metadata.assetReference).toBeTruthy()
  expect(types).toEqual(['image/png'])
  await copy.press('Shift+F10')
  await button(page, '反推提示词').click()
  await graph(page, 4, 3)
  const id = await page.getByTestId('board-node').last().getAttribute('data-node')
  await save(page)
  await graph(page, 4, 3)
  await expect(button(page, '撤销')).toBeDisabled()
  seedLProfile(sim, group.namespace, {
    profileKey: 'local-vision',
    modelId: 'joined-model',
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  await startBoard(true)
  await page.reload()
  await graph(page, 4, 3)
  await button(page, '节点工具').click()
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption(id!)
  await rejectWrongProject(page, other.id)
  const calls = observePosts(page, '/models/vision')
  await panel.getByLabel('图片授权项目').selectOption(project.id)
  await panel.getByLabel('模型档案').selectOption('local-vision')
  expect(modelRequests(sim).length).toBe(0)
  await button(page, '提交生成').click()
  await expect(panel).toContainText('synthetic:joined-model:v1')
  const ref = saved.nodes[1]!.metadata.assetReference as Record<string, string>
  expect(calls[0]?.references).toEqual([{ assetId: ref.assetId, versionId: ref.versionId }])
  await button(page, '查询原单').click()
  await expect(button(page, '保存为相连节点')).toBeEnabled()
  await panel.screenshot({ path: test.info().outputPath('vision.png') })
  expect(modelRequests(sim).length).toBe(1)
  expect(blocked).toEqual([])
})

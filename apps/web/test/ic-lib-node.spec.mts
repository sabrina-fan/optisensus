import { readFile } from 'node:fs/promises'
import { buildPngScripts } from './business-ic-png-html-support.mts'
import { expect, test } from '@playwright/test'
import { project } from './business-ic-canvas-offline.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import {
  canvasesPath,
  doubleSubmit,
  openWorkspace,
  registerArchiveSuite,
} from './support/ui-ic-canvas-archive-fixture.mts'
import { asRecord } from '../lib/canvas-archive-wire.ts'

const fixture = registerArchiveSuite({
  readThroughPlatform: true,
  email: 'node-library@example.test',
  accountName: '画布编辑者',
  workspaceName: '合成分镜',
  canvasCount: 1,
  canvasName: () => '目标画布',
})
const content = '远处列车进站，镜头平移至窗边。'
async function source(title = '开场旁白') {
  const { services, workspaceId, account } = fixture()
  const document = {
    ...project.document,
    nodes: [
      {
        id: 'intro',
        title,
        type: 'text',
        position: { x: 160, y: 170 },
        width: 280,
        height: 170,
        ports: [],
        metadata: { content, text: '旧文案' },
      },
    ],
  }
  const response = await permissionApiRequest(services.apiBase, canvasesPath(workspaceId), {
    method: 'POST',
    cookie: account.cookie,
    body: { name: '来源画布', document },
  })
  expect(response.status, response.text).toBe(201)
  const id = asRecord(response.body.canvas)?.id
  if (typeof id !== 'string') throw Error('缺画布编号')
  return id
}

test('IC-LIB-NODE 独立 HTML 同键重放只产生一份，读回来源版本和正文', async ({ page }, info) => {
  const { services, workspaceId, account } = fixture()
  const base = services.webBase
  const canvasId = await source('独立页旁白')
  for (const [path, body] of await buildPngScripts())
    await page.route(base + path, (r) => r.fulfill({ contentType: 'text/javascript', body }))
  const url = base + '/ic-lib-node.html'
  const body = await readFile(new URL('./support/ic-lib-node.html', import.meta.url), 'utf8')
  await page.route(url, (r) => r.fulfill({ contentType: 'text/html', body }))
  await page.goto(
    url +
      '#' +
      encodeURIComponent(
        JSON.stringify({
          workspaceId,
          canvasId,
          nodeId: 'intro',
          expectedVersion: 1,
          requestId: crypto.randomUUID(),
        }),
      ),
  )
  for (let i = 0; i < 2; i++) {
    const response = page.waitForResponse('**/canvas-library/*/nodes/intro', { timeout: 10000 })
    await page.getByRole('button', { name: '存素材' }).click()
    expect((await response).ok()).toBeTruthy()
    await expect(page.locator('output')).toContainText('cae_')
  }
  const listed = await permissionApiRequest(
    services.apiBase,
    canvasesPath(workspaceId).replace('/canvases', '/personal-assets'),
    { cookie: account.cookie },
  )
  expect(listed.body.entries).toMatchObject([
    { title: '独立页旁白', content, metadata: { canvasId, nodeId: 'intro', canvasVersion: 1 } },
  ])
  await page.screenshot({ path: info.outputPath('standalone.png') })
})
test('IC-LIB-NODE 存素材只取已保存节点的正文，新画布选用后仍可重开', async ({ page }, info) => {
  const state = fixture()
  const id = await source()
  await openWorkspace(page, state, state.workspaceId, id)
  await page.getByTestId('board-node').filter({ hasText: '开场旁白' }).click()
  const save = page.getByRole('button', { name: '存素材', exact: true })
  await expect(save).toBeEnabled()
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/canvas-library/')) requests.push(req.method())
  })
  await doubleSubmit(save)
  await expect(page.getByTestId('board-status')).toContainText('已存入我的素材')
  expect(requests).toEqual(['POST'])
  await page.screenshot({ path: info.outputPath('library.png') })
  await openWorkspace(page, state, state.workspaceId, state.canvases[0]!.id)
  await page.getByRole('button', { name: '创作工具', exact: true }).click()
  await page.getByRole('button', { name: '我的素材', exact: true }).click()
  const item = page.getByTestId('personal-asset-item').filter({ hasText: '开场旁白' })
  await expect(item).toHaveCount(1)
  await item.getByTestId('personal-asset-insert').click()
  const saved = page.waitForResponse('**/canvases/*/document')
  await page.getByTestId('board-save').click()
  expect((await saved).status()).toBe(200)
  await page.reload()
  await expect(page.getByTestId('board-node')).toContainText(content)
})

import { buildWebPersonalInsertPackage } from './support/personal-assets-web-fixtures.mts'

async function mediaBoards() {
  const state = fixture()
  const {
    services,
    workspaceId,
    account: { cookie },
  } = state
  const root = canvasesPath(workspaceId)
  const api = (path: string, body: unknown, method = 'POST') =>
    permissionApiRequest(services.apiBase, path, { method, cookie, body })
  const { archive } = await buildWebPersonalInsertPackage()
  const uploaded = await api(root.replace(/canvases$/u, 'personal-assets/import'), {
    fileName: '样片.zip',
    contentBase64: archive.toString('base64'),
  })
  expect(uploaded.status, uploaded.text).toBe(201)
  const entries = (uploaded.body.entries as { id: string; kind: string }[]).filter((e) => e.kind !== 'text')
  expect(entries).toHaveLength(3)
  const create = async (name: string) => {
    const response = await api(root, { name })
    expect(response.status, response.text).toBe(201)
    return (response.body.canvas as { id: string }).id
  }
  const original = await create('合成样片')
  const target = await create('留存版本')
  const nodes = entries.map(({ kind }, i) => ({
    id: kind,
    type: kind,
    title: '镜头 ' + (i + 1),
    position: { x: 95 + i * 300, y: 190 },
    width: 270,
    height: 216,
    ports: [],
    metadata: {},
  }))
  const insert = async (canvas: string, ids: string[]) => {
    const saved = await api(
      root + '/' + canvas + '/document',
      {
        expectedVersion: 1,
        document: { ...project.document, nodes },
        imports: nodes.map((n, i) => ({ entryId: ids[i], nodeId: n.id, requestId: crypto.randomUUID() })),
      },
      'PUT',
    )
    expect(saved.status, saved.text).toBe(200)
    return (
      saved.body.canvas as { document: { nodes: { metadata: { assetReference: { versionId: string } } }[] } }
    ).document.nodes.map((n) => n.metadata.assetReference.versionId)
  }
  return { state, workspaceId, root, api, entries, original, target, nodes, insert }
}

test('IC-LIB-NODE 图片音视频从节点入库，原画布删除后目标画布可播放', async ({ page }, info) => {
  const { state, workspaceId, root, api, entries, original, target, nodes, insert } = await mediaBoards()
  const versions = await insert(
    original,
    entries.map((e) => e.id),
  )
  await openWorkspace(page, state, workspaceId, original)
  const ids: string[] = []
  for (const [index, node] of nodes.entries()) {
    await page.getByTestId('board-node').filter({ hasText: node.title }).locator('strong').click()
    const saved = page.waitForResponse('**/canvas-library/*/nodes/' + node.id)
    await page.getByRole('button', { name: '存素材', exact: true }).click()
    const response = await saved
    expect(response.status(), await response.text()).toBe(201)
    const receipt = (await response.json()) as { version: string; entryId: string }
    expect(receipt.version).toBe(versions[index])
    ids.push(receipt.entryId)
  }
  expect(await insert(target, ids)).toEqual(versions)
  const removed = await api(root + '/' + original, { expectedVersion: 2 }, 'DELETE')
  expect(removed.status, removed.text).toBe(200)
  await openWorkspace(page, state, workspaceId, target)
  await page.reload()
  await expect(page.getByTestId('board-node')).toHaveCount(3)
  await page.waitForFunction(
    () =>
      Array.from(
        document.querySelectorAll(
          '[data-testid=board-node] img, [data-testid=board-node] audio, [data-testid=board-node] video',
        ),
      ).filter((e) =>
        e instanceof HTMLImageElement
          ? e.naturalWidth > 0
          : e instanceof HTMLMediaElement && e.readyState >= 2,
      ).length === 3,
    undefined,
    { timeout: 15000 },
  )
  for (const kind of ['audio', 'video']) {
    const media = page.getByTestId('board-node').locator(kind)
    await media.evaluate(async (e: HTMLMediaElement) => {
      e.muted = true
      await e.play()
    })
    await expect.poll(() => media.evaluate((e: HTMLMediaElement) => e.currentTime)).toBeGreaterThan(0)
  }
  await page.screenshot({ path: info.outputPath('reopen.png') })
})

test('IC-LIB-NODE 文件导入先保存，入库回执丢失后同键恢复', async ({ page }, info) => {
  const state = fixture()
  const {
    services,
    workspaceId,
    account: { cookie },
  } = state
  const root = canvasesPath(workspaceId)
  const created = await permissionApiRequest(services.apiBase, root, {
    method: 'POST',
    cookie,
    body: { name: '拍摄日记' },
  })
  const id = (created.body.canvas as { id: string }).id
  await openWorkspace(page, state, workspaceId, id)
  const { pngBytes } = await buildWebPersonalInsertPackage()
  const pick = page.waitForEvent('filechooser', { timeout: 10000 })
  await page.getByRole('button', { name: /导入素材$/u }).click()
  await (await pick).setFiles({ name: '封面.png', mimeType: 'image/png', buffer: pngBytes })
  const node = page.getByTestId('board-node').filter({ hasText: '封面.png' })
  await node.locator('strong').click()
  const save = page.getByRole('button', { name: '存素材', exact: true })
  await save.click()
  await expect(page.getByTestId('board-status')).toContainText('请先完成编辑')
  const put = page.waitForResponse('**/canvases/*/document')
  await page.getByTestId('board-save').click()
  const response = await put
  expect(response.status(), await response.text()).toBe(200)
  const metadata = (
    (await response.json()) as {
      canvas: {
        document: { nodes: [{ metadata: { dataUrl?: string; assetReference: { versionId: string } } }] }
      }
    }
  ).canvas.document.nodes[0].metadata
  expect(metadata.dataUrl).toBeUndefined()
  expect(metadata.assetReference.versionId).toBeTruthy()
  await page.reload()
  await node.locator('strong').click()
  const keys: string[] = []
  await page.route('**/canvas-library/*/nodes/*', async (route) => {
    keys.push((route.request().postDataJSON() as { requestId: string }).requestId)
    const result = await route.fetch()
    expect(result.status()).toBe(201)
    if (keys.length === 1) return route.fulfill({ status: 502, json: { code: 'RETRY', message: '请重试' } })
    return route.fulfill({ response: result })
  })
  await save.click()
  await expect(page.getByTestId('board-status')).toContainText('请重试')
  await save.click()
  await expect(page.getByTestId('board-status')).toContainText('已存入我的素材')
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  const listed = await permissionApiRequest(services.apiBase, root.replace(/canvases$/u, 'personal-assets'), {
    cookie,
  })
  const matches = (listed.body.entries as { title: string }[]).filter((e) => e.title === '封面.png')
  expect(matches).toMatchObject([{ assetVersionId: metadata.assetReference.versionId }])
  await page.screenshot({ path: info.outputPath('retry.png') })
})

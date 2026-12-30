import { expect, test, type Page } from '@playwright/test'
import { build } from 'vite'
import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
import { buildIcScripts } from './business-ic-history-voice-static.mts'
import { createNode } from '../app/ic-001/canvas/board-model.ts'
import { nodeRequest } from '../lib/ic/canvas/canvas-node-request.ts'
import { create } from './support/ic-005-services.mts'
import { read, save } from './support/ic-002-board-tools.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  blockLocal,
  setupVideoRuntime,
  IC008_ASSETS,
  IC008_MODELS,
  type VideoRuntime,
} from './support/ic-008-video-runtime.mts'

test('IC-R0111 视频编辑节点不得误投普通视频生成', () => {
  const plan = { kind: 'video', prompt: '仅修改第二秒', references: [], inputs: [] }
  expect(() =>
    nodeRequest(
      plan,
      { videoEdit: { storageKey: 'video:original' } },
      { profileKey: 'plain', modelId: 'plain', configVersion: 1 },
    ),
  ).toThrow(/视频编辑/u)
})

async function setup(runtime: VideoRuntime) {
  const { workspaceId, services, ownerEmail, owner } = runtime
  const user = {
    workspace: workspaceId,
    email: ownerEmail,
    base: services.apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases',
    headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
  }
  const c = await create(user, '编辑原片', false)
  const source = createNode('video', { x: 90, y: 160 })
  source.title = '海边原片'
  const { assetId, versionId } = IC008_ASSETS.cuts
  source.metadata = {
    assetReference: { assetId, versionId },
    prompt: '傍晚',
    generationInvocationId: 'old-job',
    status: 'success',
    seconds: '6',
  }
  const r = await fetch(user.base + '/' + c.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ expectedVersion: c.version, document: { ...c.document, nodes: [source] } }),
  })
  expect(r.status).toBe(200)
  return { id: c.id, source, user }
}
type Scene = Awaited<ReturnType<typeof setup>>
async function inspect(scene: Scene, prompt: string) {
  const doc = await read(scene.user, scene.id)
  expect(doc.nodes[0]).toEqual(scene.source)
  const child = doc.nodes.at(-1)!
  expect(child.title).toBe('海边原片 编辑')
  expect(child.metadata).toMatchObject({
    assetReference: scene.source.metadata.assetReference,
    seconds: '6',
    prompt,
    videoEdit: { sourceNodeId: scene.source.id },
  })
  expect(child.metadata).not.toHaveProperty('generationInvocationId')
  expect(doc.edges).toContainEqual(
    expect.objectContaining({ fromNodeId: scene.source.id, toNodeId: child.id }),
  )
  return child.id
}
async function html(page: Page, webBase: string, scene: Scene) {
  for (const [path, body] of await buildIcScripts())
    await page.route(webBase + path, (r) => r.fulfill({ contentType: 'text/javascript', body }))
  const built = await build({
    logLevel: 'error',
    configFile: false,
    envDir: false,
    publicDir: false,
    build: {
      write: false,
      lib: { entry: resolve(root, 'apps/web/app/ic-001/canvas/video-edit.ts'), formats: ['es'] },
    },
  })
  for (const bundle of [built].flat()) {
    if (!('output' in bundle)) continue
    for (const item of bundle.output)
      if (item.type === 'chunk')
        await page.route(webBase + '/' + (item.isEntry ? 'edit.js' : item.fileName), (r) =>
          r.fulfill({ body: item.code, contentType: 'text/javascript' }),
        )
  }
  await page.route(webBase + '/edit.html', (r) =>
    r.fulfill({ path: resolve(root, 'apps/web/test/support/ic-node-config.edit.html') }),
  )
  await page.goto(webBase + '/edit.html#' + scene.user.workspace + '/' + scene.id)
  await page.getByRole('button', { name: '编辑视频' }).click()
  await expect(page.locator('output')).toContainText('海边原片 编辑')
  await inspect(scene, '编辑视频 1 中的内容')
  await page.locator('main').screenshot({ path: resolve(root, '.cache/config/edit-html.png') })
}
test.use({ actionTimeout: 7500, viewport: { width: 1440, height: 960 } })
test('IC-R0111 保留源视频，选中相连的新节点编辑，保存重开后普通档案禁止派单', async ({ page }) => {
  const runtime = await setupVideoRuntime()
  try {
    const scene = await setup(runtime)
    const { webBase, blocked } = runtime.services
    await blockLocal(page, runtime)
    await loginBrowserAccount(page, webBase, runtime.ownerEmail)
    const posts: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/models/generate')) posts.push(r.url())
    })
    await html(page, webBase, scene)
    await page.goto(webBase + '/ic-001/canvas?workspaceId=' + runtime.workspaceId + '&canvasId=' + scene.id)
    await page
      .locator('[data-node="' + scene.source.id + '"]')
      .first()
      .click({ button: 'right' })
    await page.getByRole('button', { name: '编辑视频', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '节点属性' })
    await expect(dialog.getByLabel('节点名称')).toHaveValue('海边原片 编辑')
    await dialog.getByLabel('创作要求').fill('仅修改第二秒')
    await page.screenshot({ path: resolve(root, '.cache/config/edit-react.png') })
    await dialog.getByRole('button', { name: '应用修改' }).click()
    await expect(page.getByTestId('board-node')).toHaveCount(3)
    await save(page)
    const id = await inspect(scene, '仅修改第二秒')
    await page.getByRole('button', { name: '节点工具', exact: true }).click()
    const panel = page.getByTestId('canvas-node-generation')
    await panel.getByLabel('生成节点').selectOption(id)
    await panel.getByLabel('模型档案').selectOption(IC008_MODELS.full)
    await panel.getByLabel('归档项目').selectOption(runtime.projectId)
    await expect(panel).toContainText('视频编辑')
    await expect(panel.getByRole('button', { name: '提交生成' })).toBeDisabled()
    expect(posts).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})

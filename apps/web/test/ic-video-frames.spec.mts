import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { root } from './support/identity-fixtures.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  blockLocal,
  IC008_ASSETS,
  IC008_MODELS,
  setupVideoRuntime,
  submitInvocationsOf,
  type VideoRuntime,
} from './support/ic-008-video-runtime.mts'
import { create } from './support/ic-005-services.mts'
import { read } from './support/ic-002-board-tools.mts'
import { connect, createNode } from '../app/ic-001/canvas/board-model.ts'
import { buildIcScripts } from './business-ic-history-voice-static.mts'

async function fixture(runtime: VideoRuntime) {
  const { workspaceId, owner, ownerEmail, services } = runtime
  const user = {
    workspace: workspaceId,
    email: ownerEmail,
    base: services.apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases',
    headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
  }
  const c = await create(user, '山海之间', false)
  const clip = createNode('config', { x: 640, y: 0 })
  clip.metadata = { generationMode: 'video', composerContent: '从海边推向山顶' }
  const pictures = [IC008_ASSETS.grid, IC008_ASSETS.tail].map(({ assetId, versionId }, i) => ({
    ...createNode('image', { x: i * 300, y: 0 }),
    id: i ? 'peak' : 'sea',
    title: i ? '山顶' : '海边',
    metadata: { assetReference: { assetId, versionId } },
  }))
  const nodes = [...pictures, clip]
  const edges = pictures.map((n) => connect({ nodes, edges: [] }, n.id, clip.id, 'out'))
  const reply = await fetch(user.base + '/' + c.id + '/document', {
    method: 'PUT',
    headers: user.headers,
    body: JSON.stringify({ expectedVersion: c.version, document: { ...c.document, nodes, edges } }),
  })
  expect(reply.status).toBe(200)
  return { id: c.id, clip: clip.id, user, version: c.version + 1 }
}
type Scene = Awaited<ReturnType<typeof fixture>>

async function htmlFrames(page: Page, runtime: VideoRuntime, scene: Scene) {
  const { webBase } = runtime.services
  for (const [path, body] of await buildIcScripts())
    await page.route(webBase + path, (route) => route.fulfill({ contentType: 'text/javascript', body }))
  await page.route(webBase + '/frames.html', (route) =>
    route.fulfill({ path: resolve(root, 'apps/web/test/support/ic-node-config.frames.html') }),
  )
  await page.goto(webBase + '/frames.html#' + [runtime.workspaceId, scene.id, IC008_MODELS.full].join('/'))
  const start = page.getByLabel('首帧')
  const end = page.getByLabel('尾帧')
  const save = page.getByRole('button')
  await expect(save).toBeEnabled()
  await start.selectOption('peak')
  await save.click()
  await expect(page.locator('output')).toContainText('版本 ' + (scene.version + 1))
  const first = (await read(scene.user, scene.id)).nodes.find((n) => n.id === scene.clip)
  expect(first?.metadata.firstFrameNodeId).toBe('peak')
  expect(first?.metadata).not.toHaveProperty('lastFrameNodeId')
  await end.selectOption('sea')
  await save.click()
  await expect(page.locator('output')).toContainText('版本 ' + (scene.version + 2))
  await page.reload()
  await expect(start).toHaveValue('peak')
  await expect(end).toHaveValue('sea')
  await page.locator('main').screenshot({ path: resolve(root, '.cache/config/frames-html.png') })
}

async function choose(page: Page, scene: Scene, runtime: VideoRuntime) {
  await page.getByRole('button', { name: '节点工具', exact: true }).click()
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption(scene.clip)
  await panel.getByLabel('模型档案').selectOption(IC008_MODELS.full)
  await panel.getByLabel('归档项目').selectOption(runtime.projectId)
  return panel
}

test.use({ actionTimeout: 10000, viewport: { width: 1440, height: 1000 } })
test('IC-VIDEO-FRAMES 两端同一画布从单帧到双帧、反向交换，重开按角色提交，每种组合只受理一次', async ({
  page,
}) => {
  const runtime = await setupVideoRuntime()
  try {
    const { modelSimulator, webBase } = runtime.services
    const scene = await fixture(runtime)
    await blockLocal(page, runtime)
    await loginBrowserAccount(page, webBase, runtime.ownerEmail)
    const before = modelSimulator.operations.length
    await htmlFrames(page, runtime, scene)
    await page.goto(webBase + '/ic-001/canvas?workspaceId=' + runtime.workspaceId + '&canvasId=' + scene.id)
    const panel = await choose(page, scene, runtime)
    const start = panel.getByLabel('首帧', { exact: true })
    const end = panel.getByLabel('尾帧', { exact: true })
    await expect(start).toHaveValue('peak')
    await expect(end).toHaveValue('sea')
    await expect(start.locator('option[value="sea"]')).toBeDisabled()
    await end.selectOption('')
    await start.selectOption('sea')
    await end.selectOption('peak')
    await panel.getByRole('button', { name: '保存首尾帧' }).click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v' + (scene.version + 3))
    await page.reload()
    await choose(page, scene, runtime)
    await expect(start).toHaveValue('sea')
    await expect(end).toHaveValue('peak')
    await panel.getByLabel('模型档案').scrollIntoViewIfNeeded()
    await panel.screenshot({ path: resolve(root, '.cache/config/frames-react.png') })
    const sent = await generate(page, runtime, before)
    expect(sent?.body).toMatchObject({
      parameters: { prompt: '从海边推向山顶' },
      input: {
        generation: {
          kind: 'video',
          references: [
            { role: 'first_frame', sample: { assetVersionId: 'pv_ic_grid' } },
            { role: 'last_frame', sample: { assetVersionId: 'pv_ic_tail' } },
          ],
        },
      },
    })
    await singleFrame(page, runtime, scene)
    expect(runtime.services.blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})

async function singleFrame(page: Page, runtime: VideoRuntime, scene: Scene) {
  const sim = runtime.services.modelSimulator
  const before = sim.operations.length
  const panel = page.getByTestId('canvas-node-generation')
  await expect(page.getByTestId('canvas-version')).toHaveText('v' + (scene.version + 4))
  await expect(panel.getByLabel('生成节点')).toHaveValue(scene.clip)
  await panel.getByLabel('尾帧', { exact: true }).selectOption('')
  await panel.getByRole('button', { name: '保存首尾帧' }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v' + (scene.version + 5))
  await page.reload()
  await choose(page, scene, runtime)
  await expect(panel.getByLabel('首帧', { exact: true })).toHaveValue('sea')
  await expect(panel.getByLabel('尾帧', { exact: true })).toHaveValue('')
  const request = await generate(page, runtime, before)
  expect(request?.body).toMatchObject({
    input: {
      generation: {
        kind: 'video',
        references: [{ role: 'first_frame', sample: { assetVersionId: 'pv_ic_grid' } }],
      },
    },
  })
}

async function generate(page: Page, runtime: VideoRuntime, before: number) {
  const sim = runtime.services.modelSimulator
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(page.getByTestId('video-cost-confirm')).toContainText(IC008_MODELS.full)
  expect(submitInvocationsOf(sim, before)).toHaveLength(0)
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(panel).toContainText('succeeded')
  expect(submitInvocationsOf(sim, before)).toHaveLength(1)
  return sim.requests.findLast((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
}

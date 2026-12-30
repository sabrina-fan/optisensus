import {
  barrier,
  checkCleared,
  checkCopiedFrames,
  checkFrameOutput,
} from './support/ic-008-canvas-frames.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { test, expect, type Page } from '@playwright/test'
import {
  blockLocal,
  captureIc008Screenshot,
  IC008_ASSETS,
  IC008_MODELS,
  setupVideoRuntime,
  submitInvocationsOf,
  type VideoRuntime,
} from './support/ic-008-video-runtime.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'

let runtime: VideoRuntime
test.beforeAll(async () => {
  runtime = await setupVideoRuntime()
  seedLProfile(runtime.services.modelSimulator, runtime.namespace, {
    purpose: 'video.generate',
    profileKey: 'one-frame',
    modelId: 'synthetic-frame',
    capabilities: ['video.generate', 'media.generate'],
    parameters: { prompt: { type: 'string', required: true } },
    generation: {
      kinds: ['video'],
      referenceRoles: ['first_frame', 'last_frame'],
      maxCount: 1,
      maxReferences: 1,
      aspectRatios: [],
      resolutions: [],
      workflows: [],
    },
  })
})
test.afterAll(async () => {
  if (!runtime) return
  await runtime.close()
  expect(runtime.services.blocked).toEqual([])
})

function sample() {
  const node = (id: string, type: string, metadata: Record<string, unknown>, x: number) => ({
    id,
    title: id === 'lake' ? '湖面' : id === 'moon' ? '月亮' : id,
    type,
    metadata,
    position: { x, y: 0 },
    width: 230,
    height: 160,
  })
  const image = (id: string, asset: typeof IC008_ASSETS.grid | typeof IC008_ASSETS.tail, x: number) =>
    node(id, 'image', { assetReference: { assetId: asset.assetId, versionId: asset.versionId } }, x)
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    showImageInfo: true,
    nodes: [
      image('lake', IC008_ASSETS.grid, 0),
      image('moon', IC008_ASSETS.tail, 260),
      image('other', IC008_ASSETS.grid, 520),
      node('clip', 'config', { generationMode: 'video', composerContent: '从湖面摇到月亮' }, 800),
    ],
    edges: ['lake', 'moon'].map((fromNodeId, i) => ({
      id: 'edge' + i,
      fromNodeId,
      toNodeId: 'clip',
      referenceOrder: 1 - i,
    })),
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

async function create(document = sample()) {
  const { services, workspaceId, owner } = runtime
  const res = await fetch(
    services.apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases',
    {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '首尾帧验证', document }),
      signal: AbortSignal.timeout(10000),
    },
  )
  expect(res.status).toBe(201)
  return ((await res.json()) as { canvas: { id: string } }).canvas.id
}

async function open(page: Page, id: string, viewer = false) {
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, runtime.services.webBase, viewer ? runtime.viewerEmail : runtime.ownerEmail)
  await page.goto(
    runtime.services.webBase + '/ic-001/canvas?workspaceId=' + runtime.workspaceId + '&canvasId=' + id,
  )
}

async function pick(page: Page) {
  await page.getByRole('button', { name: '节点工具', exact: true }).click()
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption('clip')
  await panel.getByLabel('模型档案').selectOption(IC008_MODELS.full)
  await panel.getByLabel('归档项目').selectOption(runtime.projectId)
  return {
    panel,
    first: panel.getByLabel('首帧', { exact: true }),
    last: panel.getByLabel('尾帧', { exact: true }),
    save: panel.getByRole('button', { name: '保存首尾帧' }),
    submit: panel.getByRole('button', { name: '提交生成' }),
  }
}

test('IC-003/008 已连图片按顺序可选，保存、刷新、取消均不派单', async ({ page }) => {
  await open(page, await create())
  const sim = runtime.services.modelSimulator
  const before = sim.operations.length
  const { panel, first, last, save, submit } = await pick(page)
  await panel.getByLabel('模型档案').scrollIntoViewIfNeeded()
  await captureIc008Screenshot(page, 'after-selection.png')
  await expect(first).toBeVisible()
  expect(
    await first.locator('option').evaluateAll((items) => items.map((item) => item.getAttribute('value'))),
  ).toEqual(['', 'moon', 'lake'])
  await first.selectOption('lake')
  await expect(last.locator('option[value="lake"]')).toBeDisabled()
  await last.selectOption('moon')
  await expect(submit).toBeDisabled()
  await first.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await captureIc008Screenshot(page, 'frames.png')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().endsWith('/document')) writes.push(r.url())
  })
  await save.evaluate((b: HTMLButtonElement) => {
    b.click()
    b.click()
  })
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  expect(writes).toHaveLength(1)
  await page.reload()
  await pick(page)
  await expect(first).toHaveValue('lake')
  await expect(last).toHaveValue('moon')
  await last.selectOption('')
  await first.selectOption('')
  await save.click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v3')
  await page.reload()
  await pick(page)
  await expect(first).toHaveValue('')
  await expect(last).toHaveValue('')
  await checkCleared(page)
  expect(submitInvocationsOf(sim, before)).toHaveLength(0)
})

function traffic(page: Page) {
  const before = runtime.services.modelSimulator.operations.length
  const orders = () => submitInvocationsOf(runtime.services.modelSimulator, before)
  const bodies: unknown[] = [],
    writes: unknown[] = [],
    reads: unknown[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.endsWith('/document') && r.method() === 'PUT') writes.push(r.postDataJSON())
    if (/\/models\/generate(?:\/video\/quote|\/preflight)?$/u.test(path)) bodies.push(r.postDataJSON())
    if (path.endsWith('/video/collect')) reads.push(r.postDataJSON())
  })
  return { orders, bodies, writes, reads }
}

test('IC-003/008 普通视频首尾帧按角色顺序核价、预检、发送，重开只查原单', async ({ page }) => {
  const doc = sample()
  const node = doc.nodes.at(-1)!
  node.type = 'video'
  node.metadata = {
    prompt: '从湖面摇到月亮',
    generateAudio: false,
    firstFrameNodeId: 'moon',
    lastFrameNodeId: 'lake',
  }
  await open(page, await create(doc))
  const { orders, bodies, reads } = traffic(page)
  const { first, last, save, panel, submit } = await pick(page)
  await expect(first).toHaveValue('moon')
  await expect(last).toHaveValue('lake')
  await last.selectOption('')
  await first.selectOption('lake')
  await last.selectOption('moon')
  await save.click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await page.reload()
  await pick(page)
  await expect(first).toHaveValue('lake')
  await expect(last).toHaveValue('moon')
  await submit.click()
  await expect(page.getByTestId('video-cost-confirm')).toContainText('video-ic')
  expect(orders()).toHaveLength(0)
  const result = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/models/generate'),
  )
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(panel).toContainText('succeeded')
  expect(orders()).toHaveLength(1)
  expect(bodies).toHaveLength(3)
  await checkFrameOutput(runtime, await result)
  const { grid, tail } = IC008_ASSETS
  for (const body of bodies)
    expect(body).toMatchObject({
      kind: 'video',
      purpose: 'media.generate',
      profileKey: IC008_MODELS.full,
      references: [
        { role: 'first_frame', assetId: grid.assetId, versionId: grid.versionId },
        { role: 'last_frame', assetId: tail.assetId, versionId: tail.versionId },
      ],
    })
  await page.reload()
  await pick(page)
  await submit.click()
  await expect(panel).toContainText('succeeded')
  expect(reads).toHaveLength(1)
  expect(orders()).toHaveLength(1)
  expect(bodies).toHaveLength(3)
})

test('IC-003/008 未授权帧角色不显示，撤权拒绝保存，未改变画布', async ({ page }) => {
  await open(page, await create())
  const { orders, bodies, writes } = traffic(page)
  const { first, last, panel, save } = await pick(page)
  const model = panel.getByLabel('模型档案')
  await model.selectOption('happywan')
  await expect(first).toHaveCount(0)
  await expect(last).toHaveCount(0)
  await model.selectOption(IC008_MODELS.limited)
  await expect(last).toHaveCount(0)
  await first.selectOption('lake')
  await panel.getByRole('button', { name: '放弃更改' }).click()
  await expect(first).toHaveValue('')
  await model.selectOption(IC008_MODELS.full)
  await first.selectOption('lake')
  const sim = runtime.services.modelSimulator
  sim.setAuthorization(runtime.namespace, IC008_MODELS.full, 'revoked', null)
  try {
    await save.click()
    await expect(panel.getByRole('alert')).toContainText('授权')
    await expect(page.getByTestId('canvas-version')).toHaveText('v1')
    expect(writes).toEqual([])
    expect(bodies).toEqual([])
    expect(orders()).toHaveLength(0)
  } finally {
    sim.setAuthorization(runtime.namespace, IC008_MODELS.full, 'active', null)
  }
})

test('IC-003/008 断连后拒绝旧版写入，重开禁止生成，可清除失效帧', async ({ page }) => {
  const doc = sample()
  const target = doc.nodes.at(-1)!
  target.metadata.firstFrameNodeId = 'lake'
  const id = await create(doc)
  await open(page, id)
  const { orders, bodies } = traffic(page)
  const { panel, first, last, save, submit } = await pick(page)
  await last.selectOption('moon')
  doc.edges = doc.edges.filter((edge) => edge.fromNodeId !== 'lake')
  const { services, workspaceId, owner } = runtime
  const res = await fetch(
    services.apiBase +
      '/v1/workbench/workspaces/' +
      workspaceId +
      '/workbenches/ic/canvases/' +
      id +
      '/document',
    {
      method: 'PUT',
      headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedVersion: 1, document: doc }),
      signal: AbortSignal.timeout(10000),
    },
  )
  expect(res.ok).toBeTruthy()
  await save.click()
  await expect(panel.getByRole('alert')).toContainText('画布已变更')
  await page.reload()
  await pick(page)
  await expect(panel.getByRole('alert')).toContainText('首尾帧已断开')
  await expect(submit).toBeDisabled()
  await expect(first.locator('option[value="lake"]')).toBeDisabled()
  await panel.getByRole('button', { name: '清除首尾帧' }).click()
  await save.click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v3')
  await page.reload()
  await pick(page)
  await expect(first).toHaveValue('')
  await expect(last).toHaveValue('')
  await expect(submit).toBeEnabled()
  expect(bodies).toEqual([])
  expect(orders()).toHaveLength(0)
})

test('IC-003/008 只读用户不能设置首尾帧或生成', async ({ page }) => {
  await open(page, await create(), true)
  const { orders, bodies, writes } = traffic(page)
  await page.getByRole('button', { name: '节点工具', exact: true }).click()
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption('clip')
  await expect(panel.getByLabel('模型档案')).toBeDisabled()
  await expect(panel.getByRole('button', { name: '保存首尾帧' })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '提交生成' })).toBeDisabled()
  expect(orders()).toHaveLength(0)
  expect(bodies).toEqual([])
  expect(writes).toEqual([])
})

test('IC-003/008 专用视频按单帧上限选择，超限旧配置可以清除', async ({ page }) => {
  const doc = sample()
  const target = doc.nodes.at(-1)!
  target.metadata.firstFrameNodeId = 'lake'
  target.metadata.lastFrameNodeId = 'moon'
  await open(page, await create(doc))
  const { orders, bodies } = traffic(page)
  const { first, last, panel, submit, save } = await pick(page)
  await panel.getByLabel('模型档案').selectOption('one-frame')
  await expect(panel.getByRole('alert')).toContainText('上限')
  await expect(submit).toBeDisabled()
  await last.selectOption('')
  await expect(first).toHaveValue('lake')
  await expect(last).toBeDisabled()
  await save.click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await page.reload()
  await pick(page)
  await panel.getByLabel('模型档案').selectOption('one-frame')
  await expect(first).toHaveValue('lake')
  await expect(last).toHaveValue('')
  await expect(submit).toBeEnabled()
  expect(orders()).toHaveLength(0)
  expect(bodies).toEqual([])
})

test('IC-003/008 复核授权期间离开节点，不让迟到的保存覆盖画布', async ({ page }) => {
  await open(page, await create())
  const { writes, bodies } = traffic(page)
  const { first, save, panel } = await pick(page)
  await first.selectOption('lake')
  const waiting = barrier(),
    release = barrier()
  await page.route(
    (url) =>
      url.origin === new URL(runtime.services.webBase).origin &&
      url.href.endsWith('/models/capabilities?generation=video'),
    async (route) => {
      const response = await route.fetch({ maxRedirects: 0, timeout: 10000 })
      waiting.resolve()
      await release.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const resumed = page.waitForResponse((r) => r.url().endsWith('/models/capabilities?generation=video'))
  await save.click()
  await waiting.promise
  try {
    await panel.getByLabel('生成节点').selectOption('')
    await expect(first).toHaveCount(0)
  } finally {
    release.resolve()
  }
  await resumed
  await page.waitForLoadState('networkidle')
  await panel.getByLabel('生成节点').selectOption('clip')
  await panel.getByLabel('模型档案').selectOption(IC008_MODELS.full)
  await expect(first).toHaveValue('')
  expect(writes).toEqual([])
  expect(bodies).toEqual([])
})

test('IC-003/008 旧稿编辑首尾帧后复制整组，撤销重做、保存重开与 ZIP 保持独立引用', async ({ page }) => {
  const doc = sample()
  doc.nodes = doc.nodes.filter((n) => n.id !== 'other')
  doc.nodes.forEach((n, i) => {
    n.position = { x: 130 + i * 245, y: 120 }
  })
  const target = doc.nodes.at(-1)!
  target.metadata.firstFrameNodeId = ''
  target.metadata.lastFrameNodeId = 'lake'
  await open(page, await create(doc))
  const { orders, bodies } = traffic(page)
  const { first, last, save } = await pick(page)
  await expect(first).toHaveValue('')
  await expect(last).toHaveValue('lake')
  await last.selectOption('moon')
  await first.selectOption('lake')
  await save.click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await page.reload()
  await checkCopiedFrames(page)
  expect(orders()).toHaveLength(0)
  expect(bodies).toEqual([])
})

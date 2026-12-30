import { checkBatchGuards, checkImageOrders, checkRejectedPart } from './support/qa-icwire-count.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { chromium, expect, type Locator, type Page } from '@playwright/test'
import { videoBudget, videoPrice } from '../../api/test/support/ic-video-price.mts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginImageUser } from './support/ic-007-image-flow.mts'
import {
  IC007_REFS,
  setupImageCreationRuntime,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'

const document = {
  viewport: { x: 0, y: 0, k: 1 },
  backgroundMode: 'dots',
  showImageInfo: true,
  nodes: [
    ...['image', 'text', 'video'].map((id) => ({
      id,
      title: id,
      type: 'config',
      position: { x: 0, y: 0 },
      width: 240,
      height: 120,
      metadata: { generationMode: id, composerContent: '山谷🌙', ...(id === 'image' ? { count: 2 } : {}) },
    })),
    {
      id: 'original',
      title: '合成画稿',
      type: 'image',
      position: { x: 0, y: 0 },
      width: 240,
      height: 180,
      ports: [{ id: 'out', direction: 'output', mediaType: 'image' }],
      metadata: {
        assetReference: { assetId: IC007_REFS.a.assetId, versionId: IC007_REFS.a.versionId },
        size: '4:3',
      },
    },
  ],
  edges: [],
  media: [],
  chatSessions: [],
  activeChatId: null,
  agentConfig: null,
  autoTitlePending: false,
  sidePanel: { open: true, width: 280 },
  agentPanel: { open: false, width: 390 },
}

test('IC-003 连线生成按工作空间分通道，改词重载只查原单', { timeout: 180000 }, async (t) => {
  const runtime = await setupImageCreationRuntime()
  t.after(() => runtime.close())
  const save = await seedNodes(runtime)
  const { webBase } = runtime.services
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 1024 } })
  const blocked: string[] = []
  await blockExternal(page, webBase, blocked)
  await loginImageUser(page, runtime)
  await page.goto(webBase + '/ic-001/canvas')
  const bodies = await imageOrder(page, runtime, save)
  await textOrders(page, runtime)
  await mediaOrders(page, runtime, bodies)
  assert.deepEqual(blocked, [])
})

test('IC-003 无配置旧单新增系统词后仍按旧指纹查询', { timeout: 180000 }, async (t) => {
  const runtime = await setupImageCreationRuntime()
  t.after(() => runtime.close())
  seedCanvasImageProfile(runtime)
  await createCanvas(runtime)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 1024 } })
  const blocked: string[] = []
  await blockExternal(page, runtime.services.webBase, blocked)
  await loginImageUser(page, runtime)
  await page.goto(runtime.services.webBase + '/ic-001/canvas')
  const submissions: unknown[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/models/generate'))
      submissions.push(request.postDataJSON())
  })
  const panel = page.getByTestId('canvas-node-generation')
  await selectCanvasImage(panel, runtime.projectId)
  await expect(panel).toContainText('山谷🌙')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel).toContainText('succeeded')
  expect(submissions[0]).toMatchObject({ parameters: { prompt: '山谷🌙' }, count: 2 })
  await writeWorkspacePrompts(runtime, '新增')
  await page.reload()
  await selectCanvasImage(panel, runtime.projectId)
  await expect(panel).toContainText('山谷🌙')
  await expect(panel).not.toContainText('新增')
  await panel.screenshot({ path: resolve(root, '.cache/qa71/node-no-config-old.png') })
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel).toContainText('succeeded')
  assert.equal(submissions.length, 1)
  assert.equal(runtime.services.modelSimulator.operations.filter((o) => o.kind === 'submit').length, 1)
  expect(
    runtime.services.modelSimulator.requests.findLast(
      (r) => r.path.endsWith('/invocations') && r.method === 'POST',
    )?.body,
  ).toMatchObject({ parameters: { prompt: '山谷🌙' } })
  assert.deepEqual(blocked, [])
})

async function selectCanvasImage(panel: Locator, projectId: string) {
  await panel.getByLabel('生成节点').selectOption('image')
  await panel.getByLabel('模型档案').selectOption('ic-image')
  await panel.getByLabel('归档项目').selectOption(projectId)
}

async function createCanvas(runtime: ImageCreationRuntime) {
  const base =
    runtime.services.apiBase + '/v1/workbench/workspaces/' + runtime.workspaceId + '/workbenches/ic'
  const reply = await fetch(base + '/canvases', {
    method: 'POST',
    headers: { Cookie: runtime.owner.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '无配置旧单样例', document }),
  })
  assert.equal(reply.status, 201, await reply.text())
}

async function writeWorkspacePrompts(runtime: ImageCreationRuntime, image: string) {
  const base =
    runtime.services.apiBase + '/v1/workbench/workspaces/' + runtime.workspaceId + '/workbenches/ic'
  const reply = await fetch(base + '/models/system-prompts', {
    method: 'PUT',
    headers: { Cookie: runtime.owner.cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ image, text: '', video: '', workflow: '', workflowAgent: '' }),
  })
  assert.equal(reply.status, 200)
}
async function seedNodes(runtime: ImageCreationRuntime) {
  const { services, workspaceId, owner, namespace } = runtime
  const { modelSimulator: sim, apiBase } = services
  seedCanvasImageProfile(runtime)
  seedLProfile(sim, namespace, { modelId: 'demo-text', profileKey: 'demo-text', parameters: {} })
  await configureWebModelBudget(apiBase, owner, {
    workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'demo-text',
  })
  const base = apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic'
  const headers = { Cookie: owner.cookie, 'Content-Type': 'application/json' }
  const save = promptSaver(base, headers)
  await seedVideoProfile(runtime)
  await save('  保留\n纹理  ')
  const reply = await fetch(base + '/canvases', {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: '合成样例', document }),
  })
  assert.equal(reply.status, 201, await reply.text())
  return save
}

function seedCanvasImageProfile(runtime: ImageCreationRuntime) {
  const { services, namespace } = runtime
  seedLProfile(services.modelSimulator, namespace, {
    profileKey: 'ic-image',
    modelId: 'vendor-l-ic-image-v1',
    purpose: 'media.generate',
    capabilities: [
      'generation.image',
      'generation.max_count.2',
      'generation.role.reference',
      'generation.max_references.1',
    ],
    parameters: {
      prompt: { type: 'string', required: true, minLength: 1, maxLength: 200 },
      aspectRatio: {
        type: 'enum',
        required: false,
        enum: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'],
      },
    },
    generation: {
      kinds: ['image'],
      resolutions: [],
      aspectRatios: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'],
      maxCount: 2,
      referenceRoles: ['reference'],
      maxReferences: 1,
      workflows: [],
    },
  })
}

function promptSaver(base: string, headers: Record<string, string>) {
  return async (image: string) => {
    const res = await fetch(base + '/models/system-prompts', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ image, text: '  简洁\n明了  ', video: '镜头', workflow: '', workflowAgent: '' }),
    })
    assert.equal(res.status, 200)
  }
}

async function seedVideoProfile(runtime: ImageCreationRuntime) {
  const { services, workspaceId, owner, namespace } = runtime
  const { modelSimulator: sim, apiBase } = services
  seedLProfile(sim, namespace, {
    modelId: 'demo-video',
    profileKey: 'demo-video',
    purpose: 'media.generate',
    capabilities: ['generation.video'],
    generation: {
      kinds: ['video'],
      resolutions: [],
      aspectRatios: [],
      maxCount: 1,
      referenceRoles: [],
      maxReferences: 0,
      workflows: [],
    },
    parameters: { prompt: { type: 'string', required: true } },
  })
  await configureWebModelBudget(apiBase, owner, {
    workspaceId,
    workbench: 'ic',
    operation: 'media.generate',
    model: 'demo-video',
    ...videoBudget,
  })
  videoPrice(sim, 'demo-video', true)
}
async function imageOrder(
  page: Page,
  { projectId, services }: ImageCreationRuntime,
  save: (image: string) => Promise<void>,
) {
  const panel = page.getByTestId('canvas-node-generation')
  async function selectImage() {
    await panel.getByLabel('生成节点').selectOption('image')
    await panel.getByLabel('模型档案').selectOption('ic-image')
    await panel.getByLabel('归档项目').selectOption(projectId)
  }
  await selectImage()
  const bodies: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/models\/generate(?:\/preflight)?$/u.test(r.url()))
      bodies.push(r.postDataJSON())
  })
  const submit = panel.getByRole('button', { name: '提交生成' })
  await submit.click()
  await expect(panel).toContainText('succeeded')
  const expected = '保留\n纹理\n\n山谷🌙'
  assert.deepEqual(
    bodies.map((b) => {
      const body = b as { kind: string; count: number; parameters: { prompt: string } }
      return [body.kind, body.count, body.parameters.prompt]
    }),
    [
      ['image', 2, expected],
      ['image', 2, expected],
    ],
  )
  expect(
    services.modelSimulator.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')
      ?.body,
  ).toMatchObject({
    parameters: { prompt: expected },
    input: { generation: { kind: 'image', count: 2, references: [] } },
  })
  await expect(panel).toContainText(expected)
  await expect(panel.getByLabel('提示词', { exact: true })).toHaveValue('山谷🌙')
  await panel.screenshot({ path: resolve(root, '.cache/qa71/node.png') })
  await save('新设置')
  await page.reload()
  await selectImage()
  await expect(panel).toContainText(expected)
  await submit.click()
  await expect(panel).toContainText('succeeded')
  assert.equal(bodies.length, 2)
  expect(
    services.modelSimulator.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')
      ?.body,
  ).toMatchObject({ parameters: { prompt: expected } })
  return bodies
}
async function textOrders(page: Page, { services, namespace }: ImageCreationRuntime) {
  const sim = services.modelSimulator
  const panel = page.getByTestId('canvas-node-generation')
  const submit = panel.getByRole('button', { name: '提交生成' })
  await panel.getByLabel('生成节点').selectOption('text')
  await panel.getByLabel('模型档案').selectOption('demo-text')
  await submit.click()
  await expect(panel).toContainText('succeeded')
  await panel.screenshot({ path: resolve(root, '.cache/qa71/text.png') })
  const submits = sim.operations.filter((o) => o.kind === 'submit')
  assert.deepEqual(
    submits.map((o) => o.configVersion),
    [1, 1],
  )
  const messages = [
    { role: 'system', content: '简洁\n明了' },
    { role: 'user', content: '山谷🌙' },
  ]
  assert.ok(sim.requests.some((r) => JSON.stringify(r.body)?.includes(JSON.stringify(messages))))
  await panel.getByLabel('系统提示词').fill('  只写标题 ')
  await panel.getByLabel('提示词', { exact: true }).fill('另写一段')
  await submit.click()
  await expect(panel).toContainText('succeeded')
  expect(
    sim.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')?.body,
  ).toMatchObject({
    input: {
      messages: [
        { role: 'system', content: '简洁\n明了' },
        { role: 'user', content: expect.stringContaining('另写一段') },
      ],
    },
  })
  assert.ok(
    !JSON.stringify(sim.requests.findLast((r) => r.path.endsWith('/invocations'))?.body).includes('只写标题'),
  )
  sim.setAuthorization(namespace, 'demo-text', 'revoked', null)
  await panel.getByRole('button', { name: '查询原单' }).click()
  await expect(panel.getByRole('alert')).toContainText('授权')
  assert.equal(sim.operations.filter((o) => o.kind === 'submit').length, 3)
}
async function mediaOrders(page: Page, { services, projectId }: ImageCreationRuntime, bodies: unknown[]) {
  const sim = services.modelSimulator
  const panel = page.getByTestId('canvas-node-generation')
  const submit = panel.getByRole('button', { name: '提交生成' })
  await panel.getByLabel('生成节点').selectOption('video')
  await panel.getByLabel('模型档案').selectOption('demo-video')
  await panel.getByLabel('归档项目').selectOption(projectId)
  await submit.click()
  const dialog = page.getByRole('dialog', { name: '确认视频费用' })
  await expect(dialog).toContainText('渠道报价')
  assert.equal(sim.operations.filter((o) => o.kind === 'submit').length, 3)
  await dialog.getByRole('button', { name: '确认生成' }).click()
  await expect(panel).toContainText('succeeded')
  assert.deepEqual(
    bodies.slice(2).map((b) => (b as { parameters: { prompt: string } }).parameters.prompt),
    ['镜头\n\n山谷🌙', '镜头\n\n山谷🌙'],
  )
  expect(
    sim.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')?.body,
  ).toMatchObject({
    parameters: { prompt: '镜头\n\n山谷🌙' },
    input: { generation: { kind: 'video', count: 1, references: [] } },
  })
  const angle = page.getByTestId('canvas-image-edit')
  await angle.getByLabel('图片节点').selectOption('original')
  await angle.getByLabel('图片项目').selectOption(projectId)
  await angle.getByLabel('编辑模型').selectOption('ic-image')
  await angle.getByRole('button', { name: '改视角' }).click()
  const preview = await angle.locator('p').filter({ hasText: '基于参考图' }).innerText()
  assert.match(preview, /^新设置\n\n基于参考图/u)
  await angle.screenshot({ path: resolve(root, '.cache/qa71/angle.png') })
  await angle.getByRole('button', { name: '确认改视角' }).click()
  await expect(angle).toContainText('已回写')
  expect(
    sim.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')?.body,
  ).toMatchObject({
    parameters: { prompt: preview },
    input: {
      generation: {
        aspectRatio: '4:3',
        count: 1,
        references: [
          {
            role: 'reference',
            sample: {
              assetVersionId: IC007_REFS.a.versionId,
              digest: IC007_REFS.a.digest,
              mediaType: 'image/png',
            },
          },
        ],
      },
    },
  })
}

test('IC-003 连线图片 11 和 15 张逐笔确认，16 张拦截，刷新只查旧单', { timeout: 180000 }, async (t) => {
  const runtime = await setupImageCreationRuntime()
  t.after(() => runtime.close())
  seedCanvasImageProfile(runtime)
  await createCanvas(runtime)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const blocked: string[] = []
  await blockExternal(page, runtime.services.webBase, blocked)
  await loginImageUser(page, runtime)
  await page.goto(runtime.services.webBase + '/ic-001/canvas')
  const panel = page.getByTestId('canvas-node-generation')
  await selectCanvasImage(panel, runtime.projectId)
  await checkImageOrders(page, panel, () => selectCanvasImage(panel, runtime.projectId))
  await checkRejectedPart(page, panel, () => selectCanvasImage(panel, runtime.projectId))
  await checkBatchGuards(page, panel, runtime)
  assert.deepEqual(blocked, [])
})

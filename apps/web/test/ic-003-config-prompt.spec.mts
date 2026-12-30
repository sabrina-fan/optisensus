import { expect, test, type Page } from '@playwright/test'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { copyMetadata, settingsCopy } from '../app/ic-001/canvas/board-copy.ts'
import { createNode } from '../app/ic-001/canvas/board-model.ts'
import { nodeDraft, planNode } from '../app/ic-001/canvas/canvas-node-plan.ts'
import { button, graph, picture, read, save } from './support/ic-002-board-tools.mts'
import { create } from './support/ic-005-services.mts'
import { setupImageCreationRuntime, type ImageCreationRuntime } from './support/ic-007-image-runtime.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { canvasBase } from '../../api/test/support/canvas-assistant-http.mts'
import { canvasDocumentOf } from '../../api/test/support/depth-http-fixture-data.mts'
import { modelRequests } from '../../api/test/support/script-video-http-model-helpers.mts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { login, withAssistant, observePosts, type Harness } from './support/qa-ica-browser.mts'

test.use({ actionTimeout: 7000, viewport: { width: 1440, height: 960 } })

test('IC-003 复制配置重映射两份引用，旧稿及清空不回退', () => {
  const config = createNode('config', { x: 0, y: 0 })
  const ids = new Map([['a', 'b']])
  const prompt = '写@[node:a]和@[node:a]、@[node:lost]'
  const mapped = '写@[node:b]和@[node:b]、@[node:lost]'
  config.metadata = { prompt }
  expect(nodeDraft(config)).toBe(prompt)
  expect(copyMetadata(config, ids)).toEqual({ prompt: mapped })
  config.metadata = { composerContent: prompt, prompt: '过期' }
  expect(copyMetadata(config, ids)).toEqual({ composerContent: mapped, prompt: mapped })
  expect(settingsCopy(config).metadata).toEqual({
    status: 'idle',
    prompt: '写和、',
    composerContent: '写和、',
  })
  expect(config.metadata.prompt).toBe('过期')
  config.metadata.composerContent = ''
  expect(nodeDraft(config)).toBe('')
  expect(copyMetadata(config, ids)).toEqual({ composerContent: '', prompt: '' })
  expect(() => planNode({ nodes: [config], edges: [] }, config.id)).toThrow(/填写提示词/u)
  config.metadata = { composerContent: prompt }
  expect(copyMetadata(config, ids)).toEqual({ composerContent: mapped })
})

async function setup(page: Page, runtime: ImageCreationRuntime) {
  const { services, owner, workspaceId, namespace } = runtime
  const { webBase, apiBase, modelSimulator } = services
  seedLProfile(modelSimulator, namespace, { modelId: 'demo-text', profileKey: 'demo-text', parameters: {} })
  await configureWebModelBudget(apiBase, owner, {
    workspaceId,
    workbench: 'ic',
    operation: 'text.generate',
    model: 'demo-text',
  })
  const user = {
    workspace: workspaceId,
    email: owner.email,
    base: apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases',
    headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
  }
  const doc = await create(user, '双入口', false)
  const blocked: string[] = []
  await blockExternal(page, webBase, blocked)
  await login(page, webBase, owner.cookie)
  await page.goto(webBase + '/ic-001/canvas?workspaceId=' + workspaceId + '&canvasId=' + doc.id)
  await expect(page.getByTestId('board')).toBeVisible()
  const source = await picture(page)
  await source.click({ button: 'right' })
  await button(page, '反推提示词').click()
  await graph(page, 3, 2)
  await save(page)
  await graph(page, 3, 2)
  return { blocked, load: () => read(user, doc.id) }
}
async function inspect(page: Page) {
  await page.getByTestId('board-node').last().press('Shift+F10')
  await button(page, '节点属性').press('Enter')
  return page.getByRole('dialog', { name: '节点属性' }).getByLabel('创作要求')
}
async function panelFor(page: Page, id: string) {
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption(id)
  return panel
}

test('IC-003 反推配置两入口互改、重开、断连和原单只查', async ({ page }) => {
  const runtime = await setupImageCreationRuntime()
  try {
    const { blocked, load } = await setup(page, runtime)
    const { nodes } = await load()
    const config = nodes[2]!
    const initial = '参考图片：@[node:' + nodes[0]!.id + ']\n任务说明：@[node:' + nodes[1]!.id + ']'
    const input = await inspect(page)
    await expect(input).toHaveValue(initial)
    const edited = '  属性改写\n' + initial
    await input.fill(edited)
    await button(page, '应用修改').click()
    await save(page)
    const panel = await panelFor(page, config.id)
    const draft = panel.locator('#node-draft')
    await expect(draft).toHaveValue(edited)
    expect((await load()).nodes[2]!.metadata).toMatchObject({ prompt: edited, composerContent: edited })
    await draft.fill('@[node:lost]')
    await expect(panel).toContainText('引用已断开')
    await expect(button(page, '提交生成')).toBeDisabled()
    const final = '再写一段\n@[node:' + nodes[1]!.id + ']'
    await draft.fill(final)
    await button(page, '保存节点提示词').click()
    await expect(page.getByTestId('canvas-version')).toHaveText('v4')
    await page.reload()
    await expect(await inspect(page)).toHaveValue(final)
    await page
      .getByRole('dialog', { name: '节点属性' })
      .screenshot({ path: test.info().outputPath('inspector.png') })
    await page.keyboard.press('Escape')
    expect((await load()).nodes[2]!.metadata).toMatchObject({ prompt: final, composerContent: final })
    await submitOnce(page, runtime, config.id, String(nodes[1]!.metadata.content))
    await copyAndClear(page, load)
    expect(runtime.services.modelSimulator.operations.filter((o) => o.kind === 'submit')).toHaveLength(1)
    const requests = runtime.services.modelSimulator.requests.filter(
      (r) => r.path.endsWith('/invocations') && r.method === 'POST',
    )
    expect(requests).toHaveLength(1)
    expect(blocked).toEqual([])
  } finally {
    await runtime.close()
  }
})

async function submitOnce(page: Page, runtime: ImageCreationRuntime, id: string, original: string) {
  const sim = runtime.services.modelSimulator
  const submits = () => sim.operations.filter((o) => o.kind === 'submit')
  const panel = await panelFor(page, id)
  await expect(button(page, '保存节点提示词')).toBeDisabled()
  await panel.getByLabel('模型档案').selectOption('demo-text')
  const submit = panel.getByRole('button', { name: '提交生成' })
  await expect(submit).toBeEnabled()
  expect(submits()).toHaveLength(0)
  await submit.dblclick()
  await expect(panel).toContainText('succeeded')
  expect(submits()).toHaveLength(1)
  expect(
    sim.requests.findLast((r) => r.path.endsWith('/invocations') && r.method === 'POST')?.body,
  ).toMatchObject({
    input: {
      messages: expect.arrayContaining([
        { role: 'user', content: '再写一段\n【文本1】\n\n【文本1】\n' + original },
      ]),
    },
  })
  await panel.screenshot({ path: test.info().outputPath('submitted.png') })
  await page.reload()
  await panelFor(page, id)
  await panel.getByLabel('模型档案').selectOption('demo-text')
  await submit.click()
  await expect(panel).toContainText('succeeded')
  sim.setAuthorization(runtime.namespace, 'demo-text', 'revoked', null)
  await panel.getByRole('button', { name: '查询原单' }).click()
  await expect(panel.getByRole('alert')).toContainText('授权')
  expect(submits()).toHaveLength(1)
}

async function copyGraph(page: Page, count: number) {
  const board = page.getByTestId('board')
  await board.press('ControlOrMeta+a')
  await expect(board.locator('[data-node][data-selected=true]')).toHaveCount(count)
  await board.evaluate((element) => {
    const clipboardData = new DataTransfer()
    for (const type of ['copy', 'paste'])
      element.dispatchEvent(new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }))
  })
  await graph(page, count * 2, 4)
  await save(page)
  await graph(page, count * 2, 4)
}

async function copyAndClear(page: Page, load: () => ReturnType<typeof read>) {
  await copyGraph(page, 3)
  const { nodes, edges } = await load()
  const copied = nodes[5]!
  const text = nodes[4]!
  const mapped = '再写一段\n@[node:' + text.id + ']'
  expect(text.id).not.toBe(nodes[1]!.id)
  expect(copied.metadata).toMatchObject({ prompt: mapped, composerContent: mapped })
  expect(edges).toContainEqual(expect.objectContaining({ fromNodeId: text.id, toNodeId: copied.id }))
  const input = await inspect(page)
  await expect(input).toHaveValue(mapped)
  await input.fill('')
  await button(page, '应用修改').click()
  await save(page)
  const panel = await panelFor(page, copied.id)
  await expect(panel.locator('#node-draft')).toHaveValue('')
  expect((await load()).nodes[5]!.metadata).toMatchObject({ prompt: '', composerContent: '' })
}

const profileKey = 'prompt-vision'
const modelId = 'synthetic-prompt-vision'
const instruction = '原素材说明：保留红色风帆。'
const linked = (image: string, text: string) => '新版·海面🌊 @[node:' + image + ']\n按@[node:' + text + ']'
function oldDocument(assetReference: { assetId: string; versionId: string }) {
  const nodes = [
    ['sea', 'image', { assetReference, mimeType: 'image/png' }],
    ['task', 'text', { content: instruction }],
    ['old', 'config', { prompt: '旧稿单字段', generationMode: 'text' }],
    ['cleared', 'config', { prompt: '已删除旧值', composerContent: '', generationMode: 'text' }],
    [
      'target',
      'config',
      { generationMode: 'text', count: 1, model: modelId, prompt: '过期·沙漠', composerContent: '当前·海岸' },
    ],
  ] as const
  const edges = ['sea', 'task'].map((id) => ({
    id: 'edge-' + id,
    fromNodeId: id,
    fromPortId: 'out',
    toNodeId: 'target',
    toPortId: 'in',
  }))
  return canvasDocumentOf({
    nodes: nodes.map(([id, type, metadata], i) => ({
      ...createNode(type, { x: 80 + 320 * (i % 3), y: 80 + 210 * Math.floor(i / 3) }),
      id,
      title: id,
      metadata,
    })),
    edges,
    media: [],
  })
}

async function archived(page: Page, h: Harness, origin: string) {
  const sc = await h.scenario('icprompt')
  const { group, project } = sc
  const bytes = await readFile('public/ic-003/fixtures/mask-sample.png')
  const uploaded = await h.uploadMedia(sc, {
    bytes,
    fileName: 'sea.png',
    contentType: 'image/png',
    category: 'image',
  })
  const asset = { assetId: uploaded.asset.id, versionId: uploaded.version.versionId }
  seedLProfile(h.modelSimulator, group.namespace, {
    profileKey,
    modelId,
    capabilities: ['text.generate', 'vision.analyze'],
    parameters: {},
  })
  const cookie = group.account.cookie
  const path = canvasBase(group)
  const response = await h.context().client.request(path, {
    cookie,
    method: 'POST',
    body: { name: '旧稿重开', document: oldDocument(asset) },
  })
  expect(response.status).toBe(201)
  const canvas = parseCanvas(asRecord(response.body)?.canvas)
  if (!canvas) throw Error('合成稿创建失败')
  const user = {
    workspace: group.workspaceId,
    base: h.base + path,
    email: 'local@example.test',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
  }
  await login(page, origin, cookie)
  await page.goto(origin + '/ic-001/canvas?workspaceId=' + group.workspaceId + '&canvasId=' + canvas.id)
  await graph(page, 5, 2)
  return {
    asset,
    projectId: project.id,
    digest: createHash('sha256').update(bytes).digest('hex'),
    load: () => read(user, canvas.id),
  }
}

async function editAndCopy(page: Page, load: () => ReturnType<typeof read>) {
  await page.reload()
  const panel = await panelFor(page, 'old')
  const draft = panel.locator('#node-draft')
  await expect(draft).toHaveValue('旧稿单字段')
  await panelFor(page, 'cleared')
  await expect(draft).toHaveValue('')
  await panelFor(page, 'target')
  await expect(draft).toHaveValue('当前·海岸')
  const input = await inspect(page)
  await expect(input).toHaveValue('当前·海岸')
  const updated = linked('sea', 'task')
  await input.fill(updated)
  await button(page, '应用修改').click()
  await save(page)
  await graph(page, 5, 2)
  const original = await load()
  expect(original.nodes[4]!.metadata).toMatchObject({
    prompt: updated,
    composerContent: updated,
    model: modelId,
    count: 1,
  })
  await copyGraph(page, 5)
  const { nodes } = await load()
  expect(nodes.slice(0, 5)).toEqual(original.nodes)
  expect(nodes[7]!.metadata).toEqual(original.nodes[2]!.metadata)
  expect(nodes[8]!.metadata).toMatchObject({ prompt: '', composerContent: '' })
  const mapped = linked(nodes[5]!.id, nodes[6]!.id)
  const copy = nodes[9]!
  expect(copy.metadata).toEqual({ ...original.nodes[4]!.metadata, prompt: mapped, composerContent: mapped })
  await panelFor(page, copy.id)
  await expect(draft).toHaveValue(mapped)
  return { original, copy }
}

test('IC-003 双字段旧稿修改保存刷新后复制生成，核对授权图片、请求快照和回写产物', async ({ page }) => {
  await withAssistant(page, async (h, origin) => {
    const posts = observePosts(page, '/models/vision')
    const reads = observePosts(page, '/models/vision/recover')
    const ctx = await archived(page, h, origin)
    const { original, copy } = await editAndCopy(page, ctx.load)
    const panel = await panelFor(page, copy.id)
    await panel.getByLabel('图片授权项目').selectOption(ctx.projectId)
    await panel.getByLabel('模型档案').selectOption(profileKey)
    expect(posts).toHaveLength(0)
    expect(modelRequests(h.modelSimulator)).toHaveLength(0)
    await button(page, '提交生成').dblclick()
    const output = 'synthetic:' + modelId + ':v1'
    await expect(panel).toContainText(output)
    const text = '新版·海面🌊 图片1\n按【文本1】\n\n【文本1】\n' + instruction
    expect(posts).toEqual([
      {
        purpose: 'text.generate',
        profileKey,
        parameters: {},
        references: [ctx.asset],
        input: { messages: [{ role: 'user', content: text }] },
        idempotencyKey: expect.any(String),
      },
    ])
    await panel.screenshot({ path: test.info().outputPath('vision.png') })
    await page.reload()
    await panelFor(page, copy.id)
    await panel.getByLabel('图片授权项目').selectOption(ctx.projectId)
    await panel.getByLabel('模型档案').selectOption(profileKey)
    await button(page, '提交生成').click()
    await expect(panel).toContainText(output)
    await button(page, '保存为相连节点').click()
    await graph(page, 11, 5)
    await page.reload()
    await graph(page, 11, 5)
    const saved = await ctx.load()
    expect(saved.nodes.slice(0, 5)).toEqual(original.nodes)
    expect(saved.edges.slice(0, 2)).toEqual(original.edges)
    expect(saved.nodes[9]).toEqual(copy)
    expect(saved.nodes[10]!.metadata).toMatchObject({ content: output, prompt: text, status: 'success' })
    expect(saved.edges[4]).toMatchObject({ fromNodeId: copy.id, toNodeId: saved.nodes[10]!.id })
    expect(posts).toHaveLength(1)
    expect(reads).toEqual([posts[0], posts[0]])
    const request = verifyVision(h, ctx, text)
    const evidence = {
      source: original.nodes[4]!.metadata,
      copy: copy.metadata,
      result: saved.nodes[10]!.metadata,
      reference: ctx.asset,
      request,
      submissions: posts.length,
      recoveries: reads.length,
    }
    await writeFile(test.info().outputPath('request.json'), JSON.stringify(evidence, null, 2))
  })
})

function verifyVision(h: Harness, ctx: Awaited<ReturnType<typeof archived>>, text: string) {
  const submissions = h.modelSimulator.operations.filter((o) => o.kind === 'submit')
  expect(submissions).toEqual([expect.objectContaining({ modelId, configVersion: 1 })])
  const sent = modelRequests(h.modelSimulator)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toMatchObject({
    profileKey,
    purpose: 'text.generate',
    parameters: {},
    input: {
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text },
            {
              type: 'image_asset',
              sample: { assetVersionId: ctx.asset.versionId, digest: ctx.digest, mediaType: 'image/png' },
            },
          ],
        },
      ],
    },
  })

  const body = asRecord(sent[0]!.body)!
  return {
    modelId: submissions[0]!.modelId,
    configVersion: submissions[0]!.configVersion,
    profileKey: body.profileKey,
    parameters: body.parameters,
    input: body.input,
  }
}

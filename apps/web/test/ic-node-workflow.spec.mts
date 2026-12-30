import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { asRecord } from '../lib/identity-client.ts'
import { parseModelInvocation } from '../lib/model-settings-model.ts'
import { seedLProfile } from '../../api/test/support/mp-005-l-fixtures.mts'
import { buildIcScripts } from './business-ic-history-voice-static.mts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/ic-006-image-workflow-web-flow.mts'
import { startImageWorkflowWebServices } from './support/ic-006-image-workflow-web-services.mts'

test('IC-NODE-WORKFLOW 节点绑定固定工作流版本，回读同一项任务与产物', async ({ page }) => {
  const s = await startImageWorkflowWebServices()
  try {
    const { blocked, requests } = await setup(page, s)
    const task = await bindHtml(page, s)
    const submissions = () => s.simulator.operations.filter((op) => op.kind === 'submit').length
    expect(submissions()).toBe(1)
    await checkReact(page, s, task, requests)
    expect(submissions()).toBe(1)
    await recover(page, s, task)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

type Services = Awaited<ReturnType<typeof startImageWorkflowWebServices>>
async function setup(page: Page, s: Services) {
  seedLProfile(s.simulator, s.namespace, {
    profileKey: 'node-style',
    modelId: 'vendor-l-image-v1',
    purpose: 'media.generate',
    capabilities: ['generation.workflow'],
    parameters: { prompt: { type: 'string', required: true, maxLength: 120 } },
    generation: {
      kinds: ['workflow'],
      aspectRatios: [],
      resolutions: [],
      maxCount: 1,
      referenceRoles: ['reference'],
      maxReferences: 1,
      workflows: [{ key: 'ink', versions: ['v1', 'v2'] }],
    },
  })
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked)
  await login(page, s)
  for (const [url, body] of await buildIcScripts())
    await page.route(s.webBase + url, (r) => r.fulfill({ contentType: 'text/javascript', body }))
  await page.route(s.webBase + '/workflow.html', (r) =>
    r.fulfill({ path: resolve(root, 'apps/web/test/support/ic-node-workflow.html') }),
  )
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    requests.push(request.method() + ' ' + url.pathname + url.search)
  })
  return { blocked, requests }
}

async function bindHtml(page: Page, s: Services) {
  const canvas = s.missingConfigCanvas
  await page.goto(
    s.webBase + '/workflow.html#' + [s.workspaceId, canvas.canvasId, canvas.nodeId, s.projectId].join('/'),
  )
  const version = page.getByLabel('工作流版本')
  await version.selectOption({ label: '合成模型 node-style · ink v2' })
  await page.getByRole('button', { name: '保存绑定' }).click()
  await expect(page.locator('output')).toContainText('提示词')
  await page.getByLabel('节点提示词').fill('雨后竹林，水墨留白')
  await page.getByRole('button', { name: '保存绑定' }).click()
  await expect(page.locator('output')).toContainText('已绑定')
  await page.reload()
  await expect(page.getByLabel('节点提示词')).toHaveValue('雨后竹林，水墨留白')
  await expect(version.locator('option:checked')).toHaveText('合成模型 node-style · ink v2')
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/models/generate'))
  await page.getByRole('button', { name: '运行工作流' }).click()
  expect((await sent).postDataJSON()).toMatchObject({
    expectedModel: { modelId: 'vendor-l-image-v1', configVersion: 1 },
    parameters: { prompt: '雨后竹林，水墨留白' },
    workflow: { key: 'ink', version: 'v2' },
    kind: 'workflow',
  })
  await expect(page.locator('output')).toContainText('产物版本')
  await page.locator('main').screenshot({ path: resolve(root, '.cache/workflow/html.png') })
  const task = (await page.locator('output').innerText()).split('执行 ')[1]!.split('\n')[0]!
  return task
}

async function checkReact(page: Page, s: Services, task: string, requests: string[]) {
  const canvas = s.missingConfigCanvas
  await page.goto(s.webBase + '/ic-001/canvas')
  await page.getByTestId('canvas-item').filter({ hasText: canvas.canvasName }).click()
  await page.getByRole('button', { name: '节点工具', exact: true }).click()
  const stage = page.getByTestId('canvas-node-generation')
  const open = () => stage.getByLabel('生成节点').selectOption(canvas.nodeId)
  await open()
  const panel = stage.getByRole('region', { name: '节点工作流' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText(task)
  await expect(panel.getByLabel('工作流版本').locator('option:checked')).toHaveText(
    '合成模型 node-style · ink v2',
  )
  const read = page.waitForResponse((r) => r.url().includes('/models/generate/' + task))
  await panel.getByRole('button', { name: '查询原单' }).click()
  expect((await read).status()).toBe(200)
  const base = '/api/workbench/workspaces/' + s.workspaceId + '/workbenches/ic'
  const path = '/api/ic/canvas/' + s.workspaceId + '/canvases/' + canvas.canvasId
  const generate = base + '/projects/' + s.projectId + '/models/generate'
  expect(requests).toEqual(
    expect.arrayContaining([
      'GET ' + base + '/models/capabilities?purpose=media.generate',
      'GET ' + path,
      'PUT ' + path + '/document',
      'POST ' + generate + '/preflight',
      'POST ' + generate,
      'GET ' + generate + '/' + task + '?kind=workflow&count=1',
    ]),
  )
  await expect(panel).toContainText('已核对原单')

  await panel.screenshot({ path: resolve(root, '.cache/workflow/react.png') })
}

async function recover(page: Page, s: Services, task: string) {
  const canvas = s.missingConfigCanvas
  const stage = page.getByTestId('canvas-node-generation')
  const open = () => stage.getByLabel('生成节点').selectOption(canvas.nodeId)
  const panel = stage.getByRole('region', { name: '节点工作流' })
  const submissions = () => s.simulator.operations.filter((op) => op.kind === 'submit').length
  await panel.getByLabel('工作流版本').selectOption({ label: '合成模型 node-style · ink v1' })
  await panel.getByLabel('节点提示词').fill('松林初雪')
  await panel.getByRole('button', { name: '保存绑定' }).click()
  await expect(panel).toHaveCount(0)
  await open()
  await expect(panel.getByLabel('节点提示词')).toHaveValue('松林初雪')
  let lost = ''
  await page.route(
    '**/models/generate',
    async (route) => {
      const response = await route.fetch()
      const payload: unknown = await response.json()
      const invocation = parseModelInvocation(asRecord(payload)?.invocation)
      if (!invocation) throw new Error('模拟断流前未收到有效执行回执')
      lost = invocation.invocationId
      await route.abort('failed')
    },
    { times: 1 },
  )
  const next = page.waitForRequest((r) => r.url().endsWith('/models/generate'))
  await panel.getByRole('button', { name: '运行工作流' }).click()
  expect((await next).postDataJSON()).toMatchObject({
    workflow: { key: 'ink', version: 'v1' },
    expectedModel: { modelId: 'vendor-l-image-v1', configVersion: 1 },
    parameters: { prompt: '松林初雪' },
  })
  await expect(panel.getByRole('alert')).toContainText('网络异常')
  expect(submissions()).toBe(2)
  await page.reload()
  await page.getByTestId('canvas-item').filter({ hasText: canvas.canvasName }).click()
  await page.getByRole('button', { name: '节点工具', exact: true }).click()
  await open()
  await panel.getByRole('button', { name: '运行工作流' }).click()
  await expect(panel).toHaveCount(0)
  await open()
  await expect(panel).toContainText('产物版本')
  expect(lost).not.toBe('')
  await expect(panel).toContainText(lost)
  await expect(panel).not.toContainText(task)
  expect(submissions()).toBe(2)
  s.simulator.setAuthorization(s.namespace, 'node-style', 'revoked', null)
  await panel.getByRole('button', { name: '查询原单' }).click()
  await expect(panel.getByRole('alert')).toContainText('撤销')
  await panel.getByRole('button', { name: '解除绑定' }).click()
  await expect(panel).toHaveCount(0)
  await open()
  await expect(stage.locator('#node-draft')).toHaveValue('松林初雪')
  await expect(panel.getByRole('button', { name: '查询原单' })).toHaveCount(0)
  expect(submissions()).toBe(2)
}

function sampleProfile() {
  return {
    purpose: 'media.generate',
    profileKey: 'style',
    modelId: 'ink',
    configVersion: 2,
    provider: 'http',
    displayName: '水墨',
    capabilities: ['generation.workflow', 'generation.workflow.ink.v2'],
    parameters: {
      prompt: { type: 'string', required: true },
      strength: { type: 'integer', required: true, default: 4 },
    },
    generation: {
      kinds: ['workflow'],
      referenceRoles: ['reference'],
      maxReferences: 1,
      workflows: [{ key: 'ink', versions: ['v1', 'v2'] }],
    },
    authorization: { authorized: true, state: 'active', expiresAt: null },
    available: true,
    rateLimit: null,
    unavailableReason: null,
  }
}
test('IC-NODE-WORKFLOW 配置节点映射文本和固定素材，拒绝过期配置与类型错配', async () => {
  const { createNode } = await import('../app/ic-001/canvas/board-model.ts')
  const { workflowCatalog, workflowInput, workflowChoice } =
    await import('../lib/ic/canvas/node-workflow-plan.ts')
  const profile = sampleProfile()
  const choices = workflowCatalog({ status: 'ok', profiles: [profile] })
  expect(choices).toHaveLength(1)
  const choice = choices[0]!
  expect(choice.binding.version).toBe('v2')
  expect(workflowChoice(choices, { ...choice.binding, configVersion: 1 })).toBeUndefined()
  const source = createNode('text', { x: 0, y: 0 })
  source.metadata.content = '远山'
  const media = createNode('image', { x: 0, y: 200 })
  media.metadata.assetReference = { assetId: 'mountains', versionId: 'new' }
  const node = createNode('config', { x: 360, y: 0 })
  node.metadata = { prompt: '旧值', composerContent: '新值' }
  const nodes = [node, source, media]
  const edges = [source, media].map((n) => ({
    id: n.id,
    fromNodeId: n.id,
    fromPortId: 'out',
    toNodeId: node.id,
    toPortId: 'in',
  }))
  const canvas = { document: { nodes, edges } }
  expect(workflowInput(canvas, node, choice)).toMatchObject({
    parameters: { prompt: '新值', strength: 4 },
    references: [{ role: 'reference', assetId: 'mountains', versionId: 'new' }],
  })
  delete node.metadata.composerContent
  expect(workflowInput(canvas, node, choice).parameters.prompt).toBe('旧值\n\n远山')
  const mediaOnly = { ...choice, profile: { ...choice.profile, parameters: {} } }
  const visual = { document: { nodes, edges: edges.slice(1) } }
  expect(workflowInput(visual, node, mediaOnly, '')).toMatchObject({
    parameters: {},
    references: [{ role: 'reference', assetId: 'mountains', versionId: 'new' }],
  })
  expect(() => workflowInput(visual, node, mediaOnly, '竹林')).toThrow(/提示词/u)
  node.metadata.multiShot = true
  expect(() => workflowInput(canvas, node, choice)).toThrow(/高级参数/u)
  delete node.metadata.multiShot
  node.metadata.videoEdit = { sourceNodeId: media.id }
  expect(() => workflowInput(canvas, node, choice)).toThrow(/视频编辑/u)
  delete node.metadata.videoEdit
  media.type = 'audio'
  expect(() => workflowInput(canvas, node, choice)).toThrow(/素材类型/u)
})

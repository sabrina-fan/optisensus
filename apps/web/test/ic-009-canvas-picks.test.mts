import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Page } from '@playwright/test'
import type { CanvasProject } from '../lib/canvas-archive-types.ts'
import { asRecord, parseCanvas } from '../lib/canvas-archive-wire.ts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { loginImageUser } from './support/ic-007-image-flow.mts'
import {
  IC007_PROFILES,
  setupImageCreationRuntime,
  type ImageCreationRuntime,
} from './support/ic-007-image-runtime.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
} from './support/permissions-web-api.mts'

const evidence = resolve(root, '.cache/ic-009-canvas')
const prompt = '清晨的合成山景，斜光穿过薄雾'
const edited = prompt + '\n保留远处的松树'
const updated = '更新后的雪景'
const box = { position: { x: 0, y: 0 }, width: 240, height: 120 }
function api(runtime: ImageCreationRuntime, workspace = runtime.workspaceId, cookie = runtime.owner.cookie) {
  const base = '/v1/workbench/workspaces/' + workspace + '/workbenches/ic'
  return async (path: string, method = 'GET', body?: unknown) => {
    const result = await permissionApiRequest(runtime.services.apiBase, base + path, { cookie, method, body })
    assert.equal(result.status, method === 'POST' ? 201 : 200, result.text)
    return result.body
  }
}
type RequestApi = ReturnType<typeof api>
async function publish(request: RequestApi, text: string) {
  await request('/prompts/categories', 'POST', { code: 'scene', name: '场景', sourceKind: 'system' })
  const result = await request('/prompts', 'POST', {
    categoryCode: 'scene',
    title: '风景构图',
    promptText: text,
    tags: ['风景'],
  })
  const id = asRecord(result.prompt)?.id
  assert.ok(typeof id === 'string')
  return '/prompts/' + id
}
async function createCanvas(request: RequestApi, name: string) {
  const document = {
    viewport: { x: 5, y: 10, k: 1.25 },
    backgroundMode: 'dots',
    showImageInfo: true,
    nodes: [
      {
        ...box,
        id: 'picture',
        title: '画面',
        type: 'config',
        metadata: { composerContent: name, generationMode: 'image', count: 1, size: '1:1' },
      },
      {
        ...box,
        id: 'copy',
        title: '文案',
        type: 'text',
        metadata: { content: '原文', prompt: '原修改要求' },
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
  const canvas = parseCanvas((await request('/canvases', 'POST', { name, document })).canvas)
  assert.ok(canvas)
  return canvas
}
async function select(page: Page, name: string, node = 'picture') {
  await page.getByTestId('canvas-item').filter({ hasText: name }).click()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText(name)
  const form = page.getByTestId('canvas-node-generation')
  await form.getByLabel('生成节点').selectOption(node)
  return form
}
async function usePicker(page: Page, runtime: ImageCreationRuntime) {
  const form = await select(page, '第一稿')
  const choose = form.getByRole('button', { name: '从提示词库选择' })
  await expect(choose).toBeVisible()
  await form.getByLabel('模型档案').selectOption(IC007_PROFILES.standard)
  await form.getByLabel('归档项目').selectOption(runtime.projectId)
  await choose.click()
  await expect(form.getByTestId('prompt-picker')).toContainText(prompt)
  await form.getByLabel('归档项目').selectOption(runtime.otherProjectId)
  await expect(form.getByTestId('prompt-picker')).toHaveCount(0)
  await choose.click()
  await form.getByLabel('搜索提示词').fill('薄雾')
  await expect(form.getByTestId('prompt-picker')).toContainText(prompt)
  await form.screenshot({ path: resolve(evidence, 'picker.png') })
  await form.getByText('填入提示词', { exact: true }).click()
  await expect(form.locator('#node-draft')).toHaveValue(prompt)
  await form.locator('#node-draft').fill(edited)
  await expect(form.getByRole('button', { name: '提交生成' })).toBeEnabled()
  await form.getByRole('button', { name: '保存节点提示词' }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
}

async function verifyDraft(page: Page, request: RequestApi, first: CanvasProject) {
  await page.reload()
  const form = await select(page, '第一稿')
  await expect(form.locator('#node-draft')).toHaveValue(edited)
  await form.getByText('从提示词库选择', { exact: true }).click()
  await expect(form.getByTestId('prompt-picker')).toContainText(updated)
  await form.screenshot({ path: resolve(evidence, 'reopen.png') })
  await form.getByLabel('生成节点').selectOption('copy')
  await expect(form.getByTestId('prompt-picker')).toHaveCount(0)
  await expect(form.locator('#node-draft')).toHaveValue('原修改要求')
  await form.getByText('从提示词库选择', { exact: true }).click()
  await form.getByText('填入提示词', { exact: true }).click()
  await form.getByRole('button', { name: '保存节点提示词' }).click()
  await expect(page.getByTestId('canvas-version')).toHaveText('v3')
  const saved = parseCanvas((await request('/canvases/' + first.id)).canvas)
  assert.ok(saved)
  const expected = structuredClone(first.document)
  expected.nodes[0]!.metadata.composerContent = edited
  expected.nodes[1]!.metadata.prompt = updated
  assert.deepEqual(saved.document, expected)
}

async function verifySaveBoundaries(page: Page, request: RequestApi, second: CanvasProject) {
  const form = await select(page, '第二稿')
  await expect(form.locator('#node-draft')).toHaveValue('第二稿')
  assert.deepEqual(parseCanvas((await request('/canvases/' + second.id)).canvas), second)

  const draft = form.locator('#node-draft')
  const save = form.getByText('保存节点提示词', { exact: true })
  await draft.fill('仅保存到第二稿')
  await form.getByText('从提示词库选择', { exact: true }).click()
  const insert = form.getByText('填入提示词', { exact: true })
  await expect(insert).toBeEnabled()
  const path = '/canvases/' + second.id
  const target = '**' + path + '/document'
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    target,
    async (route) => {
      const response = await route.fetch({ timeout: 8000 })
      await hold
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const started = page.waitForRequest(target)
  const finished = page.waitForResponse(target)
  await save.click()
  await started
  try {
    await expect(insert).toBeDisabled()
    await expect(draft).toBeDisabled()
    await expect(form.getByText('保存中…', { exact: true })).toBeDisabled()
    await select(page, '第一稿')
  } finally {
    release()
  }
  assert.equal((await finished).status(), 200)
  const current = parseCanvas((await request(path)).canvas)
  assert.ok(current)
  assert.equal(current.document.nodes[0]?.metadata.composerContent, '仅保存到第二稿')
  await expect(draft).toHaveValue(edited)
  await select(page, '第二稿')
  await draft.fill('冲突时保留输入')
  await request(path + '/document', 'PUT', { expectedVersion: current.version, document: current.document })
  await save.click()
  await expect(form).toContainText('画布已更新')
  await expect(draft).toHaveValue('冲突时保留输入')
  await form.screenshot({ path: resolve(evidence, 'conflict.png') })
  assert.deepEqual(parseCanvas((await request(path)).canvas)?.document, current.document)
}

async function verifyViewer(viewer: Page) {
  const locked = await select(viewer, '第一稿')
  await expect(locked.locator('#node-draft')).toHaveValue(edited)
  await expect(locked.locator('#node-draft')).toBeDisabled()
  await expect(locked.getByText('从提示词库选择', { exact: true })).toBeDisabled()
  await expect(locked.getByText('保存节点提示词', { exact: true })).toBeDisabled()
  await locked.screenshot({ path: resolve(evidence, 'viewer.png') })
}

async function switchAccount(page: Page, runtime: ImageCreationRuntime) {
  const { services } = runtime
  const foreign = await createSessionAccount(services.apiBase, 'second@example.test', '隔离账号')
  const space = await createWorkspace(services.apiBase, foreign.email, '另一空间')
  await grantEntitlement(services.apiBase, foreign.cookie, space, 'ic')
  const other = api(runtime, space, foreign.cookie)
  await publish(other, '另一空间的河流')
  await createCanvas(other, '独立稿')
  await page.context().clearCookies()
  await loginImageUser(page, runtime, foreign.email)
  await page.goto(services.webBase + '/ic-001/canvas')
  const isolated = await select(page, '独立稿')
  await isolated.getByText('从提示词库选择', { exact: true }).click()
  await expect(isolated.getByTestId('prompt-picker')).toContainText('另一空间的河流')
  await expect(isolated.getByTestId('prompt-picker')).not.toContainText(updated)
  await expect(isolated.locator('#node-draft')).toHaveValue('独立稿')
  await expect(page.getByTestId('canvas-item')).toHaveCount(1)
  await isolated.screenshot({ path: resolve(evidence, 'other-account.png') })
}

test(
  'IC-009 画布节点选择正文、独立编辑保存，跨项目及只读隔离且不调用模型',
  { timeout: 130000 },
  async (t) => {
    const runtime = await setupImageCreationRuntime()
    t.after(() => runtime.close())
    const { services } = runtime
    const request = api(runtime)
    const entry = await publish(request, prompt)
    const first = await createCanvas(request, '第一稿')
    const second = await createCanvas(request, '第二稿')
    const browser = await chromium.launch({
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    })
    t.after(() => browser.close())
    const blocked: string[] = []
    const posts: string[] = []
    async function open(email: string) {
      const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 1050 } })
      page.setDefaultTimeout(7000)
      await blockExternal(page, services.webBase, blocked)
      await loginImageUser(page, runtime, email)
      page.on('request', (r) => {
        if (r.method() === 'POST' && /\/(models|speech|generations)\//u.test(r.url())) posts.push(r.url())
      })
      await page.goto(services.webBase + '/ic-001/canvas')
      return page
    }
    const page = await open(runtime.owner.email)
    await usePicker(page, runtime)
    await request(entry, 'PATCH', { expectedVersion: 1, promptText: updated })
    await verifyDraft(page, request, first)
    await verifySaveBoundaries(page, request, second)
    await verifyViewer(await open(runtime.viewer.email))
    await switchAccount(page, runtime)
    assert.deepEqual(posts, [])
    assert.equal(services.modelSimulator.operations.filter((o) => o.kind === 'submit').length, 0)
    assert.deepEqual(blocked, [])
  },
)

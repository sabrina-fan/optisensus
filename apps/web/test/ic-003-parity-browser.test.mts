import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startPreviewWebServices } from './support/preview-web-services.mts'
import { canvasEstimate } from './support/canvas-video-estimate.mts'

const layout = { position: { x: 0, y: 0 }, width: 240, height: 120 }
const document = {
  viewport: { x: 0, y: 0, k: 1 },
  backgroundMode: 'dots',
  showImageInfo: true,
  nodes: [
    {
      ...layout,
      id: 'picture',
      type: 'config',
      title: '图片',
      metadata: { generationMode: 'image', composerContent: '海边 @[node:copy]', size: '1:1', count: 2 },
    },
    {
      ...layout,
      id: 'movie',
      type: 'config',
      title: '视频',
      metadata: { generationMode: 'video', prompt: '云', seconds: '6', size: '1280x720' },
    },
    { ...layout, id: 'copy', type: 'text', title: '片尾文案', metadata: { content: '山风吹过。\n再见！' } },
    {
      ...layout,
      id: 'voice',
      type: 'config',
      title: '片尾旁白',
      metadata: {
        generationMode: 'audio',
        prompt: '你好。',
        audioVoice: 'authorized-voice-b',
        audioSpeed: '0.75',
      },
    },
  ],
  edges: [
    { id: 'ref', fromNodeId: 'copy', toNodeId: 'picture' },
    { id: 'read', fromNodeId: 'copy', toNodeId: 'voice' },
  ],
  media: [],
  chatSessions: [],
  activeChatId: null,
  agentConfig: null,
  autoTitlePending: false,
  sidePanel: { open: true, width: 280 },
  agentPanel: { open: false, width: 390 },
}
const profile = {
  purpose: 'speech.synthesize',
  profileKey: 'synthesis-default',
  modelId: 'studio',
  displayName: '离线语音',
  provider: 'simulator',
  available: true,
  unavailableReason: null,
  authorization: { authorized: true, state: 'active', expiresAt: null },
  rateLimit: null,
  parameters: {},
  capabilities: ['speech.synthesize'],
  configVersion: 1,
}
test('保存画布连线下发图像和视频，语音查单、文本写回、撤权与断链防重投', { timeout: 120000 }, async (t) => {
  const s = await startPreviewWebServices()
  t.after(() => s.close())
  const base = '/workbench/workspaces/' + s.workspaceId + '/workbenches/ic'
  const reply = await fetch(s.apiBase + '/v1' + base + '/canvases', {
    method: 'POST',
    headers: { Cookie: s.accountCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '合成样例', document }),
  })
  assert.equal(reply.status, 201, await reply.text())
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } })
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked, [])
  await page.goto(s.webBase + '/login')
  await page.getByTestId('login-email').fill(s.email)
  await page.getByTestId('login-password').fill(s.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  const calls = await offlineSpeech(page, s.webBase, base)
  await page.goto(s.webBase + '/ic-001/canvas')
  await expect(page.getByTestId('canvas-detail')).toBeVisible()
  const panel = page.getByTestId('canvas-node-generation')
  await expect(panel).toBeVisible()
  await panel.getByLabel('生成节点').selectOption('voice')
  await panel.getByLabel('模型档案').selectOption(profile.profileKey)
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel).toContainText('ver_synthetic')
  const query = page.waitForResponse(
    (r) => r.url().endsWith('/speech/syntheses/syn_demo') && r.request().method() === 'GET',
  )
  await panel.getByRole('button', { name: '查询原单' }).click()
  await query
  await expect(panel.getByRole('button', { name: '查询原单' })).toBeEnabled()
  await expect(panel).toContainText('ver_synthetic')
  expect(calls).toEqual([
    {
      idempotencyKey: expect.any(String),
      synthesis: { text: '你好。\n\n山风吹过。\n再见！', voice: 'authorized-voice-b', rate: 0.75 },
      model: { purpose: profile.purpose, profileKey: profile.profileKey, parameters: {} },
    },
  ])
  await panel.screenshot({ path: resolve(root, '.cache/node35/voice.png') })
  await checkRevoked(page, s.webBase + '/api' + base)
  assert.equal(calls.length, 1)
  await checkText(page, s.webBase + '/api' + base)
  await checkMedia(page, s.webBase + '/api' + base)
  assert.deepEqual(blocked, [])
})

async function offlineSpeech(page: Page, webBase: string, base: string) {
  const calls: unknown[] = []
  await page.route(webBase + '/api' + base + '/models/capabilities**', (route) =>
    route.fulfill({ json: { status: 'ok', profiles: [profile] } }),
  )
  await page.route(webBase + '/api' + base + '/speech/syntheses**', (route) => {
    if (route.request().method() === 'POST') calls.push(route.request().postDataJSON())
    return route.fulfill({
      status: route.request().method() === 'POST' ? 202 : 200,
      json: {
        status: 'ok',
        synthesis: {
          synthesisId: 'syn_demo',
          status: 'succeeded',
          profileKey: profile.profileKey,
          text: '你好。\n\n山风吹过。\n再见！',
          voice: 'authorized-voice-b',
          rate: 0.75,
          audio: { versionId: 'ver_synthetic', contentType: 'audio/wav', byteSize: 19200 },
        },
      },
    })
  })
  return calls
}

async function checkText(page: Page, base: string) {
  const model = {
    ...profile,
    profileKey: 'copy-editor',
    purpose: 'text.generate',
    displayName: '离线文本',
    capabilities: ['text.generate'],
  }
  await page.route(base + '/models/capabilities**', (route) =>
    route.fulfill({ json: { status: 'ok', profiles: [model] } }),
  )
  const calls: unknown[] = []
  const invocation = textReceipt(model)
  await page.route(base + '/models/invocations**', (route) => {
    if (route.request().method() === 'POST') calls.push(route.request().postDataJSON())
    return route.fulfill({ json: { status: 'ok', invocation, replayed: false } })
  })
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption('copy')
  await panel.getByLabel('模型档案').selectOption(model.profileKey)
  await panel.getByLabel('修改要求').fill('改成一句话。')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel).toContainText('山风吹过，明天再见！')
  expect(calls).toEqual([
    {
      purpose: model.purpose,
      profileKey: model.profileKey,
      parameters: {},
      idempotencyKey: expect.any(String),
      input: {
        messages: [
          {
            role: 'user',
            content: '请根据要求修改以下文本。\n\n原文：\n山风吹过。\n再见！\n\n修改要求：\n改成一句话。',
          },
        ],
      },
    },
  ])
  await panel.screenshot({ path: resolve(root, '.cache/node35/text.png') })
  await panel.getByRole('button', { name: '保存为相连节点' }).click({ timeout: 3000 })
  await expect(page.getByTestId('canvas-node-count')).toHaveText('5')
  await page.reload()
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('3')
  await panel.getByLabel('生成节点').selectOption('copy')
  await panel.getByLabel('模型档案').selectOption(model.profileKey)
  await panel.getByLabel('修改要求').fill('改成一句话。')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel).toContainText('山风吹过，明天再见！')
  await expect(panel.getByRole('button', { name: '保存为相连节点' })).toHaveCount(0)
  assert.equal(calls.length, 1)
}

function textReceipt(model: typeof profile) {
  return {
    ...model,
    invocationId: 'inv_demo',
    status: 'succeeded',
    credentialAlias: 'offline',
    parameters: {},
    inputDigest: 'a'.repeat(64),
    providerRequestId: null,
    cancelRequested: false,
    output: { text: '山风吹过，明天再见！' },
    error: null,
    usage: null,
    createdAt: '2026-12-25T00:00:00Z',
    updatedAt: '2026-12-25T00:00:00Z',
    completedAt: '2026-12-25T00:00:00Z',
  }
}

async function mediaRoutes(page: Page, base: string) {
  const requests: Record<string, unknown>[] = []
  const previous: unknown[] = []
  const quotes: unknown[] = []
  await page.route(base + '/projects/*/models/generate**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/video/orders') && request.method() === 'GET')
      return route.fulfill({ json: { status: 'ok', orders: [] } })
    assert.equal(request.method(), 'POST')
    const body = request.postDataJSON() as Record<string, unknown>
    if (path.endsWith('/video/recover')) {
      previous.push(body)
      return route.fulfill({ status: 404, json: { code: 'VIDEO_ORDER_NOT_FOUND', message: '未找到原单' } })
    }
    if (path.endsWith('/video/quote')) {
      quotes.push(body)
      return route.fulfill({ json: { status: 'ok', quote: canvasEstimate } })
    }
    if (path.endsWith('/preflight'))
      return route.fulfill({ json: { status: 'ok', preflight: { ...body, configVersion: 1 } } })
    assert.ok(path.endsWith('/models/generate'))
    requests.push(body)
    return route.fulfill({ status: 403, json: { code: 'BUDGET_INSUFFICIENT', message: '合成预算不足' } })
  })
  return { requests, previous, quotes }
}

async function checkMedia(page: Page, base: string) {
  const model = {
    ...profile,
    profileKey: 'visual',
    purpose: 'media.generate',
    displayName: '离线媒体',
    capabilities: ['generation.image', 'generation.video'],
  }
  await page.route(base + '/models/capabilities**', (r) =>
    r.fulfill({ json: { status: 'ok', profiles: [model] } }),
  )
  const { requests, previous, quotes } = await mediaRoutes(page, base)
  const panel = page.getByTestId('canvas-node-generation')
  for (const node of ['picture', 'movie']) {
    await panel.getByLabel('生成节点').selectOption(node)
    await panel.getByLabel('模型档案').selectOption(model.profileKey)
    await panel.getByLabel('归档项目').selectOption({ index: 1 })
    await panel.getByRole('button', { name: '提交生成' }).click()
    if (node === 'movie') {
      const dialog = page.getByRole('dialog', { name: '确认视频费用' })
      await expect(dialog).toContainText('管理员估价 ¥1.50')
      assert.equal(requests.length, 1)
      await dialog.getByRole('button', { name: '确认生成' }).click()
    }
    await expect(panel.getByRole('alert')).toContainText('BUDGET_INSUFFICIENT')
  }
  const common = {
    profileKey: model.profileKey,
    purpose: model.purpose,
    idempotencyKey: expect.any(String),
    references: [],
  }
  expect(requests).toEqual([
    {
      ...common,
      kind: 'image',
      parameters: { prompt: '海边 【文本1】\n\n【文本1】\n山风吹过。\n再见！' },
      count: 2,
      aspectRatio: '1:1',
    },
    {
      ...common,
      kind: 'video',
      parameters: { prompt: '云', duration: 6 },
      count: 1,
      aspectRatio: '16:9',
      resolution: '720p',
      expectedModel: { modelId: model.modelId, configVersion: model.configVersion },
      confirmation: canvasEstimate.confirmation,
    },
  ])
  const { confirmation, ...priced } = requests[1]!
  assert.equal(confirmation, canvasEstimate.confirmation)
  expect(quotes).toEqual([priced])
  expect(previous).toEqual([{ operation: model.purpose, idempotencyKey: priced.idempotencyKey }])
  await checkDisconnect(page)
  assert.equal(requests.length, 2)
}

async function checkDisconnect(page: Page) {
  const panel = page.getByTestId('canvas-node-generation')
  await panel.getByLabel('生成节点').selectOption('picture')
  await panel.getByLabel('模型档案').selectOption('visual')
  await panel.getByLabel('归档项目').selectOption({ index: 1 })
  const workspace = await page.getByTestId('canvas-archive-workbench').getAttribute('data-workspace-id')
  const id = await page.getByTestId('canvas-detail').getAttribute('data-canvas-id')
  const path = new URL('/api/ic/canvas/' + workspace + '/canvases/' + id, page.url()).href
  const { canvas } = (await (await page.request.get(path)).json()) as {
    canvas: import('../lib/canvas-archive-types.ts').CanvasProject
  }
  const updated = await page.request.put(path + '/document', {
    data: {
      expectedVersion: canvas.version,
      document: { ...canvas.document, edges: canvas.document.edges.filter((e) => e.id !== 'ref') },
    },
  })
  assert.ok(updated.ok(), await updated.text())
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel.getByRole('alert')).toContainText('画布已变更')
  await page.reload()
  await panel.getByLabel('生成节点').selectOption('picture')
  await expect(panel.getByRole('alert')).toContainText('引用已断开')
  await expect(panel.getByRole('button', { name: '提交生成' })).toBeDisabled()
  await panel.screenshot({ path: resolve(root, '.cache/node35/disconnected.png') })
}

async function checkRevoked(page: Page, base: string) {
  const panel = page.getByTestId('canvas-node-generation')
  await page.route(
    base + '/models/capabilities**',
    (route) =>
      route.fulfill({
        json: {
          status: 'ok',
          profiles: [{ ...profile, authorization: { authorized: false, state: 'revoked', expiresAt: null } }],
        },
      }),
    { times: 1 },
  )
  await panel.getByLabel('提示词').fill('权限变更后')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel.getByRole('alert')).toContainText('模型授权或版本已变化')
  await expect(panel).not.toContainText('ver_synthetic')
}

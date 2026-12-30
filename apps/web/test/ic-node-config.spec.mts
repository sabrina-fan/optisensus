import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { expect, test, type Page } from '@playwright/test'
import { nodeRequest } from '../lib/ic/canvas/canvas-node-request.ts'

import { resolve } from 'node:path'
import { buildIcScripts } from './business-ic-history-voice-static.mts'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startPreviewWebServices } from './support/preview-web-services.mts'
import { create } from './support/ic-005-services.mts'
import { read } from './support/ic-002-board-tools.mts'
import { createNode } from '../app/ic-001/canvas/board-model.ts'

const profile = { profileKey: 'voice', modelId: 'studio', configVersion: 1, parameters: {} }
const plan = { kind: 'audio', prompt: '山间清晨', inputs: [], references: [] }
test('IC-NODE-CONFIG 旧稿的参考音频不能静默降级为普通音色', () => {
  expect(() => nodeRequest(plan, { referenceAudioNodeId: 'lost' }, profile)).toThrow(/参考音频/u)
})

const speech = {
  ...profile,
  purpose: 'speech.synthesize',
  displayName: '合成旁白',
  provider: 'simulator',
  available: true,
  unavailableReason: null,
  authorization: { authorized: true, state: 'active', expiresAt: null },
  rateLimit: null,
  capabilities: ['speech.synthesize'],
  parameters: { voice: { type: 'enum', required: true, enum: ['Amber', 'Lake'], default: 'Amber' } },
}
test.use({ actionTimeout: 7000 })
test('IC-NODE-CONFIG 同源 HTML 与连线生成共用画布，切换保留编辑，保存后重开并提交', async ({ page }) => {
  const s = await startPreviewWebServices()
  try {
    const path = '/workbench/workspaces/' + s.workspaceId + '/workbenches/ic'
    const user = {
      workspace: s.workspaceId,
      email: s.email,
      base: s.apiBase + '/v1' + path + '/canvases',
      headers: { Cookie: s.accountCookie, 'Content-Type': 'application/json' },
    }
    const c = await create(user, '山间清晨', false)
    const node = createNode('config', { x: 0, y: 0 })
    node.metadata = { generationMode: 'image', prompt: '山间清晨', audioVoice: 'Amber', audioSpeed: '1' }
    const other = createNode('video', { x: 350, y: 0 })
    const saved = await fetch(user.base + '/' + c.id + '/document', {
      method: 'PUT',
      headers: user.headers,
      body: JSON.stringify({ expectedVersion: c.version, document: { ...c.document, nodes: [node, other] } }),
    })
    expect(saved.status).toBe(200)
    const blocked: string[] = []
    await blockExternal(page, s.webBase, blocked)
    await loginBrowserAccount(page, s.webBase, s.email)
    const calls = await mockSpeech(page, s.webBase + '/api' + path)
    await htmlSettings(page, s, c, user)
    await reactSettings(page, s.webBase, node.id, other.id)
    await conflictAndRetry(page, s.webBase, c.id, user, calls)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('IC-NODE-CONFIG 音频字段服从当前授权，拒绝未发布的格式与指令', () => {
  const meta = { audioFormat: 'wav', audioInstructions: '轻声' }
  expect(() => nodeRequest(plan, meta, profile)).toThrow(/格式|指令/u)
  const parameters = {
    response_format: { type: 'enum' as const, required: false, enum: ['wav'] },
    instructions: { type: 'string' as const, required: false, maxLength: 4 },
  }
  expect(nodeRequest(plan, meta, { ...profile, parameters }).model).toMatchObject({
    parameters: { response_format: 'wav', instructions: '轻声' },
  })
  expect(() => nodeRequest(plan, { ...meta, audioFormat: 'mp3' }, { ...profile, parameters })).toThrow(
    /格式/u,
  )
  expect(() =>
    nodeRequest(plan, { ...meta, audioInstructions: '过长的提示词' }, { ...profile, parameters }),
  ).toThrow(/指令/u)
  expect(
    nodeRequest(
      plan,
      { grokTtsLanguage: 'zh' },
      {
        ...profile,
        modelId: 'grok-tts',
        parameters: { language: { type: 'enum', required: false, enum: ['zh'] } },
      },
    ).model,
  ).toMatchObject({ parameters: { language: 'zh' } })
})

async function mockSpeech(page: Page, base: string) {
  const calls: unknown[] = []
  await page.route(base + '/models/capabilities**', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        profiles: [
          speech,
          {
            ...speech,
            profileKey: 'restricted',
            parameters: { voice: { ...speech.parameters.voice, enum: ['Amber'] } },
          },
        ],
      },
    }),
  )
  await page.route(base + '/speech/syntheses**', (route) => {
    if (route.request().method() === 'POST') calls.push(route.request().postDataJSON())
    return route.fulfill({
      status: 202,
      json: {
        status: 'ok',
        synthesis: {
          synthesisId: 'syn_demo',
          status: 'succeeded',
          profileKey: 'voice',
          text: '林间晚风',
          voice: 'Amber',
          rate: 1.25,
          audio: { versionId: 'av_evening', contentType: 'audio/wav', byteSize: 19200 },
        },
      },
    })
  })

  return calls
}
type User = Parameters<typeof read>[0]
async function htmlSettings(
  page: Page,
  s: Awaited<ReturnType<typeof startPreviewWebServices>>,
  c: Awaited<ReturnType<typeof create>>,
  user: User,
) {
  for (const [url, body] of await buildIcScripts())
    await page.route(s.webBase + url, (r) => r.fulfill({ contentType: 'text/javascript', body }))
  await page.route(s.webBase + '/settings.html', (r) =>
    r.fulfill({ path: resolve(root, 'apps/web/test/support/ic-node-config.html') }),
  )
  await page.goto(s.webBase + '/settings.html#' + s.workspaceId + '/' + c.id)
  await expect(page.locator('output')).toContainText('山间清晨')
  await page.getByLabel('生成模式').selectOption('audio')
  await page.getByLabel('音色').selectOption('Lake')
  await page.getByLabel('语速').fill('0.75')
  await page.getByRole('button').click()
  await expect(page.locator('output')).toContainText('版本 ' + (c.version + 2))
  expect((await read(user, c.id)).nodes[0]!.metadata).toMatchObject({
    generationMode: 'audio',
    audioVoice: 'Lake',
    audioSpeed: '0.75',
  })
  await page.locator('main').screenshot({ path: resolve(root, '.cache/config/html.png') })
}
async function reactSettings(page: Page, webBase: string, id: string, otherId: string) {
  await page.goto(webBase + '/ic-001/canvas')
  const panel = page.getByTestId('canvas-node-generation')
  const choose = panel.getByLabel('生成节点')
  await choose.selectOption(id)
  const mode = panel.getByLabel('生成模式')
  await expect(mode).toHaveValue('audio')
  await panel.getByLabel('模型档案').selectOption('voice')
  await expect(panel.getByLabel('音色')).toHaveValue('Lake')
  await expect(panel.getByLabel('语速')).toHaveValue('0.75')
  await panel.getByLabel('模型档案').selectOption('restricted')
  await expect(panel.getByRole('alert')).toContainText('音色')
  await expect(panel.getByRole('button', { name: '提交生成' })).toBeDisabled()
  await panel.getByLabel('模型档案').selectOption('voice')
  await expect(panel.getByLabel('音色')).toHaveValue('Lake')
  await panel.locator('#node-draft').fill('林间晚风')
  await panel.getByLabel('音色').selectOption('Amber')
  await panel.getByLabel('语速').fill('1.25')
  for (const kind of ['text', 'image', 'video', 'audio']) await mode.selectOption(kind)
  await choose.selectOption(otherId)
  await expect(panel.locator('#node-draft')).toHaveValue('')
  await choose.selectOption(id)
  await expect(panel.locator('#node-draft')).toHaveValue('林间晚风')
  await expect(panel.getByLabel('语速')).toHaveValue('1.25')
  await expect(panel.getByRole('button', { name: '提交生成' })).toBeDisabled()
  await expect(panel.getByRole('button', { name: '保存节点提示词' })).toBeDisabled()
}
async function conflictAndRetry(page: Page, webBase: string, canvasId: string, user: User, calls: unknown[]) {
  const panel = page.getByTestId('canvas-node-generation')
  const choose = panel.getByLabel('生成节点')
  const id = await choose.inputValue()
  await page.route(
    webBase + '/**/canvases/' + canvasId + '/document',
    (route) => route.fulfill({ status: 412, json: { message: '版本变化' } }),
    { times: 1 },
  )
  await panel.getByRole('button', { name: '保存节点设置' }).click()
  await expect(panel).toContainText('画布版本已变化')
  await expect(panel.getByLabel('语速')).toHaveValue('1.25')
  expect((await read(user, canvasId)).nodes[0]!.metadata.audioSpeed).toBe('0.75')
  await panel.getByRole('button', { name: '保存节点设置' }).click()
  await expect(panel.getByRole('button', { name: '保存节点设置' })).toBeDisabled()
  await expect(async () =>
    expect((await read(user, canvasId)).nodes[0]!.metadata).toMatchObject({
      prompt: '林间晚风',
      audioVoice: 'Amber',
      audioSpeed: '1.25',
    }),
  ).toPass({ timeout: 7000 })
  expect(calls).toEqual([])
  await page.reload()
  await choose.selectOption(id)
  await panel.getByLabel('模型档案').selectOption('voice')
  await panel.getByRole('button', { name: '提交生成' }).click()
  await expect(panel).toContainText('av_evening')
  expect(calls).toEqual([
    expect.objectContaining({ synthesis: { text: '林间晚风', voice: 'Amber', rate: 1.25 } }),
  ])
  await panel.screenshot({ path: resolve(root, '.cache/config/react.png') })
}

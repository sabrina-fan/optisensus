import { expect, type Page } from '@playwright/test'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import {
  IC008_ASSETS,
  IC008_MODELS,
  IC008_OWNER_EMAIL,
  captureIc008Screenshot,
  submitInvocationsOf,
  blockLocal,
  gotoVideoPage,
  type VideoRuntime,
} from './ic-008-video-runtime.mts'

export type GenerateBodyRecorder = {
  preflightBodies: unknown[]
  submitBodies: unknown[]
}

export type VideoInvocationBefore = {
  operationsBefore: number
  requestsBefore: number
}

export async function loginOwner(page: Page, runtime: VideoRuntime): Promise<void> {
  await blockLocal(page, runtime)
  await loginBrowserAccount(page, runtime.services.webBase, IC008_OWNER_EMAIL)
  await gotoVideoPage(page, runtime)
}

export async function selectModel(page: Page, profileKey: string): Promise<void> {
  await page.getByTestId('video-model-select').selectOption(profileKey)
  await expect(page.getByTestId('video-model-select')).toHaveValue(profileKey)
}

export async function addReference(page: Page, index: number, role: string, assetId: string): Promise<void> {
  await page.getByTestId('video-reference-add').click()
  await expect(page.getByTestId('video-reference-row')).toHaveCount(index + 1)
  await page.getByTestId('video-reference-role').nth(index).selectOption(role)
  await page.getByTestId('video-reference-asset').nth(index).selectOption(assetId)
  const row = page.getByTestId('video-reference-row').nth(index)
  await expect(row).toHaveAttribute('data-role', role)
  await expect(row).toHaveAttribute('data-asset-id', assetId)
}

export async function fillPrompt(page: Page, prompt: string): Promise<void> {
  await page.getByTestId('video-param-prompt').fill(prompt)
}

export async function openVideoEntry(page: Page, runtime: VideoRuntime): Promise<void> {
  await page.goto(`${runtime.services.webBase}/workbench/ic?workspaceId=${runtime.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  const entry = page.getByTestId('detail-ic-video-link')
  await expect(entry).toHaveText('AI 视频创作')
  await expect(entry).toHaveAttribute(
    'href',
    `/workbench/ic/projects/${runtime.projectId}/video?workspaceId=${runtime.workspaceId}`,
  )
  await entry.click()
  const videoPage = page.getByTestId('video-page')
  await expect(videoPage).toBeVisible({ timeout: 15_000 })
  await expect(videoPage).toHaveAttribute('data-workbench', 'ic')
  await expect(videoPage).toHaveAttribute('data-project-id', runtime.projectId)
  await expect(videoPage).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('video-workspace-name')).toHaveText('IC-008 视频验收空间')
  await expect(page.getByTestId('video-project-name')).toHaveText('IC-008 合成视频项目')
  await expect(page.getByTestId('video-loading')).toHaveCount(0)
  await expect(page.getByTestId('video-model-panel')).toBeVisible()
}

export async function expectFullModelCapabilities(page: Page, generateRequests: string[]): Promise<void> {
  const modelInfo = page.getByTestId('video-model-info')
  await expect(modelInfo).toContainText('video-ic')
  await expect(modelInfo).toContainText('参考角色：参考素材 / 首帧 / 尾帧 / 参考视频 / 参考音频')
  await expect(modelInfo).toContainText('参考上限：4')
  await expect(modelInfo).toContainText('数量上限：2')
  await expect(modelInfo).toContainText('比例：16:9 / 9:16')
  await expect(modelInfo).toContainText('声音参数：支持')
  for (const testId of [
    'video-param-prompt',
    'video-param-negativePrompt',
    'video-param-duration',
    'video-param-generateAudio',
    'video-aspect-ratio',
    'video-count',
  ]) {
    await expect(page.getByTestId(testId)).toBeVisible()
  }
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('请填写参数 prompt')
  expect(generateRequests).toEqual([])
}

export async function fillCapabilityForm(page: Page, prompt: string): Promise<void> {
  await fillPrompt(page, prompt)
  await page.getByTestId('video-param-negativePrompt').fill('合成禁用词')
  await page.getByTestId('video-param-duration').selectOption('6')
  await page.getByTestId('video-aspect-ratio').selectOption('9:16')
  await page.getByTestId('video-param-generateAudio').check()
  await addReference(page, 0, 'first_frame', IC008_ASSETS.grid.assetId)
}

export async function expectFirstFrameRejections(page: Page, generateRequests: string[]): Promise<void> {
  await page.getByTestId('video-reference-asset').nth(0).selectOption(IC008_ASSETS.cuts.assetId)
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('首帧需要图片素材')
  expect(generateRequests).toEqual([])
  await page.getByTestId('video-reference-asset').nth(0).selectOption(IC008_ASSETS.grid.assetId)
  await addReference(page, 1, 'first_frame', IC008_ASSETS.tail.assetId)
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('首帧只能选择一个参考素材')
  expect(generateRequests).toEqual([])
}

export async function expectLimitedModelRejection(page: Page, generateRequests: string[]): Promise<void> {
  await selectModel(page, IC008_MODELS.limited)
  await expect(page.getByTestId('video-model-info')).toContainText('参考上限：1')
  await expect(page.getByTestId('video-model-info')).toContainText('数量上限：1')
  await expect(page.getByTestId('video-model-info')).toContainText('比例：16:9')
  await fillPrompt(page, '合成受限模型镜头')
  await addReference(page, 0, 'first_frame', IC008_ASSETS.cuts.assetId)
  const limitedRole = page.getByTestId('video-reference-role').nth(0)
  await expect(limitedRole.locator('option')).toHaveCount(1)
  await expect(limitedRole).toHaveValue('first_frame')
  await expect(page.getByTestId('video-reference-add')).toBeDisabled()
  await page.getByTestId('video-count').fill('2')
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-form-errors')).toContainText('首帧需要图片素材')
  await expect(page.getByTestId('video-form-errors')).toContainText('生成数量需在 1 到 1 之间')
  expect(generateRequests).toEqual([])
}

export async function directVideoForm(page: Page, key: 'happywan' | 'seedance') {
  await selectModel(page, key)
  await fillPrompt(page, '合成海浪，声音为海风，音乐为轻鼓点')
  await page.getByTestId('video-param-durationSec').fill('5')
  await page.getByTestId('video-param-generateAudio').setChecked(key === 'seedance')
  const resolution = page.getByTestId('video-resolution')
  if (key === 'happywan') await expect(resolution.locator('option[value="1080p"]')).toHaveCount(0)
  const size = key === 'seedance' ? '1080p' : '720p'
  await resolution.selectOption(size)
  await page.getByTestId('video-submit').click()
  await expect(page.getByTestId('video-cost-confirm')).toContainText(key + ' · ' + size)
}

export function captureVideoRequests(page: Page) {
  const catalogs: string[] = [],
    recovery: unknown[] = [],
    steps: string[] = [],
    bodies: unknown[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.pathname.endsWith('/models/capabilities')) catalogs.push(url.search)
    if (r.method() !== 'POST') return
    const suffix = url.pathname.split('/models/generate')[1]
    if (suffix === '/video/recover') recovery.push(r.postDataJSON())
    if (suffix === undefined || !['/preflight', '/video/quote', ''].includes(suffix)) return
    steps.push(suffix)
    bodies.push(r.postDataJSON())
  })
  return {
    catalogs,
    recovery,
    steps,
    check(key: string) {
      expect(steps).toEqual(['/preflight', '/video/quote', ''])
      expect(bodies[1]).toEqual(bodies[0])
      for (const body of bodies)
        expect(body).toMatchObject({
          purpose: 'video.generate',
          profileKey: key,
          kind: 'video',
          count: 1,
          aspectRatio: '9:16',
          resolution: key === 'seedance' ? '1080p' : '720p',
          parameters: {
            prompt: expect.stringContaining('声音为海风，音乐为轻鼓点'),
            durationSec: 5,
            generateAudio: key === 'seedance',
          },
        })
    },
  }
}

export async function checkVideoRevocation(page: Page, runtime: VideoRuntime) {
  await loginOwner(page, runtime)
  const sim = runtime.services.modelSimulator
  const before = sim.operations.length
  const requests = captureVideoRequests(page)
  await selectModel(page, 'happywan')
  await fillPrompt(page, '合成海浪')
  await page.getByTestId('video-param-durationSec').fill('5')
  await page.getByTestId('video-resolution').selectOption('720p')
  sim.setAuthorization(runtime.namespace, 'happywan', 'revoked', null)
  try {
    const checked = page.waitForResponse((r) => r.url().endsWith('/generate/preflight'))
    await page.getByTestId('video-submit').click()
    expect((await checked).status()).toBe(403)
    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.getByTestId('video-model-select').locator('option[value="seedance"]')).toHaveCount(1)
    await expect(page.getByTestId('video-model-select').locator('option[value="happywan"]')).toHaveCount(0)
    expect(requests.steps).toEqual(['/preflight'])
    expect(submitInvocationsOf(sim, before)).toHaveLength(0)
  } finally {
    sim.setAuthorization(runtime.namespace, 'happywan', 'active', null)
  }
}

async function seedVideoCanvas({ services, workspaceId, owner }: VideoRuntime) {
  const document = {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    showImageInfo: true,
    nodes: [
      {
        id: 'clip',
        title: '合成分镜',
        type: 'config',
        position: { x: 0, y: 0 },
        width: 240,
        height: 120,
        metadata: {
          generationMode: 'video',
          composerContent: '海浪，声音为海风，音乐为轻鼓点',
          size: '720x1280',
          seconds: '5',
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
  const res = await fetch(
    services.apiBase + '/v1/workbench/workspaces/' + workspaceId + '/workbenches/ic/canvases',
    {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '视频合成', document }),
      signal: AbortSignal.timeout(10000),
    },
  )
  expect(res.status).toBe(201)
}

export async function checkCanvasVideo(page: Page, runtime: VideoRuntime) {
  await seedVideoCanvas(runtime)
  await blockLocal(page, runtime)
  const { modelSimulator, webBase } = runtime.services
  await loginBrowserAccount(page, webBase, IC008_OWNER_EMAIL)
  const requests: unknown[] = [],
    reads: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.endsWith('/models/generate') || path.endsWith('/generate/video/quote'))
      requests.push(r.postDataJSON())
    if (path.endsWith('/generate/video/collect')) reads.push(path)
  })
  const before = modelSimulator.operations.length
  await page.goto(webBase + '/ic-001/canvas')
  const panel = page.getByTestId('canvas-node-generation')
  async function select() {
    await page.getByRole('button', { name: '节点工具', exact: true }).click()
    await panel.getByLabel('生成节点').selectOption('clip')
    await panel.getByLabel('模型档案').selectOption('happywan')
    await panel.getByLabel('归档项目').selectOption(runtime.projectId)
    await panel.getByLabel('生成声音').selectOption('true')
    await panel.getByRole('button', { name: '提交生成' }).click()
  }
  await select()
  await expect(page.getByTestId('video-cost-confirm')).toContainText('happywan · 720p')
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
  await expect(panel).toContainText('succeeded')
  await panel.getByLabel('模型档案').scrollIntoViewIfNeeded()
  await captureIc008Screenshot(page, 'canvas-happywan.png')
  await page.reload()
  await select()
  await expect(panel).toContainText('succeeded')
  expect(reads).toHaveLength(1)
  expect(requests).toHaveLength(2)
  for (const body of requests)
    expect(body).toMatchObject({
      purpose: 'video.generate',
      profileKey: 'happywan',
      aspectRatio: '9:16',
      resolution: '720p',
      parameters: { durationSec: 5, generateAudio: true, prompt: '海浪，声音为海风，音乐为轻鼓点' },
    })
  expect(submitInvocationsOf(modelSimulator, before)).toHaveLength(1)
}

export async function confirmCost(page: Page) {
  await expect(page.getByTestId('video-cost-confirm')).toContainText('渠道报价 ¥0.00008')
  await page.getByRole('button', { name: '确认生成', exact: true }).click()
}

export async function checkCyVideo(page: Page, runtime: VideoRuntime, before: number) {
  const { modelSimulator } = runtime.services
  const requests = captureVideoRequests(page)
  await directVideoForm(page, 'happywan')
  await confirmCost(page)
  await expect(page.getByTestId('video-task-item')).toHaveCount(2)
  await expect(page.getByTestId('video-task-item').first()).toHaveAttribute('data-status', 'succeeded')
  requests.check('happywan')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('video-task-item')).toHaveCount(2)
  expect(submitInvocationsOf(modelSimulator, before)).toHaveLength(2)
  await captureIc008Screenshot(page, 'cy-happywan.png')
}

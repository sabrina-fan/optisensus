import assert from 'node:assert/strict'
import { expect, type Locator, type Page, type Request } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import type { WebServices } from './identity-web-services.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { permissionApiRequest } from './permissions-web-api.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'
import { openIcWorkbench } from './personal-assets-web-flow.mts'
import { personalScreenshot } from './personal-assets-web-fixtures.mts'

type CanvasEnv = { services: WebServices; data: WebPermissionData }

type CanvasNodeView = {
  id: string
  type: string
  title: string
  metadata: Record<string, unknown>
}

type CanvasMediaView = {
  storageKey: string
  mimeType: string
  bytes: number
  sha256?: string
}

type CanvasView = {
  id: string
  version: number
  document: { nodes: CanvasNodeView[]; media: CanvasMediaView[] }
}

type PutBody = {
  expectedVersion: number
  document: { nodes: Array<{ id: string }> }
  imports?: Array<{ nodeId: string; entryId: string; requestId: string }>
}

function canvasCollectionPath(env: CanvasEnv): string {
  return `/v1/workbench/workspaces/${env.data.workspaces.ic}/workbenches/ic/canvases`
}

async function createCanvas(env: CanvasEnv, name: string): Promise<CanvasView> {
  const response = await permissionApiRequest(env.services.apiBase, canvasCollectionPath(env), {
    method: 'POST',
    cookie: env.data.accounts.ic.cookie,
    body: { name },
  })
  assert.equal(response.status, 201, response.text)
  return response.body.canvas as CanvasView
}

async function getCanvas(env: CanvasEnv, canvasId: string): Promise<CanvasView> {
  const response = await permissionApiRequest(
    env.services.apiBase,
    `${canvasCollectionPath(env)}/${canvasId}`,
    { cookie: env.data.accounts.ic.cookie },
  )
  assert.equal(response.status, 200, response.text)
  return response.body.canvas as CanvasView
}

async function prepareBrowser(page: Page, env: CanvasEnv): Promise<void> {
  await blockExternal(page, env.services.webBase, env.services.blocked, [
    new URL(env.services.assets.url).origin,
    new URL(env.services.platformUrl).origin,
  ])
  await loginBrowserAccount(page, env.services.webBase, env.data.accounts.ic.email)
}

async function openCanvasPage(page: Page, env: CanvasEnv, canvasId: string): Promise<void> {
  await prepareBrowser(page, env)
  await page.goto(
    `${env.services.webBase}/ic-001/canvas?workspaceId=${env.data.workspaces.ic}&canvasId=${canvasId}`,
    { waitUntil: 'networkidle' },
  )
  await expect(page.getByTestId('board')).toBeVisible({ timeout: 20000 })
}

async function openAssetsPanel(page: Page): Promise<void> {
  if ((await page.getByTestId('personal-assets-panel').count()) === 0) {
    await page.getByRole('button', { name: '创作工具', exact: true }).click()
    await page.getByRole('button', { name: '我的素材', exact: true }).click()
  }
  await expect(page.getByTestId('personal-assets-panel')).toHaveCount(1)
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(4, { timeout: 15000 })
}

async function insertAsset(page: Page, title: string, expectedNodes: number): Promise<void> {
  await openAssetsPanel(page)
  const card = page.getByTestId('personal-asset-item').filter({ hasText: title })
  const button = card.getByTestId('personal-asset-insert')
  await button.scrollIntoViewIfNeeded()
  await button.click()
  await expect(page.getByTestId('board-node')).toHaveCount(expectedNodes, { timeout: 10000 })
  await expect(page.getByTestId('personal-assets-panel')).toHaveCount(0)
}

async function buttonColors(button: Locator) {
  return button.evaluate((element) => {
    const style = getComputedStyle(element)
    const probe = document.createElement('span')
    document.body.append(probe)
    const token = (name: string, property: 'backgroundColor' | 'color') => {
      probe.style[property] = `var(${name})`
      return getComputedStyle(probe)[property]
    }
    const result = {
      background: style.backgroundColor,
      color: style.color,
      accent: token('--os-color-accent', 'backgroundColor'),
      accentHover: token('--os-color-accent-hover', 'backgroundColor'),
      onAccent: token('--os-color-on-accent', 'color'),
    }
    probe.remove()
    return result
  })
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((value) => {
    const root = document.documentElement
    root.dataset.theme = value
    root.dataset.themePreference = value
    root.style.colorScheme = value
  }, theme)
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
}

function mediaReadyForInsert(): boolean {
  const image = document.querySelector<HTMLImageElement>('img[alt="插入图片素材"]')
  const video = document.querySelector<HTMLVideoElement>('video[aria-label="插入视频素材"]')
  const audio = document.querySelector<HTMLAudioElement>('audio[aria-label="插入音频素材"]')
  return (
    Boolean(image && image.naturalWidth > 0) &&
    Boolean(video && video.readyState >= 2) &&
    Boolean(audio && audio.readyState >= 2)
  )
}

async function measureInsertMediaPlayback(): Promise<{ videoAt: number; audioAt: number }> {
  const video = document.querySelector<HTMLVideoElement>('video[aria-label="插入视频素材"]')!
  const audio = document.querySelector<HTMLAudioElement>('audio[aria-label="插入音频素材"]')!
  async function play(media: HTMLMediaElement): Promise<number> {
    media.muted = true
    await media.play()
    await new Promise((resolve) => setTimeout(resolve, 140))
    const at = media.currentTime
    media.pause()
    return at
  }
  return { videoAt: await play(video), audioAt: await play(audio) }
}

async function delayFirstCanvasSave(page: Page) {
  let delayed = false
  await page.route('**/document', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    if (!delayed) {
      delayed = true
      await new Promise((resolve) => setTimeout(resolve, 900))
    }
    await route.continue()
  })
  const request = page.waitForRequest(
    (candidate) => candidate.method() === 'PUT' && candidate.url().includes('/document'),
  )
  return { request, wasDelayed: () => delayed }
}

async function assertSavedInsertCanvas(
  page: Page,
  env: CanvasEnv,
  canvasId: string,
  request: Request,
): Promise<void> {
  const requestBody = request.postDataJSON() as PutBody
  assert.equal(requestBody.imports?.length, 4)
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success', {
    timeout: 15000,
  })
  const saved = await getCanvas(env, canvasId)
  assert.equal(saved.version, 2)
  assert.equal(saved.document.nodes.length, 4)
  assert.equal(saved.document.media.length, 3)
  for (const node of saved.document.nodes) {
    assert.ok(typeof node.metadata.importRequestId === 'string')
    if (node.type !== 'text') assert.ok(typeof node.metadata.storageKey === 'string')
  }
}

async function assertReopenedInsertMedia(page: Page): Promise<{ videoAt: number; audioAt: number }> {
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('board')).toBeVisible({ timeout: 20000 })
  await expect(page.getByTestId('board-node')).toHaveCount(4)
  await page.getByRole('button', { name: '适应画布', exact: true }).click()
  await page.waitForFunction(mediaReadyForInsert, undefined, { timeout: 20000 })
  const playback = await page.evaluate(measureInsertMediaPlayback)
  assert.ok(playback.videoAt > 0, `视频未播放: ${JSON.stringify(playback)}`)
  assert.ok(playback.audioAt > 0, `音频未播放: ${JSON.stringify(playback)}`)
  await personalScreenshot(page, 'canvas-insert-four-kinds.png')
  return playback
}

async function verifyPrimaryStyle(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await setTheme(page, theme)
  await openAssetsPanel(page)
  const button = page
    .getByTestId('personal-asset-item')
    .filter({ hasText: '插入文字素材' })
    .getByTestId('personal-asset-insert')
  await button.scrollIntoViewIfNeeded()
  await page.mouse.move(1, 1)
  await expect
    .poll(async () => (await buttonColors(button)).background)
    .toBe((await buttonColors(button)).accent)
  const rest = await buttonColors(button)
  assert.equal(rest.color, rest.onAccent, `${theme} 主按钮文字颜色必须使用 on-accent`)
  await button.hover()
  await expect
    .poll(async () => (await buttonColors(button)).background)
    .toBe((await buttonColors(button)).accentHover)
  const hovered = await buttonColors(button)
  assert.equal(hovered.color, hovered.onAccent, `${theme} 悬停文字颜色必须保持 on-accent`)
  await page.mouse.move(1, 1)
  await personalScreenshot(page, `canvas-insert-${theme}.png`)
}

export async function runCanvasLibraryScenario(page: Page, env: CanvasEnv): Promise<void> {
  await prepareBrowser(page, env)
  await openIcWorkbench(page, env.services.webBase, env.data.workspaces.ic)
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(4, { timeout: 15000 })
  await page.getByRole('button', { name: '个人素材', exact: true }).click()
  await expect(page.getByTestId('personal-assets-panel')).toBeInViewport()
  await expect(page.getByTestId('personal-asset-insert')).toHaveCount(0)
  await personalScreenshot(page, 'personal-assets-main-no-insert.png')

  const canvas = await createCanvas(env, '插入按钮双主题')
  await openCanvasPage(page, env, canvas.id)
  await verifyPrimaryStyle(page, 'light')
  await verifyPrimaryStyle(page, 'dark')
}

export async function runCanvasInsertRoundTripScenario(page: Page, env: CanvasEnv): Promise<void> {
  const canvas = await createCanvas(env, '四类素材插入往返')
  await openCanvasPage(page, env, canvas.id)
  const titles = ['插入文字素材', '插入图片素材', '插入视频素材', '插入音频素材']
  for (const [index, title] of titles.entries()) await insertAsset(page, title, index + 1)

  const save = await delayFirstCanvasSave(page)
  await page.getByTestId('board-save').click()
  await expect.poll(save.wasDelayed).toBe(true)
  await page.getByRole('button', { name: '创作工具', exact: true }).click()
  await page.getByRole('button', { name: '我的素材', exact: true }).click()
  await expect(page.getByTestId('personal-asset-item')).toHaveCount(4, { timeout: 15000 })
  await expect(page.getByTestId('personal-asset-insert')).toHaveCount(0)
  await assertSavedInsertCanvas(page, env, canvas.id, await save.request)
  await assertReopenedInsertMedia(page)
}

export async function runCanvasPendingImportScenario(page: Page, env: CanvasEnv): Promise<void> {
  const deletedCanvas = await createCanvas(env, '删除待导入节点')
  await openCanvasPage(page, env, deletedCanvas.id)
  await insertAsset(page, '插入文字素材', 1)
  await page.getByRole('button', { name: '删除', exact: true }).click()
  await expect(page.getByTestId('board-node')).toHaveCount(0)
  const deletedRequest = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().includes('/document'),
  )
  await page.getByTestId('board-save').click()
  const deletedBody = (await deletedRequest).postDataJSON() as PutBody
  assert.equal(deletedBody.document.nodes.length, 0)
  assert.equal(deletedBody.imports, undefined)
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success', {
    timeout: 15000,
  })
  assert.equal((await getCanvas(env, deletedCanvas.id)).version, 2)

  const retryCanvas = await createCanvas(env, '保存失败后原请求重试')
  await openCanvasPage(page, env, retryCanvas.id)
  await insertAsset(page, '插入图片素材', 1)
  let attempts = 0
  const requestIds: string[] = []
  await page.route('**/document', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    attempts += 1
    const body = route.request().postDataJSON() as PutBody
    requestIds.push(body.imports?.[0]?.requestId ?? '')
    if (attempts === 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'error', code: 'SYNTHETIC_RETRY', message: '合成保存失败' }),
      })
    }
    return route.continue()
  })
  await page.getByTestId('board-save').click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'error', {
    timeout: 15000,
  })
  await expect(page.getByTestId('board-node')).toHaveCount(1)
  await expect(page.getByTestId('board-save')).toBeEnabled()
  await page.getByTestId('board-save').click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success', {
    timeout: 15000,
  })
  assert.equal(attempts, 2)
  assert.ok(requestIds[0])
  assert.equal(requestIds[1], requestIds[0])
  const retried = await getCanvas(env, retryCanvas.id)
  assert.equal(retried.version, 2)
  assert.equal(retried.document.nodes.length, 1)
  assert.equal(retried.document.media.length, 1)
  assert.ok(typeof retried.document.nodes[0]?.metadata.assetReference === 'object')
}

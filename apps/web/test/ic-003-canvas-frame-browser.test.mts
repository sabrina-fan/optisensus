import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startPreviewWebServices, type PreviewWebServices } from './support/preview-web-services.mts'

const screenshotDir = resolve(root, '.scratch/delivery/evidence/ic-003-b')
const FRAME_PROBE = {
  width: 320,
  height: 180,
  codedWidth: 320,
  codedHeight: 180,
  rotation: 0 as const,
  firstPts: 0,
  durationPts: 1200,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  frameRateNumerator: 25,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  audioCodec: 'aac',
  formatName: 'mp4',
}

function syntheticPng(seed: number, length = 96): Buffer {
  const bytes = Buffer.alloc(length, seed % 251)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0)
  bytes.writeUInt32BE(seed >>> 0, 8)
  return bytes
}

async function shot(page: Page, name: string): Promise<void> {
  await mkdir(screenshotDir, { recursive: true })
  await page.screenshot({ path: resolve(screenshotDir, name), fullPage: true })
}

function frameDocument(services: PreviewWebServices): Record<string, unknown> {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: true,
    nodes: [
      {
        id: 'video-1',
        type: 'video',
        title: 'cfr25.mp4',
        position: { x: 10, y: 20 },
        width: 340,
        height: 160,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'video' },
          { id: 'out', direction: 'output', mediaType: 'video' },
        ],
        metadata: {
          storageKey: 'video:one',
          status: 'success',
          mimeType: 'video/mp4',
          bytes: 48,
          assetReference: {
            assetId: services.assetId,
            referenceId: services.referenceId,
            versionId: services.versionId,
          },
        },
      },
    ],
    edges: [],
    media: [
      {
        storageKey: 'video:one',
        path: 'projects/prj/files/cfr25.mp4',
        mimeType: 'video/mp4',
        bytes: 48,
        sha256: services.sourceSha256,
      },
    ],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

async function createCanvasWithVideo(services: PreviewWebServices): Promise<string> {
  const response = await fetch(
    `${services.apiBase}/v1/workbench/workspaces/${services.workspaceId}/workbenches/ic/canvases`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Cookie: services.accountCookie,
      },
      body: JSON.stringify({ name: '取帧浏览器画布', document: frameDocument(services) }),
    },
  )
  const text = await response.text()
  assert.equal(response.status, 201, text)
  const body = JSON.parse(text) as { canvas: { id: string } }
  assert.ok(body.canvas.id.startsWith('prj_'))
  return body.canvas.id
}

async function login(page: Page, services: PreviewWebServices): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

async function openCanvasPage(page: Page, services: PreviewWebServices): Promise<void> {
  await page.goto(`${services.webBase}/ic-001/canvas`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('canvas-archive-workbench')).toHaveAttribute(
    'data-workspace-id',
    services.workspaceId,
  )
  await expect(page.getByTestId('canvas-detail')).toBeVisible()
  await expect(page.getByTestId('canvas-detail-name')).toHaveText('取帧浏览器画布')
  await expect(page.getByTestId('canvas-frame-panel')).toBeVisible()
  await expect(page.getByTestId('canvas-frame-source')).toHaveValue('video-1')
}

async function submitFrame(
  page: Page,
  services: PreviewWebServices,
  options: { position: 'first' | 'last' | 'current'; time?: string; seed: number },
): Promise<{ bytes: Buffer; sha256: string }> {
  const bytes = syntheticPng(options.seed)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  services.simulator.setFrameFixture(services.versionId, { bytes, width: 320, height: 180 })
  await page.getByTestId('canvas-frame-position').selectOption(options.position)
  if (options.time !== undefined) await page.getByTestId('canvas-frame-time').fill(options.time)
  await page.getByTestId('canvas-frame-capture').click()
  return { bytes, sha256 }
}

async function verifyUnlocatableRejected(page: Page): Promise<void> {
  await page.getByTestId('canvas-frame-position').selectOption('current')
  await page.getByTestId('canvas-frame-time').fill('1.500')
  await page.getByTestId('canvas-frame-capture').click()
  const status = page.getByTestId('canvas-frame-status')
  await expect(status).toHaveAttribute('data-state', 'error')
  await expect(status).toHaveAttribute('data-code', 'CANVAS_FRAME_UNLOCATABLE')
  await expect(status).toContainText('无法定位当前帧')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('1')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('0')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('1')
  await expect(page.getByTestId('canvas-version')).toHaveText('v1')
  await expect(page.getByTestId('canvas-frame-result')).toHaveCount(0)
}

async function verifyCurrentFrame(page: Page, capture: { bytes: Buffer; sha256: string }): Promise<void> {
  const result = page.getByTestId('canvas-frame-result')
  await expect(result).toBeVisible()
  await expect(result).toHaveAttribute('data-frame-index', '18')
  await expect(result).toHaveAttribute('data-time-seconds', '0.75')
  await expect(result).toHaveAttribute('data-fps', '25')
  await expect(result).toHaveAttribute('data-mime-type', 'image/png')
  await expect(result).toHaveAttribute('data-bytes', String(capture.bytes.length))
  await expect(result).toHaveAttribute('data-sha256', capture.sha256)
  await expect(result).toHaveAttribute('data-width', '320')
  await expect(result).toHaveAttribute('data-height', '180')
  await expect(result).toHaveAttribute('data-node-id', 'frame-current-1')
  await expect(result).toContainText('image/png')
  await expect(result).toContainText('320×180')
  await expect(page.getByTestId('canvas-frame-status')).toHaveAttribute('data-state', 'success')
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('2')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('1')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('2')
  const node = page.locator('[data-testid="canvas-node"][data-node-id="frame-current-1"]')
  await expect(node).toHaveAttribute('data-node-type', 'image')
  await expect(node).toHaveAttribute('data-frame-index', '18')
  await expect(node).toHaveAttribute('data-frame-time', '0.75')
  await expect(node).toHaveAttribute('data-mime-type', 'image/png')
  await expect(node).toContainText('帧 18 · 0.75 秒 · 25 fps')
  const edge = page.locator('[data-testid="canvas-edge"][data-edge-id="edge-frame-current-1"]')
  await expect(edge).toHaveAttribute('data-from', 'video-1')
  await expect(edge).toHaveAttribute('data-to', 'frame-current-1')
  await expect(edge).toHaveAttribute('data-from-port', 'out')
  await expect(edge).toHaveAttribute('data-to-port', 'in')
  const media = page.locator('[data-testid="canvas-media-item"][data-storage-key="image:frame-1"]')
  await expect(media).toHaveAttribute('data-mime-type', 'image/png')
  await expect(media).toHaveAttribute('data-sha256', capture.sha256)
  await expect(media).toHaveAttribute('data-bytes', String(capture.bytes.length))
}

async function verifyFirstAndLast(page: Page, services: PreviewWebServices): Promise<void> {
  const first = await submitFrame(page, services, { position: 'first', seed: 0 })
  const firstResult = page.getByTestId('canvas-frame-result')
  await expect(firstResult).toHaveAttribute('data-node-id', 'frame-first-2')
  await expect(firstResult).toHaveAttribute('data-frame-index', '0')
  await expect(firstResult).toHaveAttribute('data-time-seconds', '0')
  await expect(firstResult).toHaveAttribute('data-sha256', first.sha256)
  await expect(page.getByTestId('canvas-version')).toHaveText('v3')
  const second = await submitFrame(page, services, { position: 'last', seed: 29 })
  await expect(firstResult).toHaveAttribute('data-node-id', 'frame-last-3')
  await expect(firstResult).toHaveAttribute('data-frame-index', '29')
  await expect(firstResult).toHaveAttribute('data-time-seconds', '1.199')
  await expect(firstResult).toHaveAttribute('data-sha256', second.sha256)
  await expect(firstResult).toHaveAttribute('data-position', 'last')
  await expect(page.getByTestId('canvas-version')).toHaveText('v4')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('4')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('3')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('4')
}

async function verifyReloaded(page: Page): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-version', '4')
  await expect(page.getByTestId('canvas-version')).toHaveText('v4')
  await expect(page.getByTestId('canvas-node-count')).toHaveText('4')
  await expect(page.getByTestId('canvas-edge-count')).toHaveText('3')
  await expect(page.getByTestId('canvas-media-count')).toHaveText('4')
  for (const [nodeId, frameIndex] of [
    ['frame-current-1', '18'],
    ['frame-first-2', '0'],
    ['frame-last-3', '29'],
  ] as const) {
    const node = page.locator(`[data-testid="canvas-node"][data-node-id="${nodeId}"]`)
    await expect(node).toHaveAttribute('data-node-type', 'image')
    await expect(node).toHaveAttribute('data-frame-index', frameIndex)
    await expect(node).toHaveAttribute('data-mime-type', 'image/png')
    const edge = page.locator(`[data-testid="canvas-edge"][data-edge-id="edge-${nodeId}"]`)
    await expect(edge).toHaveAttribute('data-from', 'video-1')
    await expect(edge).toHaveAttribute('data-to', nodeId)
  }
  await expect(page.locator('[data-testid="canvas-media-item"][data-mime-type="image/png"]')).toHaveCount(3)
}

async function runCanvasFrameFlow(
  page: Page,
  services: PreviewWebServices,
  blocked: string[],
): Promise<void> {
  await login(page, services)
  await openCanvasPage(page, services)
  await verifyUnlocatableRejected(page)
  await shot(page, '01-canvas-frame-unlocatable.png')
  const capture = await submitFrame(page, services, { position: 'current', time: '0.750', seed: 18 })
  await page.getByTestId('canvas-frame-status').waitFor({ state: 'attached' })
  await expect(page.getByTestId('canvas-frame-status')).toHaveAttribute('data-state', 'success')
  await verifyCurrentFrame(page, capture)
  await shot(page, '02-canvas-frame-current-18.png')
  await verifyFirstAndLast(page, services)
  await shot(page, '03-canvas-frame-first-last.png')
  await verifyReloaded(page)
  await shot(page, '04-canvas-frame-reloaded.png')
  assert.deepEqual(blocked, [])
}

test(
  'IC-003-C 浏览器取帧：25fps 0.750 命中帧 18，首尾帧生成 PNG 节点与来源连线，无法定位不建节点',
  { timeout: 180000 },
  async () => {
    const services = await startPreviewWebServices()
    services.simulator.setProbe(services.versionId, FRAME_PROBE)
    const canvasId = await createCanvasWithVideo(services)
    assert.ok(canvasId.startsWith('prj_'))
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({ headless: true })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [new URL(services.platform.url).origin, new URL(services.simulator.url).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await runCanvasFrameFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)

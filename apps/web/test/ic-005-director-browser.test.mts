import { racePanorama } from './support/ic-005-panorama-race.mts'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { attr, text, waitAttr, waitText } from './support/ic-005-director-lab-harness.mts'
import { installDirectorLab } from './support/ic-005-director-lab-runner.mts'

const activeHarness = installDirectorLab()

async function canvasStats(page: Page): Promise<{ width: number; height: number; colors: number }> {
  return page.getByTestId('director-stage-canvas').evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const ctx = canvas.getContext('2d')
    if (!ctx) return { width: 0, height: 0, colors: 0 }
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const colors = new Set<string>()
    for (let offset = 0; offset < data.length; offset += 4 * 241) {
      colors.add(`${data[offset]},${data[offset + 1]},${data[offset + 2]},${data[offset + 3]}`)
    }
    return { width: canvas.width, height: canvas.height, colors: colors.size }
  })
}

async function verifyShotImage(
  page: Page,
  testId: string,
  expected: { width: number; height: number; sha256: string },
): Promise<void> {
  const actual = await page.getByTestId(testId).evaluate(async (node) => {
    const image = node as HTMLImageElement
    const response = await fetch(image.src)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const sha256 = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
    return {
      prefix: image.src.slice(0, 22),
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      bytes: bytes.length,
      sha256,
    }
  })
  assert.equal(actual.prefix, 'data:image/png;base64,')
  assert.equal(actual.naturalWidth, expected.width)
  assert.equal(actual.naturalHeight, expected.height)
  assert.equal(actual.sha256, expected.sha256)
}

async function openReadyStage(page: Page): Promise<void> {
  await waitAttr(page, 'director-lab', 'hydrated', 'true')
  await page.getByTestId('director-open').click()
  await waitAttr(page, 'director-stage', 'ready', 'true')
  await page.getByTestId('director-stage-canvas').waitFor()
}

async function waitCanvasKey(page: Page, key: string): Promise<void> {
  await page.waitForFunction(
    (expected) => {
      const canvas = document.querySelector('[data-testid="director-stage-canvas"]')
      return (
        canvas?.getAttribute('data-ready') === 'true' && canvas?.getAttribute('data-render-key') === expected
      )
    },
    key,
    { timeout: 20000 },
  )
}

async function verifyFreshStage(page: Page): Promise<void> {
  await waitAttr(page, 'director-lab', 'hydrated', 'true')
  assert.equal(await attr(page, 'graph-node-director-1', 'revision'), '1')
  assert.equal(await attr(page, 'director-version', 'schema'), 'optisensus.director/1')
  await waitCanvasKey(page, 'camera:cam_1:1:1')
  const fresh = await canvasStats(page)
  assert.equal(fresh.width, 960)
  assert.ok(fresh.colors > 5)
}

async function addSceneAssets(page: Page): Promise<void> {
  await page.getByTestId('director-add-character').click()
  await waitAttr(page, 'graph-node-director-1', 'revision', '2')
  await waitAttr(page, 'director-object-char_2', 'asset-id', 'asset_mannequin')
  await waitCanvasKey(page, 'camera:cam_1:2:1')
  await page.getByTestId('director-load-prop').click()
  await waitAttr(page, 'director-asset-asset_prop', 'status', 'ready')
  await waitAttr(page, 'graph-node-director-1', 'revision', '3')
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '1')
  assert.equal(await attr(page, 'graph-summary', 'media'), '1')
  assert.equal(await attr(page, 'director-asset-asset_prop', 'source'), 'fixture')
  assert.equal(await attr(page, 'director-asset-asset_prop', 'version'), '1')
  await waitCanvasKey(page, 'camera:cam_1:3:2')
  assert.match(await text(page, 'director-load-status'), /已加载 合成道具 v1/)
}

async function addAndAdjustCamera(page: Page): Promise<void> {
  await page.getByTestId('director-add-camera').click()
  await waitAttr(page, 'graph-node-director-1', 'revision', '4')
  await waitAttr(page, 'director-stage', 'active-camera', 'cam_2')
  assert.equal(await attr(page, 'director-camera-list', 'count'), '2')
  assert.equal(await attr(page, 'camera-fields', 'camera-id'), 'cam_2')
  await page.getByTestId('camera-position-x').fill('1')
  await waitAttr(page, 'graph-node-director-1', 'revision', '5')
  await page.getByTestId('camera-rotation-y').fill('-12')
  await waitAttr(page, 'graph-node-director-1', 'revision', '6')
  await page.getByTestId('camera-fov').fill('50')
  await waitAttr(page, 'graph-node-director-1', 'revision', '7')
  await page.getByTestId('camera-aspect').selectOption('1:1')
  await waitAttr(page, 'graph-node-director-1', 'revision', '8')
  assert.match(await text(page, 'camera-spec'), /位置 \(1, 1\.82, 5\.85\)/)
  assert.match(await text(page, 'camera-spec'), /旋转 \(-6\.5, -12, 0\)/)
  assert.match(await text(page, 'camera-spec'), /FOV 50°/)
  assert.match(await text(page, 'camera-spec'), /画幅 1:1/)
  assert.match(await text(page, 'director-view-status'), /取景 1024×1024/)
  assert.match(await text(page, 'director-output-spec'), /机位 2-截图\.png · 1024×1024 PNG/)
}

async function verifyPreviewAndOverview(page: Page, screenshotDir: string): Promise<void> {
  await waitCanvasKey(page, 'camera:cam_2:8:2')
  const cameraPreview = await canvasStats(page)
  assert.equal(cameraPreview.width, 640)
  assert.equal(cameraPreview.height, 640)
  assert.ok(cameraPreview.colors > 5)
  await page.getByTestId('director-viewport').screenshot({ path: screenshotDir })
  await page.getByTestId('director-view-overview').click()
  await waitAttr(page, 'director-stage', 'view', 'director')
  await waitCanvasKey(page, 'director:cam_2:8:2')
  assert.match(await text(page, 'director-view-status'), /导演台视角/)
  assert.equal(await text(page, 'director-stage-badge'), '导演台视角')
  await page
    .getByTestId('director-viewport')
    .screenshot({ path: screenshotDir.replace('camera-adjusted', 'overview') })
  await page.getByTestId('director-view-camera').click()
  await waitAttr(page, 'director-stage', 'view', 'camera')
  await waitCanvasKey(page, 'camera:cam_2:8:2')
}

async function captureFirstShot(page: Page, screenshotDir: string): Promise<string> {
  await page.getByTestId('director-capture').click()
  await waitAttr(page, 'director-capture-status', 'state', 'ok')
  assert.match(await text(page, 'director-capture-status'), /director-shot-1/)
  await waitAttr(page, 'graph-summary', 'shots', '1')
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '2')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
  assert.equal(await attr(page, 'graph-summary', 'media'), '2')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'revision'), '8')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'camera-id'), 'cam_2')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'camera-name'), '机位 2')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'source-node'), 'director-1')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'asset-ref'), 'ref_synth_director')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'width'), '1024')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'height'), '1024')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'media-key'), 'director:shot-1')
  const firstSha = await attr(page, 'graph-node-director-shot-1', 'sha256')
  assert.match(firstSha, /^[0-9a-f]{64}$/)
  const lineage = await text(page, 'graph-lineage-director-shot-1')
  assert.match(lineage, /来源:director-1/)
  assert.match(lineage, /导演台 v8/)
  assert.match(lineage, /机位 2（机位 2）/)
  assert.match(lineage, /素材 UE 人偶 v1、合成道具 v1/)
  assert.match(lineage, /ref:ref_synth_director/)
  assert.equal(await attr(page, 'graph-media-director:shot-1', 'mime'), 'image/png')
  assert.equal(await attr(page, 'graph-media-director:shot-1', 'sha256'), firstSha)
  await verifyShotImage(page, 'graph-image-director-shot-1', { width: 1024, height: 1024, sha256: firstSha })
  await page.getByTestId('director-stage').screenshot({ path: screenshotDir })
  await page.getByTestId('director-close').click()
  await page.getByTestId('graph-node-director-shot-1').waitFor()
  return firstSha
}

async function verifyRestoredDocument(page: Page, firstSha: string): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitAttr(page, 'director-lab', 'hydrated', 'true')
  await waitAttr(page, 'director-lab', 'restored', 'true')
  assert.equal(await attr(page, 'director-version', 'revision'), '8')
  assert.equal(await attr(page, 'director-version', 'schema'), 'optisensus.director/1')
  assert.match(await text(page, 'director-version'), /已恢复本机保存版本/)
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '2')
  assert.equal(await attr(page, 'graph-summary', 'shots'), '1')
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'sha256'), firstSha)
  assert.equal(await attr(page, 'graph-node-director-shot-1', 'revision'), '8')
  await verifyShotImage(page, 'graph-image-director-shot-1', { width: 1024, height: 1024, sha256: firstSha })
}

async function verifyRestoredStage(page: Page, firstSha: string, reopenedPath: string): Promise<void> {
  await openReadyStage(page)
  await waitAttr(page, 'director-stage', 'restored', 'true')
  assert.equal(await attr(page, 'director-stage', 'revision'), '8')
  assert.equal(await attr(page, 'director-stage', 'active-camera'), 'cam_2')
  assert.equal(await attr(page, 'director-stage', 'objects'), '3')
  assert.equal(await attr(page, 'director-stage', 'cameras'), '2')
  assert.equal(await attr(page, 'camera-fields', 'camera-id'), 'cam_2')
  assert.match(await text(page, 'camera-spec'), /画幅 1:1/)
  await waitCanvasKey(page, 'camera:cam_2:8:2')
  await page.getByTestId('director-capture').click()
  await waitAttr(page, 'director-capture-status', 'state', 'ok')
  await waitText(page, 'director-capture-status', 'director-shot-2')
  await waitAttr(page, 'graph-summary', 'shots', '2')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '2')
  assert.equal(await attr(page, 'graph-summary', 'media'), '3')
  assert.equal(await attr(page, 'graph-node-director-shot-2', 'revision'), '8')
  assert.equal(await attr(page, 'graph-node-director-shot-2', 'camera-id'), 'cam_2')
  const secondSha = await attr(page, 'graph-node-director-shot-2', 'sha256')
  assert.equal(secondSha, firstSha)
  await verifyShotImage(page, 'graph-image-director-shot-2', { width: 1024, height: 1024, sha256: secondSha })
  await page.getByTestId('director-close').click()
  await page.screenshot({ path: reopenedPath, fullPage: true })
  assert.equal(await page.getByTestId('storage-warning').count(), 0)
  assert.equal(await page.getByTestId('action-error').count(), 0)
}

test('导演台：添加角色与道具、调整机位、取景截图写回节点并在重开后可辨认', { timeout: 120000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await openReadyStage(page)
    await verifyFreshStage(page)
    await addSceneAssets(page)
    await addAndAdjustCamera(page)
    await verifyPreviewAndOverview(page, active.screenshotPath('camera-adjusted.png'))
    const firstSha = await captureFirstShot(page, active.screenshotPath('stage-captured.png'))
    await page.screenshot({ path: active.screenshotPath('canvas-after-capture.png'), fullPage: true })
    await verifyRestoredDocument(page, firstSha)
    await verifyRestoredStage(page, firstSha, active.screenshotPath('reopen-restored.png'))
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('导演台：网格仅供构图，单张和批量成图一致，场景偏好重开保留', { timeout: 120000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await openReadyStage(page)
    const grid = page.getByRole('checkbox', { name: '显示网格' })
    const color = page.getByLabel('背景颜色', { exact: true })
    assert.equal(await grid.count(), 1)
    assert.equal(await grid.isChecked(), true)
    await color.fill('#463b62')
    await waitCanvasKey(page, 'camera:cam_1:2:1')
    const viewport = page.getByTestId('director-stage-canvas')
    const preview = () => viewport.evaluate((el) => (el as HTMLCanvasElement).toDataURL())
    const before = await preview()
    await page.screenshot({ path: active.screenshotPath('scene-grid.png') })
    await page.getByTestId('director-capture').click()
    await waitAttr(page, 'graph-summary', 'shots', '1')
    assert.equal(await grid.isChecked(), true)
    await grid.uncheck()
    await waitCanvasKey(page, 'camera:cam_1:3:1')
    assert.notEqual(await preview(), before)
    await page.getByLabel('全选机位').check()
    await page.getByRole('button', { name: /批量截图并写回/ }).click()
    await waitAttr(page, 'graph-summary', 'shots', '2')
    const first = await attr(page, 'graph-node-director-shot-1', 'sha256')
    assert.match(first, /^[a-f0-9]{64}$/u)
    assert.equal(await attr(page, 'graph-node-director-shot-2', 'sha256'), first)
    await page.reload()
    await openReadyStage(page)
    assert.equal(await grid.isChecked(), false)
    assert.equal(await color.inputValue(), '#463b62')
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

function fixture(name: string): string {
  return fileURLToPath(new URL(`../public/ic-004/fixtures/${name}`, import.meta.url))
}

async function waitPanoramaKey(page: Page, yaw: number, radius: number): Promise<void> {
  await page.waitForFunction(
    ({ yaw, radius }) => {
      const canvas = document.querySelector(
        '[data-testid="director-stage-canvas"]',
      ) as HTMLCanvasElement | null
      const key = canvas?.dataset.renderKey ?? ''
      return (
        canvas?.dataset.ready === 'true' && key.includes(':pano-') && key.endsWith(`:${yaw}:${radius}:ready`)
      )
    },
    { yaw, radius },
    { timeout: 20000 },
  )
}

async function canvasSample(page: Page): Promise<string> {
  return page.getByTestId('director-stage-canvas').evaluate((node) => {
    const canvas = node as HTMLCanvasElement
    const ctx = canvas.getContext('2d')!
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let text = ''
    for (let offset = 0; offset < data.length; offset += 4 * 4093)
      text += `${data[offset]},${data[offset + 1]},${data[offset + 2]};`
    return text
  })
}

test('导演台：全景图来源、旋转、半径、干净成图及重开保留', { timeout: 120000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  const grid = await readFile(fixture('grid.png'))
  const gridAlt = await readFile(fixture('grid-alt.png'))
  const gridSha = createHash('sha256').update(grid).digest('hex')
  const altSha = createHash('sha256').update(gridAlt).digest('hex')
  try {
    await openReadyStage(page)
    const noPanorama = await canvasSample(page)
    await page.getByLabel('导入本机全景图').setInputFiles(fixture('grid.png'))
    await page.getByTestId('panorama-meta').waitFor()
    assert.match(await text(page, 'panorama-meta'), new RegExp(gridSha.slice(0, 12)))
    await waitPanoramaKey(page, 0, 60)
    assert.notEqual(await canvasSample(page), noPanorama)
    await page.getByLabel('全景图来源').selectOption('')
    await waitCanvasKey(page, 'camera:cam_1:3:1')
    assert.equal(await page.getByTestId('panorama-strip').count(), 0)

    await page.getByLabel('全景图来源').selectOption({ label: 'grid.png' })
    await page.getByTestId('panorama-meta').waitFor()
    await waitPanoramaKey(page, 0, 60)
    await page.getByLabel('导入本机全景图').setInputFiles(fixture('grid-alt.png'))
    await page.waitForFunction(
      (digest) => document.querySelector('[data-testid="panorama-meta"]')?.textContent?.includes(digest),
      altSha.slice(0, 12),
    )
    await waitPanoramaKey(page, 0, 60)
    await racePanorama(page, altSha, fixture('grid.png'))
    const yawAfterDrag = await rotatePanorama(page)
    const panoramaWithGrid = await canvasSample(page)
    assert.equal(await page.getByRole('checkbox', { name: '显示网格' }).isChecked(), true)
    await page.getByTestId('director-capture').click()
    await waitAttr(page, 'graph-summary', 'shots', '1')
    const first = await attr(page, 'graph-node-director-shot-1', 'sha256')
    await page.getByRole('checkbox', { name: '显示网格' }).uncheck()
    await waitPanoramaKey(page, yawAfterDrag, 24)
    assert.notEqual(await canvasSample(page), panoramaWithGrid)
    await page.getByTestId('director-capture').click()
    await waitAttr(page, 'graph-summary', 'shots', '2')
    assert.equal(await attr(page, 'graph-node-director-shot-2', 'sha256'), first)
    await page.screenshot({ path: active.screenshotPath('panorama-grid.png') })

    await page.reload()
    await openReadyStage(page)
    await waitPanoramaKey(page, yawAfterDrag, 24)
    assert.equal(await page.getByLabel('全景图水平旋转').inputValue(), String(yawAfterDrag))
    assert.equal(await page.getByLabel('全景球半径').inputValue(), '24')
    assert.equal(await page.getByRole('checkbox', { name: '显示网格' }).isChecked(), false)
    assert.match(await text(page, 'panorama-meta'), new RegExp(altSha.slice(0, 12)))
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

async function rotatePanorama(page: Page) {
  const beforeYaw = await canvasSample(page)
  await page.getByLabel('全景图水平旋转').fill('37')
  await waitPanoramaKey(page, 37, 60)
  assert.notEqual(await canvasSample(page), beforeYaw)
  assert.equal(await text(page, 'panorama-yaw'), '37°')
  const strip = await page.getByTestId('panorama-strip').boundingBox()
  assert.ok(strip)
  await page.mouse.move(strip.x + 100, strip.y + 50)
  await page.mouse.down()
  await page.mouse.move(strip.x + 40, strip.y + 50, { steps: 3 })
  await page.mouse.up()
  await page.waitForFunction(
    () => Number(document.querySelector('[data-testid="panorama-strip"]')?.getAttribute('data-yaw')) < 20,
  )
  const yawAfterDrag = Number(await page.getByTestId('panorama-strip').getAttribute('data-yaw'))
  assert.ok(Number.isFinite(yawAfterDrag))
  await page.getByLabel('全景球半径').fill('24')
  await waitPanoramaKey(page, yawAfterDrag, 24)
  return yawAfterDrag
}

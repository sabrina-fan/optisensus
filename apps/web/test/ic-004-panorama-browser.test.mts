import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import {
  attr,
  storageRaw,
  text,
  waitAttr,
  waitCenterPixel,
  waitMessage,
  waitView,
} from './support/ic-004-panorama-harness.mts'
import { installPanoramaHarness } from './support/ic-004-panorama-runner.mts'

const activeHarness = installPanoramaHarness()
const GRID_KEY = 'image:grid'
const ALT_KEY = 'image:grid-alt'
const GRID_DIGEST = '32372da6a5ef7c9eb52a8a59d168030bcd0cccec174ed1e8475c5d212bad32cd'
const ALT_DIGEST = 'ff07b9fa6005af43b8d4b6b7129e87de2dde155bddaf4f1d15d5e7ebc7aca43f'
const WHITE = [250, 250, 250, 255]
const RED = [235, 45, 45, 255]
const YELLOW_LAT45 = [250, 220, 30, 255]
const ALT_CENTER = [250, 230, 40, 255]

async function ready(page: Page): Promise<void> {
  await page.getByTestId('panorama-panel').waitFor()
  await waitAttr(page, 'panorama-panel', 'hydrated', 'true')
  await waitAttr(page, 'panorama-canvas', 'rendered', 'true')
}

async function applyView(page: Page, yaw: string, pitch: string, fov: string): Promise<void> {
  await page.getByTestId('view-yaw-input').fill(yaw)
  await page.getByTestId('view-pitch-input').fill(pitch)
  await page.getByTestId('view-fov-input').fill(fov)
  await page.getByTestId('view-apply').click()
}

async function dragCanvas(
  page: Page,
  offsetX: number,
  offsetY: number,
): Promise<{ yaw: number; pitch: number }> {
  const canvas = page.getByTestId('panorama-canvas')
  const box = await canvas.boundingBox()
  assert.ok(box)
  const startX = box.x + box.width / 2
  const startY = box.y + box.height / 2
  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX + offsetX, startY + offsetY, { steps: 10 })
  await page.mouse.up()
  await page.waitForFunction(
    () => document.querySelector('[data-testid="panorama-panel"]')?.getAttribute('data-yaw') !== '0',
  )
  return {
    yaw: Number(await attr(page, 'panorama-panel', 'yaw')),
    pitch: Number(await attr(page, 'panorama-panel', 'pitch')),
  }
}

async function verifyCameraEditing(page: Page): Promise<void> {
  await ready(page)
  assert.equal(await attr(page, 'camera-panel', 'enabled'), 'false')
  assert.equal(await attr(page, 'camera-panel', 'camera'), 'panavision_dxl2')
  assert.equal(await attr(page, 'camera-panel', 'lens'), 'arri_signature_prime')
  assert.equal(await attr(page, 'camera-panel', 'focal'), '50')
  assert.equal(await attr(page, 'camera-panel', 'aperture'), '4')
  assert.equal(await text(page, 'camera-prompt'), '合成主体：黄昏湖畔场景')
  assert.equal(await text(page, 'camera-value'), 'Panavision DXL2')
  assert.equal(await text(page, 'lens-value'), 'ARRI Signature Prime')
  assert.equal(await text(page, 'focal-value'), '50mm')
  assert.equal(await text(page, 'aperture-value'), 'f/4')

  await page.getByTestId('camera-enabled').check()
  await waitAttr(page, 'camera-panel', 'enabled', 'true')
  assert.match(await text(page, 'camera-prompt'), /Panavision DXL2/)
  assert.match(await text(page, 'camera-prompt'), /50mm standard/)

  await page.getByTestId('camera-next').click()
  await waitAttr(page, 'camera-panel', 'camera', 'arri_alexa_mini_lf')
  assert.equal(await text(page, 'camera-value'), 'ARRI ALEXA Mini LF')
  assert.match(await text(page, 'camera-prompt'), /ARRI ALEXA Mini LF/)
  await page.getByTestId('camera-prev').click()
  await waitAttr(page, 'camera-panel', 'camera', 'panavision_dxl2')

  await page.getByTestId('lens-next').click()
  await waitAttr(page, 'camera-panel', 'lens', 'cooke_s7i')
  assert.equal(await text(page, 'lens-value'), 'Cooke S7/i')
  assert.match(await text(page, 'camera-prompt'), /Cooke S7\/i/)
  await page.getByTestId('lens-prev').click()
  await waitAttr(page, 'camera-panel', 'lens', 'arri_signature_prime')

  await page.getByTestId('focal-next').click()
  await waitAttr(page, 'camera-panel', 'focal', '65')
  assert.equal(await text(page, 'focal-value'), '65mm')
  assert.match(await text(page, 'focal-description'), /中焦/)
  await page.getByTestId('aperture-next').click()
  await waitAttr(page, 'camera-panel', 'aperture', '5.6')
  assert.equal(await text(page, 'aperture-value'), 'f/5.6')
  assert.match(await text(page, 'aperture-description'), /中光圈/)

  const prompt = await text(page, 'camera-prompt')
  assert.match(prompt, /^合成主体：黄昏湖畔场景, /)
  assert.match(prompt, /Panavision DXL2/)
  assert.match(prompt, /ARRI Signature Prime/)
  assert.match(prompt, /65mm short-telephoto/)
  assert.match(prompt, /f\/5\.6, balanced depth of field/)
  assert.match(prompt, /focal: 65mm · aperture: f\/5\.6/)
  assert.match(prompt, /do not add any physical camera/)

  await page.getByTestId('camera-enabled').uncheck()
  await waitAttr(page, 'camera-panel', 'enabled', 'false')
  assert.equal(await text(page, 'camera-prompt'), '合成主体：黄昏湖畔场景')
  await page.getByTestId('camera-enabled').check()
  await waitAttr(page, 'camera-panel', 'enabled', 'true')
  assert.equal(await attr(page, 'camera-panel', 'focal'), '65')
  assert.equal(await attr(page, 'camera-panel', 'aperture'), '5.6')
}

test('摄像机面板：逐项编辑机型、镜头、焦距、光圈与提示词附加', { timeout: 90000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    const primary = await page.getByTestId('panorama-canvas').boundingBox()
    assert.ok(
      primary && primary.y >= 0 && primary.y < page.viewportSize()!.height * 0.25,
      '首屏直接显示工作区',
    )
    await verifyCameraEditing(page)
    await applyView(page, '90', '0', '60')
    await waitView(page, 90, 0, 60)
    await waitCenterPixel(page, RED)
    await page.getByTestId('camera-panel').screenshot({
      path: active.screenshotPath('camera-panel.png'),
    })
    await page.screenshot({
      path: active.screenshotPath('panorama-lab.png'),
      fullPage: true,
    })
    await active.verifyWorkspace(page)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

async function verifyDragAndZoom(page: Page): Promise<void> {
  await ready(page)
  assert.equal(await attr(page, 'panorama-panel', 'source'), GRID_KEY)
  assert.equal(await storageRaw(page, GRID_KEY), null)
  await waitCenterPixel(page, WHITE)
  assert.equal(await page.getByTestId('view-yaw-input').inputValue(), '0')
  assert.equal(await page.getByTestId('view-pitch-input').inputValue(), '0')
  assert.equal(await page.getByTestId('view-fov-input').inputValue(), '60')

  const dragged = await dragCanvas(page, -90, 30)
  assert.ok(dragged.yaw > 0, `拖拽应使 yaw 增大：${dragged.yaw}`)
  assert.ok(dragged.pitch > 0, `拖拽应使 pitch 增大：${dragged.pitch}`)
  const rawAfterDrag = await storageRaw(page, GRID_KEY)
  assert.ok(rawAfterDrag !== null)
  assert.deepEqual(JSON.parse(rawAfterDrag) as unknown, {
    version: 1,
    sourceKey: GRID_KEY,
    view: { yaw: dragged.yaw, pitch: dragged.pitch, fov: 60 },
  })
  await page.waitForFunction(
    ([yaw, pitch]) =>
      document.querySelector<HTMLInputElement>('[data-testid="view-yaw-input"]')?.value === yaw &&
      document.querySelector<HTMLInputElement>('[data-testid="view-pitch-input"]')?.value === pitch,
    [String(dragged.yaw), String(dragged.pitch)] as const,
  )

  const canvasBox = await page.getByTestId('panorama-canvas').boundingBox()
  assert.ok(canvasBox)
  await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2)
  await page.mouse.wheel(0, 240)
  await page.waitForFunction(
    () => Number(document.querySelector('[data-testid="panorama-panel"]')?.getAttribute('data-fov')) > 60,
  )
  const fovAfterWheel = Number(await attr(page, 'panorama-panel', 'fov'))
  assert.ok(fovAfterWheel > 60)
  await page.getByTestId('panorama-zoom-in').click()
  await page.waitForFunction(
    ([before]) =>
      Number(document.querySelector('[data-testid="panorama-panel"]')?.getAttribute('data-fov')) < before,
    [fovAfterWheel] as const,
  )
}

async function verifyViewInputAndRejections(page: Page): Promise<void> {
  await applyView(page, '90', '0', '60')
  await waitMessage(page, 'view-apply-message', 'ok', '已应用视角')
  assert.match(await text(page, 'view-apply-message'), /yaw 90° · pitch 0° · fov 60°/)
  await waitView(page, 90, 0, 60)
  await waitCenterPixel(page, RED)

  await applyView(page, '0', '45', '60')
  await waitView(page, 0, 45, 60)
  await waitCenterPixel(page, YELLOW_LAT45)

  await applyView(page, '30', '-10', '50')
  await waitView(page, 30, -10, 50)
  const savedRaw = await storageRaw(page, GRID_KEY)
  assert.deepEqual(JSON.parse(savedRaw ?? '{}') as unknown, {
    version: 1,
    sourceKey: GRID_KEY,
    view: { yaw: 30, pitch: -10, fov: 50 },
  })

  await applyView(page, '181', '0', '60')
  await waitMessage(page, 'view-apply-message', 'error', 'yaw 必须在 -180～180 之间')
  assert.match(await text(page, 'view-apply-message'), /旧记录保持不变/)
  assert.equal(await attr(page, 'panorama-panel', 'yaw'), '30')
  assert.equal(await storageRaw(page, GRID_KEY), savedRaw)

  await applyView(page, '0', '0', '20')
  await waitMessage(page, 'view-apply-message', 'error', 'fov 必须在 25～110 之间')
  assert.equal(await attr(page, 'panorama-panel', 'fov'), '50')
  assert.equal(await storageRaw(page, GRID_KEY), savedRaw)

  await applyView(page, 'abc', '0', '60')
  await waitMessage(page, 'view-apply-message', 'error', 'yaw 必须在 -180～180 之间')
  assert.equal(await storageRaw(page, GRID_KEY), savedRaw)
}

async function verifyRestoreAndSourceIsolation(page: Page): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitView(page, 30, -10, 50)
  await waitAttr(page, 'panorama-canvas', 'rendered', 'true')
  assert.equal(await attr(page, 'panorama-panel', 'source'), GRID_KEY)
  assert.equal(await page.getByTestId('view-yaw-input').inputValue(), '30')
  assert.equal(await page.getByTestId('view-pitch-input').inputValue(), '-10')
  assert.equal(await page.getByTestId('view-fov-input').inputValue(), '50')
  const gridRawBefore = await storageRaw(page, GRID_KEY)
  assert.ok(gridRawBefore !== null)

  const secondPage = await page.context().newPage()
  try {
    await secondPage.goto(page.url(), { waitUntil: 'domcontentloaded' })
    await waitView(secondPage, 30, -10, 50)
    await waitAttr(secondPage, 'panorama-canvas', 'rendered', 'true')
    assert.equal(await storageRaw(secondPage, GRID_KEY), gridRawBefore)
  } finally {
    await secondPage.close()
  }

  await page.getByTestId('panorama-source-select').selectOption(ALT_KEY)
  await page.getByTestId('panorama-replace-source').click()
  await waitAttr(page, 'panorama-panel', 'source', ALT_KEY)
  await waitMessage(page, 'panorama-source-message', 'ok', '已替换图源：grid-alt.png')
  assert.match(await text(page, 'panorama-source-message'), /未找到视角记录，使用默认视角/)
  await waitView(page, 0, 0, 60)
  await waitCenterPixel(page, ALT_CENTER)
  assert.equal(await storageRaw(page, ALT_KEY), null)
  assert.equal(await storageRaw(page, GRID_KEY), gridRawBefore)

  await applyView(page, '90', '0', '60')
  await waitView(page, 90, 0, 60)
  await waitCenterPixel(page, [30, 220, 230, 255])
  const altRaw = await storageRaw(page, ALT_KEY)
  assert.ok(altRaw !== null)
  assert.deepEqual(JSON.parse(altRaw) as unknown, {
    version: 1,
    sourceKey: ALT_KEY,
    view: { yaw: 90, pitch: 0, fov: 60 },
  })
  assert.equal(await storageRaw(page, GRID_KEY), gridRawBefore)

  await page.getByTestId('panorama-source-select').selectOption(GRID_KEY)
  await page.getByTestId('panorama-replace-source').click()
  await waitAttr(page, 'panorama-panel', 'source', GRID_KEY)
  await waitMessage(page, 'panorama-source-message', 'ok', '已替换图源：grid.png，恢复该图源保存的视角')
  await waitView(page, 30, -10, 50)
  await waitAttr(page, 'panorama-canvas', 'rendered', 'true')
  assert.equal(await storageRaw(page, GRID_KEY), gridRawBefore)
  assert.equal(await storageRaw(page, ALT_KEY), altRaw)
  await page.getByTestId('panorama-panel').screenshot({
    path: activeHarness().screenshotPath('panorama-restored.png'),
  })
}

async function verifyExportImport(page: Page): Promise<void> {
  await page.getByTestId('view-export').click()
  await waitMessage(page, 'view-export-message', 'ok', '已导出 grid.png 的视角参数')
  const exportedText = await text(page, 'view-export-json')
  const exported = JSON.parse(exportedText) as Record<string, unknown>
  assert.deepEqual(exported, {
    app: 'optisensus-panorama-view',
    version: 1,
    sourceKey: GRID_KEY,
    sourceDigest: GRID_DIGEST,
    view: { yaw: 30, pitch: -10, fov: 50 },
  })

  await applyView(page, '-40', '15', '70')
  await waitView(page, -40, 15, 70)
  const modifiedRaw = await storageRaw(page, GRID_KEY)
  await page.getByTestId('view-import-json').fill(exportedText)
  await page.getByTestId('view-import').click()
  await waitMessage(page, 'view-import-message', 'ok', '已按图源 grid.png 回读视角参数')
  assert.match(await text(page, 'view-import-message'), /yaw 30° · pitch -10° · fov 50°/)
  await waitView(page, 30, -10, 50)
  await waitAttr(page, 'panorama-canvas', 'rendered', 'true')
  const restoredRaw = await storageRaw(page, GRID_KEY)
  assert.notEqual(restoredRaw, modifiedRaw)
  assert.deepEqual(JSON.parse(restoredRaw ?? '{}') as unknown, {
    version: 1,
    sourceKey: GRID_KEY,
    view: { yaw: 30, pitch: -10, fov: 50 },
  })

  const rejectedCases: Array<[Record<string, unknown>, string]> = [
    [{ ...exported, sourceKey: ALT_KEY }, '视角参数的图源与当前图源不一致'],
    [{ ...exported, sourceDigest: ALT_DIGEST }, '视角参数的图源摘要与当前图源不一致'],
    [{ ...exported, view: { yaw: 181, pitch: 0, fov: 60 } }, 'yaw 必须在 -180～180 之间'],
    [
      { ...exported, view: { yaw: 0, pitch: 0, fov: 60, zoom: 1 } },
      '视角参数必须是包含 yaw、pitch、fov 的对象',
    ],
  ]
  for (const [payload, reason] of rejectedCases) {
    await page.getByTestId('view-import-json').fill(JSON.stringify(payload))
    await page.getByTestId('view-import').click()
    await waitMessage(page, 'view-import-message', 'error', `拒绝导入：${reason}`)
    const message = await text(page, 'view-import-message')
    assert.match(message, /旧记录保持不变/)
    assert.equal(await storageRaw(page, GRID_KEY), restoredRaw)
    assert.equal(await attr(page, 'panorama-panel', 'yaw'), '30')
    assert.equal(await attr(page, 'panorama-panel', 'fov'), '50')
  }
  await page.getByTestId('view-import-json').fill('{bad json')
  await page.getByTestId('view-import').click()
  await waitMessage(page, 'view-import-message', 'error', '不是合法 JSON')
  assert.equal(await storageRaw(page, GRID_KEY), restoredRaw)
}

test(
  '全景视角：拖拽与缩放、按图源保存恢复、替换图源隔离、导出回读与非法参数保护',
  { timeout: 90000 },
  async () => {
    const active = activeHarness()
    const { context, page, blocked } = await active.openPage()
    try {
      await verifyDragAndZoom(page)
      await verifyViewInputAndRejections(page)
      await verifyRestoreAndSourceIsolation(page)
      await verifyExportImport(page)
      assert.deepEqual(blocked, [])
    } finally {
      await context.close()
    }
  },
)

test('2:1 图像导入选择：可作为全景图或普通图片，全景节点保留等距柱状投影', { timeout: 90000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await ready(page)
    const fileInput = page.getByTestId('import-file')
    await fileInput.setInputFiles(active.fixturePath('grid.png'))
    await page.getByTestId('import-choice').waitFor()
    await waitMessage(page, 'import-file-summary', 'info', '检测到 2:1 图像')
    const summary = await text(page, 'import-file-summary')
    assert.match(summary, /1024×512/)
    assert.match(summary, /grid\.png/)
    await page.getByTestId('import-as-panorama').waitFor()
    await page.getByTestId('import-as-image').waitFor()
    await page.getByTestId('import-choice-panel').screenshot({
      path: active.screenshotPath('import-choice.png'),
    })

    await page.getByTestId('import-as-panorama').click()
    await page.getByTestId('imported-item-1').waitFor()
    assert.equal(await attr(page, 'imported-item-1', 'type'), 'panorama')
    assert.equal(await attr(page, 'imported-item-1', 'width'), '340')
    assert.equal(await attr(page, 'imported-item-1', 'height'), '170')
    assert.equal(await attr(page, 'imported-item-1', 'projection'), 'equirectangular')
    assert.match(await text(page, 'imported-item-1'), /grid\.png/)
    await waitMessage(page, 'import-file-summary', 'ok', '已作为全景图导入')
    assert.equal(await page.getByTestId('import-choice').count(), 0)

    await fileInput.setInputFiles(active.fixturePath('grid-alt.png'))
    await page.getByTestId('import-choice').waitFor()
    await waitMessage(page, 'import-file-summary', 'info', 'grid-alt.png')
    await page.getByTestId('import-as-image').click()
    await page.getByTestId('imported-item-2').waitFor()
    assert.equal(await attr(page, 'imported-item-2', 'type'), 'image')
    assert.equal(await attr(page, 'imported-item-2', 'width'), '240')
    assert.equal(await attr(page, 'imported-item-2', 'height'), '120')
    assert.equal(await attr(page, 'imported-item-2', 'projection'), '')
    assert.match(await text(page, 'imported-item-2'), /grid-alt\.png/)
    await waitMessage(page, 'import-file-summary', 'ok', '已作为普通图片导入')
    assert.equal(await attr(page, 'imported-item-1', 'type'), 'panorama')
    await page.getByTestId('import-choice-panel').screenshot({
      path: active.screenshotPath('imported-nodes.png'),
    })
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

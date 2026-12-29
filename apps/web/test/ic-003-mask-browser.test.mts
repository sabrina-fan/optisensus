import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Locator, Page } from '@playwright/test'
import { attr, switchMode, waitAttr, waitText } from './support/ic-003-media-lab-harness.mts'
import { installMediaLab } from './support/ic-003-media-lab-runner.mts'

const activeHarness = installMediaLab()

type PixelSample = { painted: number[]; untouched: number[] }

async function sampleImage(locator: Locator): Promise<PixelSample> {
  return locator.evaluate((element) => {
    const image = element as HTMLImageElement
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context2d = canvas.getContext('2d')
    if (!context2d) return { painted: [0, 0, 0, 0], untouched: [0, 0, 0, 0] }
    context2d.drawImage(image, 0, 0)
    return {
      painted: Array.from(context2d.getImageData(55, 38, 1, 1).data),
      untouched: Array.from(context2d.getImageData(10, 10, 1, 1).data),
    }
  })
}

async function clickMaskPoint(
  page: Page,
  naturalX: number,
  naturalY: number,
): Promise<{ x: number; y: number }> {
  const canvas = page.getByTestId('mask-canvas')
  const box = await canvas.boundingBox()
  if (!box) throw new Error('蒙版画布不可见')
  const width = Number(await canvas.getAttribute('width'))
  const height = Number(await canvas.getAttribute('height'))
  return {
    x: box.x + (naturalX / width) * box.width,
    y: box.y + (naturalY / height) * box.height,
  }
}

async function paintMaskStroke(
  page: Page,
  from: readonly [number, number],
  to: readonly [number, number],
): Promise<void> {
  const start = await clickMaskPoint(page, from[0], from[1])
  const end = await clickMaskPoint(page, to[0], to[1])
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
}

async function waitPixelCount(page: Page, previous = 0): Promise<void> {
  await page.waitForFunction((before) => {
    const count = Number(
      document.querySelector('[data-testid="mask-pixel-count"]')?.getAttribute('data-count'),
    )
    return before === 0 ? count > 0 : count < before
  }, previous)
}

async function verifyZoomAndPaint(page: Page): Promise<{ paintedCount: number; maskPixel: number[] }> {
  await waitText(page, 'mask-image-size', '200 × 120 px')
  await page.getByTestId('mask-canvas').waitFor()
  await page.getByTestId('mask-zoom-200').click()
  await waitAttr(page, 'mask-stage', 'zoom', '2')
  const zoomedBox = await page.getByTestId('mask-canvas').boundingBox()
  assert.ok(zoomedBox)
  assert.ok(Math.abs(zoomedBox.width - 400) < 2)
  assert.ok(Math.abs(zoomedBox.height - 240) < 2)

  await paintMaskStroke(page, [40, 30], [70, 45])
  await waitPixelCount(page)
  const paintedCount = Number(await attr(page, 'mask-pixel-count', 'count'))
  assert.ok(paintedCount > 100)
  assert.ok(Number(await attr(page, 'mask-readout', 'alpha')) > 0)
  const maskPixel = await page.getByTestId('mask-canvas').evaluate((element) => {
    const context2d = (element as HTMLCanvasElement).getContext('2d')
    return context2d ? Array.from(context2d.getImageData(55, 38, 1, 1).data) : [0, 0, 0, 0]
  })
  assert.ok((maskPixel[3] ?? 0) > 0)
  assert.ok((maskPixel[2] ?? 0) > (maskPixel[0] ?? 0))
  assert.equal(await page.getByTestId('mask-undo').isDisabled(), false)
  return { paintedCount, maskPixel }
}

async function verifyComposite(page: Page, maskPixel: number[]): Promise<void> {
  const originalPixels = await sampleImage(page.getByTestId('mask-stage').locator('img'))
  await page.getByTestId('mask-marked-button').click()
  await page.getByTestId('mask-marked').waitFor()
  assert.equal(await attr(page, 'mask-marked', 'width'), '200')
  assert.equal(await attr(page, 'mask-marked', 'height'), '120')
  await page.waitForFunction(() => {
    const image = document.querySelector('[data-testid="mask-marked"]') as HTMLImageElement | null
    return image !== null && image.complete && image.naturalWidth === 200
  })
  const markedPixels = await sampleImage(page.getByTestId('mask-marked'))
  assert.equal(markedPixels.painted[3], 255)
  assert.notDeepEqual(markedPixels.painted, originalPixels.painted)
  assert.notDeepEqual(markedPixels.painted, maskPixel)
  assert.deepEqual(markedPixels.untouched, originalPixels.untouched)
}

async function verifyUndoRedoAndErase(page: Page, paintedCount: number): Promise<void> {
  const untouched = await clickMaskPoint(page, 10, 10)
  await page.mouse.move(untouched.x, untouched.y)
  await page.waitForFunction(
    () => document.querySelector('[data-testid="mask-readout"]')?.getAttribute('data-alpha') === '0',
  )
  await page.getByTestId('mask-undo').click()
  await waitAttr(page, 'mask-pixel-count', 'count', '0')
  assert.equal(await page.getByTestId('mask-marked').count(), 0)
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-testid="mask-redo"]') as HTMLButtonElement | null
    return button !== null && !button.disabled
  })
  await page.getByTestId('mask-redo').click()
  await waitAttr(page, 'mask-pixel-count', 'count', String(paintedCount))

  await page.getByTestId('mask-mode-erase').click()
  await page.getByTestId('mask-brush-size').fill('80')
  await paintMaskStroke(page, [40, 30], [70, 45])
  await waitPixelCount(page, paintedCount)
  const erasedCount = Number(await attr(page, 'mask-pixel-count', 'count'))
  assert.ok(erasedCount < paintedCount)
}

async function verifySwitchClears(page: Page): Promise<void> {
  await page.getByTestId('mask-switch-source').click()
  await waitText(page, 'mask-image-name', 'mask-sample-2.png')
  await waitText(page, 'mask-image-size', '160 × 100 px')
  assert.equal(await attr(page, 'mask-panel', 'source'), 'alt')
  assert.equal(await attr(page, 'mask-stage', 'zoom'), '1')
  assert.equal(await attr(page, 'mask-pixel-count', 'count'), '0')
  assert.equal(await page.getByTestId('mask-marked').count(), 0)
  assert.equal(await page.getByTestId('mask-undo').isDisabled(), true)
  assert.equal(await page.getByTestId('mask-redo').isDisabled(), true)
  const newCanvas = page.getByTestId('mask-canvas')
  assert.equal(await newCanvas.getAttribute('width'), '160')
  assert.equal(await newCanvas.getAttribute('height'), '100')
  const clearedPixel = await newCanvas.evaluate((element) => {
    const context2d = (element as HTMLCanvasElement).getContext('2d')
    return context2d ? Array.from(context2d.getImageData(55, 38, 1, 1).data) : [1, 1, 1, 1]
  })
  assert.equal(clearedPixel[3], 0)
}

async function verifyRepaint(page: Page): Promise<void> {
  await page.getByTestId('mask-mode-paint').click()
  await page.getByTestId('mask-brush-size').fill('24')
  await paintMaskStroke(page, [70, 45], [95, 60])
  await waitPixelCount(page)
  assert.ok(Number(await attr(page, 'mask-readout', 'alpha')) > 0)
  await page.getByTestId('mask-marked-button').click()
  await page.getByTestId('mask-marked').waitFor()
  assert.equal(await attr(page, 'mask-marked', 'width'), '160')
  assert.equal(await attr(page, 'mask-marked', 'height'), '100')
}

test('蒙版：缩放绘制按原图像素、撤销擦除、读取像素、合成预览与切换清空', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await switchMode(page, 'mask')
    const { paintedCount, maskPixel } = await verifyZoomAndPaint(page)
    await verifyComposite(page, maskPixel)
    await verifyUndoRedoAndErase(page, paintedCount)
    await verifySwitchClears(page)
    await verifyRepaint(page)
    await page.getByTestId('mask-panel').screenshot({ path: active.screenshotPath('mask.png') })
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

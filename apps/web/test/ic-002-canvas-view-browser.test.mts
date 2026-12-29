import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import {
  attr,
  dragMouse,
  surfacePoint,
  waitAttr,
  waitCanvasReady,
} from './support/ic-002-canvas-lab-harness.mts'
import { installCanvasLab } from './support/ic-002-canvas-lab-runner.mts'
import type { CanvasLabHarness } from './support/ic-002-canvas-lab-harness.mts'

const activeHarness = installCanvasLab()

async function verifyDragSnapAndHistory(page: Page, active: CanvasLabHarness): Promise<void> {
  await waitCanvasReady(page)
  assert.equal(await attr(page, 'canvas-summary', 'nodes'), '5')
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'false')
  assert.equal(await attr(page, 'canvas-node-text-1', 'x'), '40')
  assert.equal(await attr(page, 'canvas-node-text-1', 'y'), '60')

  const start = await surfacePoint(page, { x: 170, y: 120 })
  const end = { x: start.x + 737, y: start.y + 10 }
  await dragMouse(page, start, end, async () => {
    await waitAttr(page, 'canvas-node-text-1', 'x', '780')
    await waitAttr(page, 'canvas-node-text-1', 'y', '70')
    await page.getByTestId('alignment-guide-vertical').waitFor()
    assert.equal(await attr(page, 'alignment-guide-vertical', 'coordinate'), '1040')
    assert.equal(await page.getByTestId('alignment-guide-horizontal').count(), 0)
    await page.screenshot({ path: active.screenshotPath('canvas-snap.png'), fullPage: true })
  })
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="alignment-guide-vertical"]').length === 0,
  )
  assert.equal(await attr(page, 'canvas-node-text-1', 'x'), '780')
  assert.equal(await attr(page, 'canvas-node-text-1', 'y'), '70')
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'true')
  assert.equal(await attr(page, 'canvas-summary', 'can-redo'), 'false')

  await page.getByTestId('undo-button').click()
  await waitAttr(page, 'canvas-node-text-1', 'x', '40')
  await waitAttr(page, 'canvas-node-text-1', 'y', '60')
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'false')
  assert.equal(await attr(page, 'canvas-summary', 'can-redo'), 'true')
  await page.getByTestId('redo-button').click()
  await waitAttr(page, 'canvas-node-text-1', 'x', '780')
  await waitAttr(page, 'canvas-node-text-1', 'y', '70')
}

async function verifyZoomPan(page: Page): Promise<void> {
  const box = await page.getByTestId('canvas-surface').boundingBox()
  assert.ok(box)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, -100)
  await page.waitForFunction(
    () =>
      Math.abs(
        Number(document.querySelector('[data-testid="canvas-summary"]')?.getAttribute('data-zoom')) - 1.1,
      ) < 0.001,
  )
  assert.ok(Number(await attr(page, 'canvas-summary', 'viewport-x')) < 0)
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'false')
  await page.getByTestId('zoom-reset').click()
  await waitAttr(page, 'canvas-summary', 'zoom', '1')
  await waitAttr(page, 'canvas-summary', 'viewport-x', '0')
  await waitAttr(page, 'canvas-summary', 'viewport-y', '0')

  await page.getByTestId('zoom-in').click()
  await waitAttr(page, 'canvas-summary', 'zoom', '1.2')
  await page.getByTestId('zoom-reset').click()
  await waitAttr(page, 'canvas-summary', 'zoom', '1')

  await page.getByTestId('tool-pan').click()
  await waitAttr(page, 'canvas-surface', 'tool', 'pan')
  const from = await surfacePoint(page, { x: 600, y: 300 })
  await dragMouse(page, from, { x: from.x + 120, y: from.y + 60 })
  await waitAttr(page, 'canvas-summary', 'viewport-x', '120')
  await waitAttr(page, 'canvas-summary', 'viewport-y', '60')
  await page.getByTestId('tool-select').click()
  await waitAttr(page, 'canvas-surface', 'tool', 'select')
  await page.getByTestId('zoom-reset').click()
  await waitAttr(page, 'canvas-summary', 'viewport-x', '0')
}

async function verifyMinimapAndMarquee(page: Page, active: CanvasLabHarness): Promise<void> {
  await page.getByTestId('minimap-toggle').click()
  const minimap = page.getByTestId('minimap')
  await minimap.waitFor()
  await page.getByTestId('minimap-viewport').waitFor()
  const mapBox = await minimap.boundingBox()
  assert.ok(mapBox)
  await page.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2)
  await page.waitForFunction(
    () =>
      Number(document.querySelector('[data-testid="canvas-summary"]')?.getAttribute('data-viewport-x')) > 0,
  )
  await page.screenshot({ path: active.screenshotPath('minimap.png'), fullPage: true })
  await page.getByTestId('zoom-reset').click()
  await waitAttr(page, 'canvas-summary', 'viewport-x', '0')
  await waitAttr(page, 'canvas-summary', 'viewport-y', '0')

  const start = await surfacePoint(page, { x: 20, y: 40 })
  const end = await surfacePoint(page, { x: 320, y: 360 })
  await dragMouse(page, start, end, async () => {
    await page.getByTestId('selection-box').waitFor()
    await page.screenshot({ path: active.screenshotPath('marquee.png'), fullPage: true })
  })
  await waitAttr(page, 'canvas-summary', 'selected', '2')
  assert.equal(await attr(page, 'canvas-node-text-1', 'selected'), 'true')
  assert.equal(await attr(page, 'canvas-node-audio-1', 'selected'), 'true')
  assert.equal(await attr(page, 'canvas-node-image-1', 'selected'), 'false')
  assert.equal(await page.getByTestId('selection-box').count(), 0)
  await page.keyboard.press('Escape')
  await waitAttr(page, 'canvas-summary', 'selected', '0')
  assert.equal(await attr(page, 'canvas-node-text-1', 'selected'), 'false')
}

test('画布视图：拖拽吸附参考线与撤销重做', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await verifyDragSnapAndHistory(page, active)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('画布视图：滚轮缩放、平移、小地图与框选', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await waitCanvasReady(page)
    const primary = await page.getByTestId('canvas-surface').boundingBox()
    assert.ok(
      primary && primary.y >= 0 && primary.y < page.viewportSize()!.height * 0.2,
      '首屏直接显示工作区',
    )
    await page.screenshot({ path: active.screenshotPath('canvas-lab.png'), fullPage: true })
    await verifyZoomPan(page)
    await verifyMinimapAndMarquee(page, active)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('画布工作区：换宽及切换主题保留工具焦点、节点坐标和视口', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await waitCanvasReady(page)
    const surface = page.getByTestId('canvas-surface')
    const original = await surface.elementHandle()
    const pan = page.getByTestId('tool-pan')
    await pan.press('Enter')
    await waitAttr(page, 'canvas-surface', 'tool', 'pan')
    await page.getByTestId('zoom-in').press('Enter')
    await waitAttr(page, 'canvas-summary', 'zoom', '1.2')
    const before = await attr(page, 'canvas-summary', 'viewport-x')
    const from = await surfacePoint(page, { x: 600, y: 300 })
    await dragMouse(page, from, { x: from.x + 120, y: from.y + 60 })
    const x = await attr(page, 'canvas-summary', 'viewport-x')
    const y = await attr(page, 'canvas-summary', 'viewport-y')
    assert.notEqual(x, before)
    await pan.focus()
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
        await page.waitForFunction((theme) => document.documentElement.dataset.theme === theme, colorScheme)
        await page.evaluate(async () => {
          await document.fonts.ready
          window.scrollTo(0, 0)
          await new Promise((resolve) => requestAnimationFrame(resolve))
        })
        assert.equal(
          await page.getByRole('region', { name: '节点画布' }).getByTestId('canvas-surface').count(),
          1,
        )
        assert.ok(await original?.evaluate((el) => el.isConnected))
        assert.ok(await pan.evaluate((el) => document.activeElement === el))
        assert.equal(await attr(page, 'canvas-summary', 'zoom'), '1.2')
        assert.equal(await attr(page, 'canvas-summary', 'viewport-x'), x)
        assert.equal(await attr(page, 'canvas-summary', 'viewport-y'), y)
        assert.equal(await attr(page, 'canvas-node-text-1', 'x'), '40')
        const box = await surface.boundingBox()
        assert.ok(box && box.x >= 0 && box.x + box.width <= width)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
        await page.screenshot({
          path: active.screenshotPath('editor-' + width + '-' + colorScheme + '.png'),
          fullPage: true,
          animations: 'disabled',
        })
      }
    }
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

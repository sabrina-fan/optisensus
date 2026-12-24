import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import {
  attr,
  dispatchPaste,
  dragMouse,
  surfacePoint,
  text,
  waitAttr,
  waitCanvasReady,
} from './support/ic-002-canvas-lab-harness.mts'
import { installCanvasLab } from './support/ic-002-canvas-lab-runner.mts'
import type { CanvasLabHarness } from './support/ic-002-canvas-lab-harness.mts'

const activeHarness = installCanvasLab()
const PASTE_TEXT = '第一行粘贴\n第二行粘贴'

async function verifyPasteUndoRedo(page: Page): Promise<void> {
  await waitCanvasReady(page)
  assert.equal(await attr(page, 'canvas-summary', 'nodes'), '5')
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'false')
  assert.equal(await attr(page, 'canvas-summary', 'can-redo'), 'false')
  await dispatchPaste(page, { text: PASTE_TEXT })
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  await page.getByTestId('canvas-node-text-2').waitFor()
  assert.match(await text(page, 'canvas-node-text-2'), /第一行粘贴[\s\S]*第二行粘贴/)
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'true')

  await page.getByTestId('undo-button').click()
  await waitAttr(page, 'canvas-summary', 'nodes', '5')
  assert.equal(await page.getByTestId('canvas-node-text-2').count(), 0)
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'false')
  assert.equal(await attr(page, 'canvas-summary', 'can-redo'), 'true')
  await page.getByTestId('redo-button').click()
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  await page.getByTestId('canvas-node-text-2').waitFor()

  await page.keyboard.press('Control+z')
  await waitAttr(page, 'canvas-summary', 'nodes', '5')
  await page.keyboard.press('Control+Shift+z')
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  await page.keyboard.press('Control+z')
  await waitAttr(page, 'canvas-summary', 'nodes', '5')
  await page.keyboard.press('Control+y')
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'true')
  assert.equal(await attr(page, 'canvas-summary', 'can-redo'), 'false')
}

async function verifyGroupingAndReload(page: Page, active: CanvasLabHarness): Promise<void> {
  await waitCanvasReady(page)
  await dispatchPaste(page, { text: PASTE_TEXT })
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  const start = await surfacePoint(page, { x: 20, y: 40 })
  const end = await surfacePoint(page, { x: 320, y: 360 })
  await dragMouse(page, start, end)
  await waitAttr(page, 'canvas-summary', 'selected', '2')

  await page.keyboard.press('Control+g')
  await waitAttr(page, 'canvas-summary', 'nodes', '7')
  await waitAttr(page, 'canvas-summary', 'groups', '1')
  await page.getByTestId('canvas-node-group-1').waitFor()
  assert.equal(await attr(page, 'canvas-node-text-1', 'group-id'), 'group-1')
  assert.equal(await attr(page, 'canvas-node-audio-1', 'group-id'), 'group-1')
  assert.equal(await attr(page, 'canvas-node-text-2', 'group-id'), '')
  assert.match(await text(page, 'canvas-status'), /已创建分组 group-1/)
  await page.screenshot({ path: active.screenshotPath('grouped.png'), fullPage: true })

  await page.keyboard.press('Control+z')
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  await waitAttr(page, 'canvas-summary', 'groups', '0')
  assert.equal(await attr(page, 'canvas-node-text-1', 'group-id'), '')
  await page.keyboard.press('Control+Shift+z')
  await waitAttr(page, 'canvas-summary', 'nodes', '7')
  await waitAttr(page, 'canvas-summary', 'groups', '1')
  assert.equal(await attr(page, 'canvas-node-audio-1', 'group-id'), 'group-1')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitCanvasReady(page)
  await waitAttr(page, 'canvas-summary', 'nodes', '7')
  await waitAttr(page, 'canvas-summary', 'groups', '1')
  await waitAttr(page, 'canvas-summary', 'selected', '0')
  assert.equal(await attr(page, 'canvas-summary', 'can-undo'), 'false')
  assert.equal(await attr(page, 'canvas-summary', 'can-redo'), 'false')
  assert.equal(await page.getByTestId('undo-button').isDisabled(), true)
  assert.equal(await page.getByTestId('redo-button').isDisabled(), true)
  assert.equal(await attr(page, 'canvas-node-text-1', 'group-id'), 'group-1')
  assert.equal(await attr(page, 'canvas-node-audio-1', 'group-id'), 'group-1')
  assert.match(await text(page, 'canvas-node-text-2'), /第一行粘贴[\s\S]*第二行粘贴/)
  assert.match(await text(page, 'canvas-status'), /已从本地存储恢复画布；编辑历史已重置/)
  await page.screenshot({ path: active.screenshotPath('reloaded.png'), fullPage: true })
}

async function verifySelectDeleteAndInternalCopy(page: Page): Promise<void> {
  await waitCanvasReady(page)
  await page.getByTestId('canvas-node-text-1').click()
  await waitAttr(page, 'canvas-summary', 'selected', '1')
  assert.equal(await attr(page, 'canvas-node-text-1', 'selected'), 'true')
  await page.keyboard.press('Control+a')
  await waitAttr(page, 'canvas-summary', 'selected', '5')
  await page.keyboard.press('Escape')
  await waitAttr(page, 'canvas-summary', 'selected', '0')

  await page.getByTestId('canvas-node-text-1').click()
  await waitAttr(page, 'canvas-summary', 'selected', '1')
  await page.evaluate(() => {
    const data = new DataTransfer()
    window.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
    window.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  })
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  await page.getByTestId('canvas-node-text-2').waitFor()
  assert.match(await text(page, 'canvas-status'), /已粘贴 1 个节点/)
  await page.keyboard.press('Control+z')
  await waitAttr(page, 'canvas-summary', 'nodes', '5')

  await page.getByTestId('canvas-node-text-1').click()
  await page.keyboard.press('Delete')
  await waitAttr(page, 'canvas-summary', 'nodes', '4')
  assert.equal(await page.getByTestId('canvas-node-text-1').count(), 0)
  await page.getByTestId('undo-button').click()
  await waitAttr(page, 'canvas-summary', 'nodes', '5')
  await page.getByTestId('canvas-node-text-1').waitFor()
}

test('历史：粘贴后 5→6→5→6 与撤销重做快捷键', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await verifyPasteUndoRedo(page)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('分组：框选文本与音频分组，撤销重做后重载保留分组并清空历史', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await verifyGroupingAndReload(page, active)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('快捷键：全选、取消选择、内部复制粘贴与删除撤销', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await verifySelectDeleteAndInternalCopy(page)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

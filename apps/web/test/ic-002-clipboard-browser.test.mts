import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { attr, dispatchPaste, text, waitAttr, waitCanvasReady } from './support/ic-002-canvas-lab-harness.mts'
import { installCanvasLab } from './support/ic-002-canvas-lab-runner.mts'
import type { CanvasLabHarness } from './support/ic-002-canvas-lab-harness.mts'

const activeHarness = installCanvasLab()
const PNG_BYTES = [137, 80, 78, 71, 13, 10, 26, 10]

async function verifyDeniedFallback(page: Page, active: CanvasLabHarness): Promise<void> {
  await waitCanvasReady(page)
  await page.getByTestId('paste-clipboard').click()
  await waitAttr(page, 'canvas-clipboard-status', 'state', 'error')
  const denied = await text(page, 'canvas-clipboard-status')
  assert.match(denied, /拒绝/)
  assert.match(denied, /手动输入/)
  assert.equal(await page.getByTestId('clipboard-file-input').count(), 1)
  await page.screenshot({ path: active.screenshotPath('clipboard-denied.png'), fullPage: true })

  await page.getByTestId('manual-text-input').fill('手动第一行\n手动第二行')
  await page.getByTestId('manual-text-add').click()
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  await page.getByTestId('canvas-node-text-2').waitFor()
  assert.match(await text(page, 'canvas-node-text-2'), /手动第一行[\s\S]*手动第二行/)
  await waitAttr(page, 'canvas-clipboard-status', 'state', 'ok')
  assert.match(await text(page, 'canvas-clipboard-status'), /已添加文本节点：手动第一行/)
  assert.equal(await page.getByTestId('manual-text-input').inputValue(), '')

  const fileInput = page.getByTestId('clipboard-file-input')
  await fileInput.setInputFiles({
    name: 'fallback-image.png',
    mimeType: 'image/png',
    buffer: Buffer.from(PNG_BYTES),
  })
  await waitAttr(page, 'canvas-summary', 'nodes', '7')
  await page.getByTestId('canvas-node-image-2').waitFor()
  assert.equal(await attr(page, 'canvas-node-image-2', 'node-type'), 'image')
  await waitAttr(page, 'canvas-clipboard-status', 'state', 'ok')
  assert.match(await text(page, 'canvas-clipboard-status'), /已添加 1 个媒体节点：fallback-image\.png/)
  await page.screenshot({ path: active.screenshotPath('clipboard-fallback.png'), fullPage: true })

  await fileInput.setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await waitAttr(page, 'canvas-clipboard-status', 'state', 'warning')
  assert.match(await text(page, 'canvas-clipboard-status'), /仅支持粘贴非空的图片和视频文件/)
  await waitAttr(page, 'canvas-summary', 'nodes', '7')
}

async function verifyReadAndMediaPaste(page: Page): Promise<void> {
  await waitCanvasReady(page)
  await page.getByTestId('paste-clipboard').click()
  await waitAttr(page, 'canvas-clipboard-status', 'state', 'ok')
  await waitAttr(page, 'canvas-summary', 'nodes', '6')
  await page.getByTestId('canvas-node-text-2').waitFor()
  assert.match(await text(page, 'canvas-node-text-2'), /剪贴板读取第一行[\s\S]*剪贴板读取第二行/)
  assert.match(await text(page, 'canvas-clipboard-status'), /已添加文本节点：剪贴板读取第一行/)

  await dispatchPaste(page, {
    files: [
      { name: 'paste-image.png', mimeType: 'image/png', bytes: PNG_BYTES },
      { name: 'paste-video.mp4', mimeType: 'video/mp4', bytes: [0, 0, 0, 24, 102, 116, 121, 112] },
    ],
  })
  await waitAttr(page, 'canvas-summary', 'nodes', '8')
  await page.getByTestId('canvas-node-image-2').waitFor()
  await page.getByTestId('canvas-node-video-2').waitFor()
  assert.equal(await attr(page, 'canvas-node-image-2', 'node-type'), 'image')
  assert.equal(await attr(page, 'canvas-node-video-2', 'node-type'), 'video')
  await waitAttr(page, 'canvas-clipboard-status', 'state', 'ok')
  const mediaMessage = await text(page, 'canvas-clipboard-status')
  assert.match(mediaMessage, /已添加 2 个媒体节点/)
  assert.match(mediaMessage, /paste-image\.png/)
  assert.match(mediaMessage, /paste-video\.mp4/)
}

test('剪贴板拒绝：显示错误并回退到文件选择与手动输入', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage({ clipboardDenied: true })
  try {
    await verifyDeniedFallback(page, active)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('剪贴板读取成功路径与合成媒体粘贴', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage({
    clipboardReadText: '剪贴板读取第一行\n剪贴板读取第二行',
  })
  try {
    await verifyReadAndMediaPaste(page)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

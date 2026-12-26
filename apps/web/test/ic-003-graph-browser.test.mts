import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { attr, text, waitAttr } from './support/ic-003-media-lab-harness.mts'
import { installMediaLab } from './support/ic-003-media-lab-runner.mts'

const activeHarness = installMediaLab()

async function verifyGraphConnections(page: Page): Promise<void> {
  await page.getByTestId('graph-panel').waitFor()
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '5')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '0')
  assert.equal(await attr(page, 'graph-summary', 'media'), '3')

  await page.getByTestId('graph-from').selectOption('audio-1:out')
  await page.getByTestId('graph-to').selectOption('image-1:in')
  await page.getByTestId('graph-connect').click()
  await waitAttr(page, 'graph-connect-message', 'state', 'error')
  assert.match(await text(page, 'graph-connect-message'), /拒绝连线.*不兼容/)
  assert.equal(await attr(page, 'graph-summary', 'edges'), '0')

  await page.getByTestId('graph-from').selectOption('video-1:out')
  await page.getByTestId('graph-to').selectOption('audio-1:in')
  await page.getByTestId('graph-connect').click()
  await waitAttr(page, 'graph-connect-message', 'state', 'ok')
  assert.match(await text(page, 'graph-connect-message'), /已连接：video-1 → audio-1（edge-1）/)
  await page.getByTestId('graph-edge-edge-1').waitFor()
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')

  await page.getByTestId('graph-connect').click()
  await waitAttr(page, 'graph-connect-message', 'state', 'error')
  assert.match(await text(page, 'graph-connect-message'), /拒绝连线：连线重复/)
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')

  await page.getByTestId('graph-to').selectOption('video-1:in')
  await page.getByTestId('graph-connect').click()
  await waitAttr(page, 'graph-connect-message', 'state', 'error')
  assert.match(await text(page, 'graph-connect-message'), /拒绝连线：节点不能连接到自身/)
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
}

async function verifyDeriveAndDelete(page: Page): Promise<void> {
  await page.getByTestId('graph-split-video-1').click()
  await page.getByTestId('graph-node-audio-extract-1').waitFor({ timeout: 30000 })
  await waitAttr(page, 'graph-split-result', 'state', 'ok')
  assert.match(await text(page, 'graph-split-result'), /48000 Hz/)
  assert.match(await text(page, 'graph-split-result'), /原视频节点保留/)
  await page.getByTestId('graph-edge-edge-audio-extract-1').waitFor()
  await page.getByTestId('graph-media-audio:extract-1').waitFor()
  const derivedNodeText = await text(page, 'graph-node-audio-extract-1')
  assert.match(derivedNodeText, /来源:video:cfr30/)
  assert.match(derivedNodeText, /ref:ref_synth_video/)
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '6')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '2')
  assert.equal(await attr(page, 'graph-summary', 'media'), '4')

  await page.getByTestId('graph-delete-video-1').click()
  await waitAttr(page, 'graph-delete-result', 'state', 'ok')
  const deleteResult = await text(page, 'graph-delete-result')
  assert.match(deleteResult, /仍被引用的原片：video:cfr30/)
  assert.match(deleteResult, /保留素材引用：ref_synth_video/)
  assert.match(deleteResult, /删除连线：edge-1、edge-audio-extract-1/)
  assert.equal(await page.getByTestId('graph-node-video-1').count(), 0)
  assert.equal(await page.getByTestId('graph-node-audio-extract-1').count(), 1)
  assert.equal(await page.getByTestId('graph-media-video:cfr30').count(), 1)
  assert.equal(await page.getByTestId('graph-media-audio:extract-1').count(), 1)
  assert.equal(await page.getByTestId('graph-edge-edge-1').count(), 0)
  assert.equal(await page.getByTestId('graph-edge-edge-audio-extract-1').count(), 0)
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '5')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '0')
  assert.equal(await attr(page, 'graph-summary', 'media'), '4')
}

test('图形：拒绝错误类型与重复连接，分离音轨并保护仍被引用的原片', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await verifyGraphConnections(page)
    await verifyDeriveAndDelete(page)
    await page.getByTestId('graph-panel').screenshot({ path: active.screenshotPath('graph.png') })
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

async function verifyDisconnect(page: Page): Promise<void> {
  await page.waitForLoadState('load')
  await page.getByTestId('graph-connect').click()
  const edge = page.getByTestId('graph-edge-edge-1')
  await edge.waitFor()
  await page.getByTestId('graph-split-video-1').click()
  const derived = page.getByTestId('graph-edge-edge-audio-extract-1')
  await derived.waitFor()
  await waitAttr(page, 'graph-split-result', 'state', 'ok')
  const nodes = page.getByTestId(/^graph-node-/)
  const media = page.getByTestId(/^graph-media-/)
  const originalNodes = await nodes.allTextContents()
  const originalMedia = await media.allTextContents()
  const name = '断开 video-1:out → audio-1:in'
  assert.match(await edge.innerText(), /video-1:out → audio-1:in/)
  await edge.getByRole('button', { name, exact: true }).click()
  await waitAttr(page, 'graph-summary', 'edges', '1')
  assert.match(await text(page, 'graph-connect-message'), /已断开.*edge-1/)
  await page.getByTestId('graph-panel').screenshot({ path: '../../.cache/qa-ui/graph-disconnect.png' })
  await page.reload()
  await derived.waitFor()
  assert.equal(await edge.count(), 0)
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
  assert.deepEqual(await nodes.allTextContents(), originalNodes)
  assert.deepEqual(await media.allTextContents(), originalMedia)

  await page.getByTestId('graph-connect').click()
  await waitAttr(page, 'graph-summary', 'edges', '2')
  await page.reload()
  await waitAttr(page, 'graph-summary', 'edges', '2')
  await page.getByRole('button', { name, exact: true }).waitFor()
  await derived.getByRole('button', { name: '断开 video-1:out → audio-extract-1:in' }).click()
  await waitAttr(page, 'graph-summary', 'edges', '1')
  assert.equal(await derived.count(), 0)
  await page.reload()
  await page.getByRole('button', { name, exact: true }).waitFor()
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
  assert.deepEqual(await nodes.allTextContents(), originalNodes)
  assert.deepEqual(await media.allTextContents(), originalMedia)
}

test('IC-003｜逐条断开、重载、重连，删除选中节点后按显示的端口连线', { timeout: 60000 }, async () => {
  const { context, page, blocked } = await activeHarness().openPage()
  try {
    await verifyDisconnect(page)
    await page.getByTestId('graph-delete-audio-1').click()
    assert.equal(await page.getByTestId('graph-from').inputValue(), 'video-1:out')
    assert.equal(await page.getByTestId('graph-to').inputValue(), 'image-1:in')
    await page.getByTestId('graph-connect').click()
    await waitAttr(page, 'graph-summary', 'edges', '1')
    await page.getByTestId('graph-delete-video-1').click()
    assert.equal(await page.getByTestId('graph-from').inputValue(), 'text-1:out')
    assert.equal(await page.getByTestId('graph-to').inputValue(), 'image-1:in')
    await page.getByTestId('graph-connect').click()
    await page.getByRole('button', { name: '断开 text-1:out → image-1:in' }).waitFor()
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { attr, dragBy, switchMode, text, waitAttr, waitText } from './support/ic-003-media-lab-harness.mts'
import { installMediaLab } from './support/ic-003-media-lab-runner.mts'

const activeHarness = installMediaLab()

async function verifyVideoSelection(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.querySelector('[data-testid="video-panel"]')?.getAttribute('data-ready') === 'true',
    undefined,
    { timeout: 30000 },
  )
  const durationText = await text(page, 'video-panel-duration')
  const duration = Number.parseFloat(durationText)
  assert.ok(Number.isFinite(duration) && duration > 1.9 && duration < 2.2)
  await waitAttr(page, 'video-trim-output-info', 'first', '0')
  await waitAttr(page, 'video-trim-output-info', 'last', '59')
  await waitAttr(page, 'video-trim-output-info', 'count', '60')

  await page.getByTestId('video-trim-cancel').click()
  await waitText(page, 'video-status', '已取消裁剪')
  const cancelText = await text(page, 'video-status')
  assert.match(cancelText, /原始视频 video-1 与 media:video:cfr30 保持完整/)
  assert.match(cancelText, /未创建派生节点/)
  assert.equal(await page.getByTestId('graph-node-video-trim-1').count(), 0)
  assert.equal(await attr(page, 'video-trim-selection', 'start'), '0.00')
  assert.equal(await attr(page, 'video-trim-selection', 'end'), '2.00')

  await page.getByTestId('video-start-input').fill('0.50')
  await page.getByTestId('video-end-input').fill('1.50')
  await waitAttr(page, 'video-trim-selection', 'start', '0.50')
  await waitAttr(page, 'video-trim-selection', 'end', '1.50')
  await waitAttr(page, 'video-trim-output-info', 'first', '15')
  await waitAttr(page, 'video-trim-output-info', 'last', '44')
  await waitAttr(page, 'video-trim-output-info', 'count', '30')
  assert.match(
    await text(page, 'video-trim-output-info'),
    /输出（本机模拟）：CFR30 帧 15–44（30 帧）· 时长 1\.00 s/,
  )

  await verifyVideoInvalidRanges(page)

  const trackBox = await page.getByTestId('video-trim-timeline').boundingBox()
  assert.ok(trackBox)
  await dragBy(page, 'video-trim-timeline-start', trackBox.width * (0.25 / duration))
  await page.waitForFunction(() => {
    const value = Number(
      document.querySelector('[data-testid="video-trim-selection"]')?.getAttribute('data-start'),
    )
    return value > 0.65 && value < 0.9
  })
  assert.equal(await attr(page, 'video-trim-selection', 'end'), '1.50')
  await page.getByTestId('video-start-input').fill('0.50')
  await waitAttr(page, 'video-trim-selection', 'start', '0.50')
  await waitAttr(page, 'video-trim-output-info', 'first', '15')
  await waitAttr(page, 'video-trim-output-info', 'last', '44')
}

async function verifyVideoInvalidRanges(page: Page): Promise<void> {
  await page.getByTestId('video-end-input').fill('2.50')
  await waitAttr(page, 'video-status', 'state', 'error')
  assert.match(await text(page, 'video-status'), /拒绝裁剪范围：结束时间不能超过媒体时长/)
  assert.equal(await attr(page, 'video-trim-selection', 'start'), '0.50')
  assert.equal(await attr(page, 'video-trim-selection', 'end'), '1.50')
  assert.equal(await attr(page, 'video-trim-output-info', 'first'), '15')
  assert.equal(await attr(page, 'video-trim-output-info', 'last'), '44')
  await page.getByTestId('video-start-input').fill('1.60')
  await waitText(page, 'video-status', '开始时间必须早于结束时间')
  assert.equal(await attr(page, 'video-trim-selection', 'start'), '0.50')
  assert.equal(await attr(page, 'video-trim-selection', 'end'), '1.50')
  await page.getByTestId('video-start-input').fill('1.20')
  await waitText(page, 'video-status', '裁剪区间至少 0.50 秒')
  await page.getByTestId('video-end-input').fill('')
  await waitText(page, 'video-status', '必须是有限数字')
  assert.equal(await page.getByTestId('graph-node-video-trim-1').count(), 0)
  await page.getByTestId('video-end-input').fill('1.40')
  await waitAttr(page, 'video-status', 'state', 'idle')
  await waitAttr(page, 'video-trim-selection', 'end', '1.40')
  await page.getByTestId('video-end-input').fill('1.50')
  await waitAttr(page, 'video-trim-selection', 'start', '0.50')
  await waitAttr(page, 'video-trim-selection', 'end', '1.50')
}

async function verifyVideoPlayback(page: Page): Promise<void> {
  await page.getByTestId('video-play').click()
  await waitText(page, 'video-status', '从选区起点 0.50 s 播放')
  await waitText(page, 'video-status', '已在选区终点 1.50 s 停止', 8000)
  const videoEnded = await page.getByTestId('video-preview').evaluate((element) => {
    const video = element as HTMLVideoElement
    return { paused: video.paused, currentTime: video.currentTime }
  })
  assert.equal(videoEnded.paused, true)
  assert.ok(Math.abs(videoEnded.currentTime - 1.5) < 0.08)
}

async function verifyVideoFramesAndConfirm(page: Page): Promise<void> {
  await page.getByTestId('video-verify-frames').click()
  await page.waitForFunction(
    () => document.querySelector('[data-testid="video-verify-result"]')?.getAttribute('data-state') === 'ok',
    undefined,
    { timeout: 45000 },
  )
  assert.equal(await attr(page, 'video-verify-result', 'first'), '15')
  assert.equal(await attr(page, 'video-verify-result', 'last'), '44')
  assert.equal(await attr(page, 'video-verify-result', 'count'), '30')
  assert.equal(await text(page, 'video-verify-result'), '逐帧核对：15–44（30 帧），全部一致')

  await page.getByTestId('video-trim-confirm').click()
  await waitText(page, 'video-status', '已创建派生视频节点 video-trim-1')
  const trimmedText = await text(page, 'video-status')
  assert.match(trimmedText, /本机模拟，不重新编码媒体/)
  assert.match(trimmedText, /原始视频 video-1 与 media:video:cfr30 保留/)
  assert.equal(await page.getByTestId('graph-node-video-trim-1').count(), 1)
  assert.equal(await page.getByTestId('graph-edge-edge-video-trim-1').count(), 1)
  await page.getByTestId('graph-media-video:trim-1').waitFor({ state: 'attached' })
  const trimNode = await text(page, 'graph-node-video-trim-1')
  assert.match(trimNode, /模拟裁剪/)
  assert.match(trimNode, /来源:video:cfr30/)
  assert.match(trimNode, /ref:ref_synth_video/)
  assert.equal(await page.getByTestId('graph-node-video-1').count(), 1)
  assert.equal(await page.getByTestId('graph-media-video:cfr30').count(), 1)
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '6')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
  assert.equal(await attr(page, 'graph-summary', 'media'), '4')
}

async function verifyTiming(page: Page): Promise<void> {
  await switchMode(page, 'timing')
  assert.equal(await attr(page, 'timing-panel', 'start'), '0.50')
  assert.equal(await attr(page, 'timing-panel', 'end'), '1.50')
  assert.equal(await attr(page, 'timing-frame-range', 'first'), '15')
  assert.equal(await attr(page, 'timing-frame-range', 'last'), '44')
  assert.equal(await attr(page, 'timing-frame-range', 'count'), '30')
  assert.equal(await attr(page, 'timing-frame-range', 'fps'), '30')
  assert.match(await text(page, 'timing-frame-range'), /帧 15–44（30 帧/)
  assert.equal(await attr(page, 'timing-audio-window', 'start-sample'), '24000')
  assert.equal(await attr(page, 'timing-audio-window', 'end-sample'), '72000')
  assert.equal(await attr(page, 'timing-audio-window', 'sample-count'), '48000')
  assert.equal(await attr(page, 'timing-audio-window', 'duration-ms'), '1000')
  assert.match(await text(page, 'timing-audio-window'), /采样 24000–72000（48000 采样 @ 48000 Hz，1000 ms）/)
  assert.equal(await text(page, 'timing-subtitle-0'), '0.00–0.40 s · 合成字幕一')
  assert.equal(await text(page, 'timing-subtitle-1'), '0.45–1.00 s · 合成字幕二')

  await page.getByTestId('timing-measure').click()
  await waitAttr(page, 'timing-offset', 'state', 'ok')
  const offsetMs = Number(await attr(page, 'timing-offset', 'offset-ms'))
  assert.ok(Number.isFinite(offsetMs))
  assert.ok(Math.abs(offsetMs) <= 50, `音画偏移过大：${offsetMs} ms`)
  assert.match(await text(page, 'timing-offset'), /测得音画偏移：/)
}

test('视频裁剪、CFR30 逐帧核对、共享时间轴与音画偏移（本机模拟）', { timeout: 90000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await switchMode(page, 'video')
    await verifyVideoSelection(page)
    await verifyVideoPlayback(page)
    await verifyVideoFramesAndConfirm(page)
    await verifyTiming(page)
    await switchMode(page, 'video')
    await page.getByTestId('video-panel').screenshot({
      path: active.screenshotPath('video-trim.png'),
    })
    await switchMode(page, 'timing')
    await page.getByTestId('timing-panel').screenshot({
      path: active.screenshotPath('timing.png'),
    })
    await page.screenshot({
      path: active.screenshotPath('media-lab-full.png'),
      fullPage: true,
    })
    await switchMode(page, 'video')
    await page.getByTestId('video-trim-cancel').click()
    await waitText(page, 'video-status', '已重置选区')
    assert.equal(await page.getByTestId('graph-node-video-trim-1').count(), 1)
    assert.equal(await page.getByTestId('video-trim-confirm').isDisabled(), true)
    await switchMode(page, 'graph')
    await page.getByTestId('graph-delete-video-trim-1').click()
    await waitAttr(page, 'graph-delete-result', 'state', 'ok')
    assert.equal(await page.getByTestId('video-trim-confirm').isEnabled(), true)
    await switchMode(page, 'video')
    await page.getByTestId('video-trim-confirm').click()
    await switchMode(page, 'graph')
    await page.getByTestId('graph-node-video-trim-1').waitFor({ timeout: 5000 })
    await page.reload()
    await page.getByTestId('graph-node-video-trim-1').waitFor({ timeout: 5000 })
    assert.equal(await page.getByTestId('video-trim-confirm').isDisabled(), true)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('视频裁剪：重复点击确认只创建一个派生节点和一条来源连线', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await switchMode(page, 'video')
    await page.waitForFunction(
      () => document.querySelector('[data-testid="video-panel"]')?.getAttribute('data-ready') === 'true',
      undefined,
      { timeout: 30000 },
    )
    await waitAttr(page, 'video-trim-selection', 'end', '2.00')

    const confirm = page.getByTestId('video-trim-confirm')
    await confirm.evaluate((element) => {
      const button = element as HTMLButtonElement
      button.click()
      button.click()
    })
    await waitText(page, 'video-status', '已创建派生视频节点 video-trim-1')
    assert.equal(await confirm.isDisabled(), true)
    assert.equal(await page.getByTestId('graph-node-video-trim-1').count(), 1)
    assert.equal(await page.getByTestId('graph-edge-edge-video-trim-1').count(), 1)
    assert.equal(await attr(page, 'graph-summary', 'nodes'), '6')
    assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
    const graph = await page.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem('ic-003:media-lab:graph:v1') ?? '{}') as {
          nodes?: { id: string }[]
          edges?: { id: string }[]
        },
    )
    assert.equal(graph.nodes?.filter((node) => node.id === 'video-trim-1').length, 1)
    assert.equal(graph.edges?.filter((edge) => edge.id === 'edge-video-trim-1').length, 1)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

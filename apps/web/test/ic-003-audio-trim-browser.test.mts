import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { attr, dragBy, switchMode, text, waitAttr, waitText } from './support/ic-003-media-lab-harness.mts'
import { installMediaLab } from './support/ic-003-media-lab-runner.mts'

const activeHarness = installMediaLab()

async function verifyAudioCancelAndSelection(page: Page): Promise<void> {
  await waitAttr(page, 'audio-trim-panel', 'state', 'ready')
  await page.getByTestId('audio-trim-timeline').waitFor()

  await page.getByTestId('audio-trim-cancel').click()
  await waitText(page, 'audio-trim-status', '已取消裁剪')
  const cancelText = await text(page, 'audio-trim-status')
  assert.match(cancelText, /原始音频 audio-1 与 media:audio:pace 保持完整/)
  assert.match(cancelText, /未创建派生节点/)
  assert.equal(await page.getByTestId('graph-node-audio-trim-1').count(), 0)
  assert.equal(await page.getByTestId('graph-edge-edge-audio-trim-1').count(), 0)
  assert.equal(await page.getByTestId('audio-trim-output').count(), 0)
  assert.equal(await attr(page, 'audio-trim-selection', 'start'), '0.00')
  assert.equal(await attr(page, 'audio-trim-selection', 'end'), '3.20')

  await page.getByTestId('audio-start-input').fill('0.50')
  await page.getByTestId('audio-end-input').fill('1.50')
  await waitAttr(page, 'audio-trim-selection', 'start', '0.50')
  await waitAttr(page, 'audio-trim-selection', 'end', '1.50')

  await page.getByTestId('audio-end-input').fill('3.50')
  await waitAttr(page, 'audio-trim-status', 'state', 'error')
  assert.match(await text(page, 'audio-trim-status'), /拒绝裁剪范围：结束时间不能超过媒体时长 3\.20 s/)
  assert.equal(await attr(page, 'audio-trim-selection', 'start'), '0.50')
  assert.equal(await attr(page, 'audio-trim-selection', 'end'), '1.50')
  await page.getByTestId('audio-start-input').fill('1.50')
  await waitText(page, 'audio-trim-status', '开始时间必须早于结束时间')
  assert.equal(await attr(page, 'audio-trim-selection', 'start'), '0.50')
  assert.equal(await attr(page, 'audio-trim-selection', 'end'), '1.50')
  await page.getByTestId('audio-end-input').fill('0.80')
  await waitText(page, 'audio-trim-status', '裁剪区间至少 0.50 秒')
  assert.equal(await page.getByTestId('audio-trim-output').count(), 0)
  assert.equal(await page.getByTestId('graph-node-audio-trim-1').count(), 0)
  await page.getByTestId('audio-end-input').fill('1.40')
  await waitAttr(page, 'audio-trim-status', 'state', 'idle')
  await waitAttr(page, 'audio-trim-selection', 'end', '1.40')
  await page.getByTestId('audio-end-input').fill('1.50')
  await waitAttr(page, 'audio-trim-selection', 'end', '1.50')

  const trackBox = await page.getByTestId('audio-trim-timeline').boundingBox()
  assert.ok(trackBox)
  await dragBy(page, 'audio-trim-timeline-start', trackBox.width * (0.25 / 3.2))
  await page.waitForFunction(() => {
    const value = Number(
      document.querySelector('[data-testid="audio-trim-selection"]')?.getAttribute('data-start'),
    )
    return value > 0.65 && value < 0.9
  })
  assert.equal(await attr(page, 'audio-trim-selection', 'end'), '1.50')
  await page.getByTestId('audio-start-input').fill('0.50')
  await waitAttr(page, 'audio-trim-selection', 'start', '0.50')
  await waitAttr(page, 'audio-trim-selection', 'end', '1.50')
}

async function verifyAudioPlayback(page: Page): Promise<void> {
  await page.getByTestId('audio-play').click()
  await page.waitForFunction(() => {
    const audio = document.querySelector('[data-testid="audio-trim-audio"]') as HTMLAudioElement | null
    return audio !== null && !audio.paused && audio.currentTime > 0.55
  })
  assert.match(await text(page, 'audio-trim-status'), /从选区起点 0\.50 s 播放/)
  await waitText(page, 'audio-trim-status', '已在选区终点 1.50 s 停止', 8000)
  const audioEnded = await page.getByTestId('audio-trim-audio').evaluate((element) => {
    const audio = element as HTMLAudioElement
    return { paused: audio.paused, currentTime: audio.currentTime }
  })
  assert.equal(audioEnded.paused, true)
  assert.ok(Math.abs(audioEnded.currentTime - 1.5) < 0.06)
}

async function outputDuration(page: Page): Promise<number> {
  return page.getByTestId('audio-trim-output').evaluate((element) => {
    return new Promise<number>((resolve, reject) => {
      const audio = element as HTMLAudioElement
      if (audio.readyState >= 1 && Number.isFinite(audio.duration)) {
        resolve(audio.duration)
        return
      }
      const timer = setTimeout(() => reject(new Error('输出 WAV 元数据超时')), 4000)
      audio.addEventListener(
        'loadedmetadata',
        () => {
          clearTimeout(timer)
          resolve(audio.duration)
        },
        { once: true },
      )
      audio.addEventListener(
        'error',
        () => {
          clearTimeout(timer)
          reject(new Error('输出 WAV 无法解码'))
        },
        { once: true },
      )
    })
  })
}

async function verifyAudioOutput(page: Page): Promise<void> {
  await page.getByTestId('audio-trim-confirm').click()
  await page.getByTestId('audio-trim-output-box').waitFor({ timeout: 15000 })
  await waitText(page, 'audio-trim-status', '已生成裁剪音频 audio-trim-1')
  assert.equal(await attr(page, 'audio-trim-output-info', 'sample-rate'), '16000')
  assert.equal(await attr(page, 'audio-trim-output-info', 'sample-count'), '16000')
  assert.equal(await attr(page, 'audio-trim-output-info', 'bytes'), '32044')
  assert.equal(await attr(page, 'audio-trim-output-info', 'duration-ms'), '1000')
  assert.match(
    await text(page, 'audio-trim-output-info'),
    /WAV 16 kHz 单声道 · 1\.00 秒 · 16000 采样 · 32044 字节/,
  )
  const outputSrc = await page.getByTestId('audio-trim-output').getAttribute('src')
  assert.match(outputSrc ?? '', /^blob:/)
  assert.ok(Math.abs((await outputDuration(page)) - 1) < 0.02)

  assert.equal(await page.getByTestId('graph-node-audio-trim-1').count(), 1)
  assert.equal(await page.getByTestId('graph-edge-edge-audio-trim-1').count(), 1)
  await page.getByTestId('graph-media-audio:trim-1').waitFor({ state: 'attached' })
  const trimNode = await text(page, 'graph-node-audio-trim-1')
  assert.match(trimNode, /PCM 裁剪/)
  assert.match(trimNode, /来源:audio:pace/)
  assert.match(trimNode, /ref:ref_synth_audio/)
  assert.match(await text(page, 'graph-media-audio:trim-1'), /32044 字节/)
  assert.equal(await page.getByTestId('graph-node-audio-1').count(), 1)
  assert.equal(await page.getByTestId('graph-media-audio:pace').count(), 1)
  assert.equal(await attr(page, 'graph-summary', 'nodes'), '6')
  assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
  assert.equal(await attr(page, 'graph-summary', 'media'), '4')
}

async function verifyReopenedTrim(page: Page, screenshot: string) {
  const output = page.getByTestId('audio-trim-output')
  const src = await output.getAttribute('src')
  await page.getByTestId('audio-end-input').fill('2.00')
  await waitAttr(page, 'audio-trim-selection', 'end', '2.00')
  assert.equal(await output.count(), 1)
  await page.getByTestId('audio-trim-cancel').click()
  await waitText(page, 'audio-trim-status', '已重置选区')
  assert.equal(await attr(page, 'audio-trim-selection', 'start'), '0.00')
  assert.equal(await attr(page, 'audio-trim-selection', 'end'), '3.20')
  assert.equal(await output.getAttribute('src'), src)
  assert.equal(
    await output.evaluate(async (el) => (await (await fetch((el as HTMLAudioElement).src)).blob()).size),
    32044,
  )
  assert.equal(await page.getByTestId('graph-node-audio-trim-1').count(), 1)
  assert.equal(await page.getByTestId('audio-trim-confirm').isDisabled(), true)
  await page.getByTestId('audio-trim-panel').screenshot({ path: screenshot })
  await switchMode(page, 'graph')
  await page.getByTestId('graph-delete-audio-trim-1').click()
  await waitAttr(page, 'graph-delete-result', 'state', 'ok')
  await output.waitFor({ state: 'detached', timeout: 2000 })
  await switchMode(page, 'audio')
  assert.equal(await page.getByTestId('audio-trim-confirm').isEnabled(), true)
  await page.getByTestId('audio-trim-confirm').click()
  await switchMode(page, 'graph')
  await page.getByTestId('graph-node-audio-trim-1').waitFor({ timeout: 5000 })
  await page.reload()
  await page.getByTestId('graph-node-audio-trim-1').waitFor({ timeout: 5000 })
  await switchMode(page, 'audio')
  await waitAttr(page, 'audio-trim-panel', 'state', 'ready')
  assert.equal(await page.getByTestId('audio-trim-confirm').isDisabled(), true)
  await output.waitFor({ timeout: 3000 })
  assert.equal(await attr(page, 'audio-trim-output-info', 'sample-count'), '51200')
  assert.ok(Math.abs((await outputDuration(page)) - 3.2) < 0.02)
  await page.evaluate(() => {
    const key = 'ic-003:media-lab:graph:v1'
    const graph = JSON.parse(sessionStorage.getItem(key)!) as {
      media: { storageKey: string; sha256: string }[]
    }
    graph.media.find((media) => media.storageKey === 'audio:trim-1')!.sha256 = 'b'.repeat(64)
    sessionStorage.setItem(key, JSON.stringify(graph))
  })
  await page.reload()
  await switchMode(page, 'audio')
  await waitText(page, 'audio-trim-status', '裁剪音频与已保存的版本不一致')
  assert.equal(await output.count(), 0)
}

test('音频裁剪：拖动选区与有限播放，取消保留原片，确认输出真实 PCM WAV', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await switchMode(page, 'audio')
    await verifyAudioCancelAndSelection(page)
    await verifyAudioPlayback(page)
    await verifyAudioOutput(page)
    await page.getByTestId('audio-trim-panel').screenshot({
      path: active.screenshotPath('audio-trim.png'),
    })
    await verifyReopenedTrim(page, active.screenshotPath('audio-trim-retained.png'))
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('音频裁剪：确认期间禁用重复点击，只读取原片一次并派生一次', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  let release: (() => void) | undefined
  try {
    await switchMode(page, 'audio')
    await waitAttr(page, 'audio-trim-panel', 'state', 'ready')
    await waitAttr(page, 'audio-trim-selection', 'end', '3.20')

    let inputReads = 0
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/ic-003/fixtures/pace-sample.wav', async (route) => {
      inputReads += 1
      await gate
      await route.continue()
    })

    const confirm = page.getByTestId('audio-trim-confirm')
    await confirm.evaluate((element) => {
      const button = element as HTMLButtonElement
      button.click()
      button.click()
    })
    await waitText(page, 'audio-trim-status', '正在本机裁剪合成音频')
    assert.equal(await confirm.isDisabled(), true)
    assert.equal(inputReads, 1)

    assert.ok(release)
    release()
    await waitText(page, 'audio-trim-status', '已生成裁剪音频 audio-trim-1', 15000)
    assert.equal(inputReads, 1)
    assert.equal(await page.getByTestId('graph-node-audio-trim-1').count(), 1)
    assert.equal(await page.getByTestId('graph-edge-edge-audio-trim-1').count(), 1)
    assert.equal(await attr(page, 'graph-summary', 'nodes'), '6')
    assert.equal(await attr(page, 'graph-summary', 'edges'), '1')
    const graph = await page.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem('ic-003:media-lab:graph:v1') ?? '{}') as {
          nodes?: { id: string }[]
          edges?: { id: string }[]
        },
    )
    assert.equal(graph.nodes?.filter((node) => node.id === 'audio-trim-1').length, 1)
    assert.equal(graph.edges?.filter((edge) => edge.id === 'edge-audio-trim-1').length, 1)
    assert.deepEqual(blocked, [])
  } finally {
    release?.()
    await context.close()
  }
})

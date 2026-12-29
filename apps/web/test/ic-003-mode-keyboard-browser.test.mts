import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { attr, switchMode, text, waitAttr, waitText } from './support/ic-003-media-lab-harness.mts'
import { installMediaLab } from './support/ic-003-media-lab-runner.mts'

const activeHarness = installMediaLab()

async function verifyTabKeyboard(page: Page): Promise<void> {
  const graphTab = page.getByTestId('media-mode-graph')
  const waveformTab = page.getByTestId('media-mode-waveform')
  await graphTab.focus()
  assert.equal(await graphTab.getAttribute('tabindex'), '0')
  assert.equal(await waveformTab.getAttribute('tabindex'), '-1')
  await page.keyboard.press('ArrowRight')
  await page.getByTestId('media-panel-waveform').waitFor({ state: 'visible' })
  assert.equal(await waveformTab.evaluate((element) => element === document.activeElement), true)
  assert.equal(await waveformTab.getAttribute('aria-selected'), 'true')
  assert.equal(await page.getByTestId('media-panel-graph').isHidden(), true)
  await page.keyboard.press('End')
  await page.getByTestId('media-panel-timing').waitFor({ state: 'visible' })
  const timingTab = page.getByTestId('media-mode-timing')
  assert.equal(await timingTab.evaluate((element) => element === document.activeElement), true)
  await page.keyboard.press('Home')
  await page.getByTestId('media-panel-graph').waitFor({ state: 'visible' })
  assert.equal(await graphTab.evaluate((element) => element === document.activeElement), true)
}

async function verifyDisclosures(page: Page): Promise<void> {
  const about = page.locator('[data-testid="media-lab-about"]')
  await about.locator('summary').focus()
  await page.keyboard.press('Enter')
  assert.equal(await about.getAttribute('open'), '')
  assert.equal(await page.getByTestId('media-lab-footer').isVisible(), true)
  const help = page.getByTestId('graph-panel').locator('details').first()
  await help.locator('summary').focus()
  await page.keyboard.press('Space')
  assert.equal(await help.getAttribute('open'), '')
}

async function verifyWaveformKeyboard(page: Page): Promise<void> {
  await switchMode(page, 'waveform')
  await waitAttr(page, 'waveform-panel', 'state', 'ready')
  const canvas = page.getByTestId('waveform-canvas')
  await canvas.focus()
  await page.keyboard.press('End')
  await page.waitForFunction(() => {
    const value = Number(
      document.querySelector('[data-testid="waveform-panel"]')?.getAttribute('data-current-time'),
    )
    return value > 3.15 && value < 3.25
  })
  await page.keyboard.press('Home')
  await page.waitForFunction(() => {
    const value = Number(
      document.querySelector('[data-testid="waveform-panel"]')?.getAttribute('data-current-time'),
    )
    return value === 0
  })
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => {
    const value = Number(
      document.querySelector('[data-testid="waveform-panel"]')?.getAttribute('data-current-time'),
    )
    return value > 0.05 && value < 0.15
  })
}

test(
  '模式切换：键盘方向/首尾/home 导航、刷新保留模式、说明折叠与波形键盘定位',
  { timeout: 60000 },
  async () => {
    const active = activeHarness()
    const { context, page, blocked } = await active.openPage()
    try {
      await page.waitForFunction(
        () => document.querySelector('[data-testid="media-lab"]')?.getAttribute('data-ready') === 'true',
      )
      await verifyTabKeyboard(page)
      await verifyDisclosures(page)
      await switchMode(page, 'mask')
      await page.reload()
      await page.getByTestId('media-panel-mask').waitFor({ state: 'visible' })
      assert.equal(await page.getByTestId('media-mode-mask').getAttribute('aria-selected'), 'true')
      assert.equal(await attr(page, 'media-lab', 'mode'), 'mask')
      await verifyWaveformKeyboard(page)
      assert.deepEqual(blocked, [])
    } finally {
      await context.close()
    }
  },
)

test('媒体六种模式在变宽与换肤时保留焦点、选区和本机预览', { timeout: 90000 }, async () => {
  const active = activeHarness()
  const { page, context, blocked } = await active.openPage()
  try {
    await waitAttr(page, 'video-panel', 'ready', 'true')
    await waitAttr(page, 'waveform-panel', 'state', 'ready')
    await switchMode(page, 'video')
    const preview = page.getByTestId('video-preview')
    const original = await preview.elementHandle()
    await page.getByTestId('video-start-input').fill('0.50')
    await page.getByTestId('video-end-input').fill('1.50')
    const modes = {
      graph: '节点与连线',
      waveform: '音频波形试听',
      mask: '蒙版画布',
      audio: '音频选区裁剪',
      video: '视频选区裁剪',
      timing: '时间轴对照',
    } as const
    for (const [key, label] of Object.entries(modes)) {
      const tab = page.getByTestId('media-mode-' + key)
      await tab.click()
      const panel = page.getByTestId('media-panel-' + key)
      assert.equal(await panel.getByRole('region', { name: label, exact: true }).isVisible(), true, label)
      await captureMode(page, key)
      assert.equal(await tab.evaluate((el) => el === document.activeElement), true)
    }
    assert.equal(await preview.evaluate((el, previous) => el === previous, original), true)
    assert.equal(await attr(page, 'timing-panel', 'start'), '0.50')
    assert.equal(await attr(page, 'timing-panel', 'end'), '1.50')
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

test('媒体实验室：初始空态、延迟加载与解码失败保持可恢复', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { page, context, blocked } = await active.openPage()
  try {
    await page.waitForFunction(
      () => document.querySelector('[data-testid="media-lab"]')?.getAttribute('data-ready') === 'true',
    )
    assert.match(await text(page, 'graph-summary'), /节点 5 · 连线 0 · 媒体 3/)
    assert.match((await page.getByTestId('graph-panel').textContent()) ?? '', /暂无连线/)
    assert.equal(await page.getByTestId('graph-node-audio-trim-1').count(), 0)
    assert.equal(await page.getByTestId('graph-node-video-trim-1').count(), 0)

    await switchMode(page, 'mask')
    await waitText(page, 'mask-image-size', '200 × 120 px')
    assert.equal(await attr(page, 'mask-pixel-count', 'count'), '0')
    assert.equal(await page.getByTestId('mask-marked').count(), 0)
    assert.equal(await text(page, 'mask-status'), '尚未生成合成预览')
    assert.equal(await page.getByTestId('mask-undo').isDisabled(), true)
    assert.equal(await page.getByTestId('mask-redo').isDisabled(), true)

    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const altRequests = { media: 0, fetch: 0 }
    await page.route('**/ic-003/fixtures/pace-alt.wav', async (route) => {
      if (route.request().resourceType() === 'media') altRequests.media += 1
      else altRequests.fetch += 1
      await gate
      await route.abort('failed')
    })
    await switchMode(page, 'waveform')
    await waitAttr(page, 'waveform-panel', 'state', 'ready')
    await page.getByTestId('waveform-switch').click()
    await waitAttr(page, 'waveform-panel', 'state', 'loading')
    assert.match(await text(page, 'waveform-status'), /正在解码合成音频波形/)
    assert.equal(await page.getByTestId('waveform-play').isDisabled(), true)
    assert.equal(await attr(page, 'waveform-bars', 'count'), '0')
    assert.ok(release)
    release()
    await waitAttr(page, 'waveform-panel', 'state', 'error')
    assert.match(await text(page, 'waveform-status'), /波形加载失败/)
    assert.equal(await attr(page, 'waveform-bars', 'count'), '0')
    assert.deepEqual(altRequests, { media: 1, fetch: 1 })
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})
async function captureMode(page: Page, mode: string) {
  const active = activeHarness()
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference',
      })
      await page.waitForFunction((theme) => document.documentElement.dataset.theme === theme, colorScheme, {
        timeout: 3000,
      })
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: active.screenshotPath(mode + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, mode)
    }
  }
}

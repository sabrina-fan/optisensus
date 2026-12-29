import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attr, switchMode, text, waitAttr } from './support/ic-003-media-lab-harness.mts'
import { installMediaLab } from './support/ic-003-media-lab-runner.mts'

const activeHarness = installMediaLab()

test('波形：合成音频解码 64 柱、点击定位播放，切换来源立即清空旧波形', { timeout: 60000 }, async () => {
  const active = activeHarness()
  const { context, page, blocked } = await active.openPage()
  try {
    await switchMode(page, 'waveform')
    await waitAttr(page, 'waveform-panel', 'state', 'ready')
    assert.equal(await text(page, 'waveform-duration'), '3.20 s')
    assert.equal(await attr(page, 'waveform-bars', 'count'), '64')
    const firstChecksum = await attr(page, 'waveform-panel', 'peaks-checksum')
    assert.match(firstChecksum, /^[0-9a-f]{8}$/)
    assert.match(await text(page, 'waveform-status'), /波形就绪：64 条波形柱/)

    await page.getByTestId('waveform-canvas').click()
    await page.waitForFunction(() => {
      const value = Number(
        document.querySelector('[data-testid="waveform-panel"]')?.getAttribute('data-current-time'),
      )
      return value > 1.5 && value < 1.7
    })
    assert.match(await text(page, 'waveform-position'), /1\.\d\d s \/ 3\.20 s/)

    await page.getByTestId('waveform-play').click()
    await page.waitForFunction(() => {
      const audio = document.querySelector('[data-testid="waveform-audio"]') as HTMLAudioElement | null
      return audio !== null && !audio.paused && audio.currentTime > 1.72
    })
    await page.getByTestId('waveform-play').click()
    await page.waitForFunction(() => {
      const audio = document.querySelector('[data-testid="waveform-audio"]') as HTMLAudioElement | null
      return audio !== null && audio.paused
    })
    await page.getByTestId('waveform-panel').screenshot({ path: active.screenshotPath('waveform.png') })

    await page.route('**/ic-003/fixtures/pace-alt.wav', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700))
      await route.continue()
    })
    await page.getByTestId('waveform-switch').click()
    await page.getByTestId('waveform-cleared').waitFor()
    assert.equal(await attr(page, 'waveform-panel', 'state'), 'loading')
    assert.equal(await attr(page, 'waveform-panel', 'peaks-checksum'), '')
    const cleared = await text(page, 'waveform-cleared')
    assert.match(cleared, /pace-sample\.wav/)
    assert.match(cleared, /pace-alt\.wav/)
    assert.match(cleared, /旧波形立即清空/)
    await waitAttr(page, 'waveform-panel', 'state', 'ready')
    assert.equal(await text(page, 'waveform-duration'), '2.00 s')
    const secondChecksum = await attr(page, 'waveform-panel', 'peaks-checksum')
    assert.match(secondChecksum, /^[0-9a-f]{8}$/)
    assert.notEqual(secondChecksum, firstChecksum)
    assert.equal(await attr(page, 'waveform-bars', 'count'), '64')
    assert.match(await text(page, 'waveform-position'), /^0\.00 s \/ 2\.00 s$/)
    assert.deepEqual(blocked, [])
  } finally {
    await context.close()
  }
})

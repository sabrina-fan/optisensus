import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Page } from '@playwright/test'
import { attr, switchMode, waitAttr } from './support/ic-003-media-lab-harness.mts'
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

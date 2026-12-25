import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  muteFirstShotPage,
  openSoundEditor,
  reexportAndVerifyDeterministic,
  reopenAndCheckRetained,
  saveFirstShotMutedAndExport,
  saveNaturalAndExport,
  verifyFirstShotCompare,
} from './support/cy-014-sound-core.mts'
import {
  approveExternalAndExport,
  rejectUnlicensedExternal,
  reopenAndCheckExternal,
  saveOffAndCompare,
  saveSoftAndPlay,
} from './support/cy-014-sound-modes.mts'
import { startSoundWebServices, type SoundWebServices } from './support/sound-web-services.mts'

async function runSoundFlow(page: Page, services: SoundWebServices, blocked: string[]): Promise<void> {
  await openSoundEditor(page, services)
  const natural = await saveNaturalAndExport(page)
  await muteFirstShotPage(page)
  const muted = await saveFirstShotMutedAndExport(page)
  await verifyFirstShotCompare(page, natural.id, muted.id)
  await reopenAndCheckRetained(page)
  const reexportId = await reexportAndVerifyDeterministic(page, muted)
  assert.notEqual(reexportId, muted.id)
  const soft = await saveSoftAndPlay(page, natural)
  await saveOffAndCompare(page, natural, soft)
  await rejectUnlicensedExternal(page, services)
  const externalExportId = await approveExternalAndExport(page)
  await reopenAndCheckExternal(page, externalExportId)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('editor-sound-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-sound-load-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-load-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
}

test(
  'CY-014 动作音效与配乐混音：自动/轻柔/关闭、首镜关闭对比、重开再导出与外部授权边界',
  { timeout: 300000 },
  async () => {
    const services = await startSoundWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [
        new URL(services.platform.url).origin,
        new URL(services.simulatorUrl).origin,
        new URL(services.gatewayUrl).origin,
      ]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await runSoundFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)

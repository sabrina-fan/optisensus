import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startScriptPairingWebServices } from './support/cy-004-script-pairing-web-services.mts'
import {
  assertBoardBeforeDraft,
  chooseScriptsAndRename,
  openScriptPairing,
  saveManuscriptAndChooseModel,
  uploadScriptsAndAssertAmbiguity,
  uploadVideosWithPartialFailure,
} from './support/cy-004-script-pairing-flow.mts'
import {
  assertFinalBoard,
  correctDraftAndReload,
  exerciseFailureAndRecovery,
  transcribeAndReview,
} from './support/cy-004-script-pairing-draft-flow.mts'

test(
  'CY-004 原片配稿与缺稿转写：多选匹配/同名待选、缺稿转写待核校订、失败保留原片手稿',
  { timeout: 300000 },
  async () => {
    const services = await startScriptPairingWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({ headless: true })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [new URL(services.platform.url).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await openScriptPairing(page, services)
        await uploadVideosWithPartialFailure(page)
        await uploadScriptsAndAssertAmbiguity(page)
        await chooseScriptsAndRename(page)
        await saveManuscriptAndChooseModel(page)
        await assertBoardBeforeDraft(services)
        await transcribeAndReview(page, services)
        await correctDraftAndReload(page, services)
        await exerciseFailureAndRecovery(page, services)
        await assertFinalBoard(services)
        assert.deepEqual(blocked, [])
        await expect(page.getByTestId('pairing-load-error')).toHaveCount(0)
        await expect(page.getByTestId('pairing-error')).toHaveCount(0)
        await expect(page.getByTestId('pairing-loading')).toHaveCount(0)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)

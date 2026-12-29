import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page, type Request } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startScriptPairingWebServices } from './support/cy-004-script-pairing-web-services.mts'
import {
  assertBoardBeforeDraft,
  chooseScriptsAndRename,
  openScriptPairing,
  saveManuscriptAndChooseModel,
  uploadScriptsAndAssertAmbiguity,
  uploadVideosWithPartialFailure,
  videoCard,
  VIDEO_FILES,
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
        await checkPairingLayout(page)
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

async function checkPairingLayout(page: Page) {
  const toggle = page.getByRole('button', { name: '文案与转写设置', exact: true })
  const draft = videoCard(page, VIDEO_FILES.voice).getByTestId('pairing-manuscript-input')
  const choice = videoCard(page, VIDEO_FILES.garden).getByTestId('pairing-choice-select')
  const rename = page.getByTestId('pairing-rename-input').first()
  const name = await rename.inputValue()
  const value = await choice.inputValue()
  const calls: string[] = []
  const track = (request: Request) => {
    if (request.url().includes('/api/')) calls.push(request.url())
  }
  page.on('request', track)
  await draft.fill('待核对草稿')
  await rename.fill('临时文案.md')
  await choice.evaluate((el) => (el.dataset.instance = 'same'))
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(rename).toBeFocused()
  await rename.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(rename).toBeHidden()
  await expect(draft).toHaveValue('待核对草稿')
  await page.setViewportSize({ width: 820, height: 960 })
  await toggle.press('Space')
  await expect(rename).toHaveValue('临时文案.md')
  await rename.focus()
  await page.setViewportSize({ width: 1440, height: 1100 })
  await expect(toggle).toBeHidden()
  await expect(rename).toBeFocused()
  await expect(choice).toHaveAttribute('data-instance', 'same')
  await expect(choice).toHaveValue(value)
  await expect(draft).toHaveValue('待核对草稿')
  await rename.fill(name)
  await draft.fill('')
  page.off('request', track)
  assert.deepEqual(calls, [])
}

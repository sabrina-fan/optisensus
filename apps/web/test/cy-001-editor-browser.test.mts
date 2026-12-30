import { checkLayers } from './support/editor-layer-flow.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  editorScreenshot,
  startEditorWebServices,
  type EditorWebServices,
} from './support/editor-web-services.mts'
import {
  fillRevisionOneDraft,
  initializeRevisionZero,
  openEditor,
  rejectOverlappingReplacement,
  saveRevisionOne,
  verifyInitialRevision,
  verifyRevisionOne,
  verifyRevisionOnePlayback,
  verifyRevZeroPlayback,
  waitReadyPreview,
} from './support/cy-001-editor-flow.mts'
import {
  saveExternalRevisionTwo,
  verifyOldRevisionZero,
  verifyReloadedRevisionThree,
  verifyReloadedRevisionTwo,
  verifyRetainedHistoryPlayback,
  verifyStaleConflict,
} from './support/cy-001-editor-history.mts'

async function runEditorFlow(page: Page, services: EditorWebServices, blocked: string[]): Promise<void> {
  await openEditor(page, services)
  await initializeRevisionZero(page)
  await waitReadyPreview(page)
  await verifyInitialRevision(page, services)
  await verifyRevZeroPlayback(page)
  await editorScreenshot(page, '01-initialized-rev0.png')
  await fillRevisionOneDraft(page, services)
  await rejectOverlappingReplacement(page, services)
  await saveRevisionOne(page)
  await verifyRevisionOne(page, services)
  await verifyRevisionOnePlayback(page)
  await editorScreenshot(page, '02-first-second-revision.png')
  await verifyOldRevisionZero(page)
  await editorScreenshot(page, '03-old-revision-0.png')
  await page.getByTestId('editor-view-latest').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1')
  await saveExternalRevisionTwo(page, services)
  await verifyStaleConflict(page, services)
  await editorScreenshot(page, '04-stale-conflict.png')
  await verifyReloadedRevisionTwo(page, services)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2')
  await editorScreenshot(page, '05-reloaded-revision-2.png')
  await verifyRetainedHistoryPlayback(page, services)
  await verifyReloadedRevisionThree(page, services)
  await editorScreenshot(page, '07-reloaded-revision-3.png')
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-load-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-asset-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-error')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-grant-error')).toHaveCount(0)
}

for (const [name, flow] of [
  ['CY-001 工程剪辑：初版、替换首秒另存修订、历史摘要与过期冲突不覆盖旧版', runEditorFlow],
  ['CY-LAYER-REPLACE 三层同帧、键盘、还原、双主题和只读', checkLayers],
] as const) {
  test(name, { timeout: 240000 }, async () => {
    const services = await startEditorWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [new URL(services.platform.url).origin, new URL(services.simulator.url).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await flow(page, services, blocked)
        assert.deepEqual(blocked, [])
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  })
}

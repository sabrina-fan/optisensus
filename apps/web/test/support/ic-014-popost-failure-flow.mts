import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { PopostRuntime } from './ic-014-popost-runtime.mts'
import { renderAndDownload } from './ic-014-popost-flow.mts'
import {
  capturePopostScreenshot,
  createPopostThroughUi,
  fillPopostName,
  generatePopostPreview,
  openPopostPage,
  savePopostVersion,
  selectPopostEngine,
  setPopostSceneField,
  waitPopostActionDone,
  waitPopostActionFailed,
} from './ic-014-popost-ui.mts'

const FONT_NAME = '缺字体工程'
const DEFAULT_NARRATION = '收束。第二镜自动旁白'

async function prepareFontDraft(page: Page, runtime: PopostRuntime): Promise<void> {
  await fillPopostName(page, FONT_NAME)
  await page.getByTestId('popost-width-input').fill('180')
  await page.getByTestId('popost-height-input').fill('320')
  await page.getByTestId('popost-font-input').fill('Comic Sans MS')
  await setPopostSceneField(page, 0, 'heading', '开场')
  await setPopostSceneField(page, 0, 'body', '第一镜上传配音')
  await setPopostSceneField(page, 0, 'narration', '')
  await setPopostSceneField(page, 0, 'visual', runtime.media.visualVersionId)
  await setPopostSceneField(page, 0, 'audio', runtime.media.uploadedAudioVersionId)
  await setPopostSceneField(page, 1, 'heading', '收束')
  await setPopostSceneField(page, 1, 'body', '第二镜自动旁白')
  await setPopostSceneField(page, 1, 'narration', '')
  await setPopostSceneField(page, 1, 'visual', '')
  await setPopostSceneField(page, 1, 'audio', '')
}

async function assertFailedRenderRecorded(page: Page): Promise<string> {
  await page.getByTestId('popost-refresh-button').click()
  await waitPopostActionDone(page, '刷新工程')
  const failed = page.locator('[data-testid="popost-render-item"][data-status="failed"]')
  await expect(failed).toHaveCount(1)
  await expect(failed).toHaveAttribute('data-kind', 'render')
  await expect(failed).toHaveAttribute('data-version', '1')
  await expect(failed).toHaveAttribute('data-engine', 'self')
  await expect(failed).toHaveAttribute('data-output-sha', '')
  const renderId = await failed.getAttribute('data-render-id')
  assert.ok(renderId)
  await expect(failed.getByTestId('popost-render-error')).toContainText('POPOST_FONT_UNAVAILABLE')
  await expect(failed.getByTestId('popost-render-error')).toContainText('字体未获准用于渲染')
  await expect(page.getByTestId(`popost-retry-${renderId}`)).toBeVisible()
  await expect(page.getByTestId('popost-manifest-panel')).toHaveAttribute('data-render-id', renderId)
  await expect(page.getByTestId('popost-manifest-failure')).toContainText('POPOST_FONT_UNAVAILABLE')
  await expect(page.getByTestId('popost-manifest-panel')).toContainText('未产出成片与场景清单')
  await expect(page.getByTestId(`popost-grant-${renderId}`)).toHaveCount(0)
  await expect(page.getByTestId('popost-grant-panel')).toHaveCount(0)
  await expect(page.getByTestId('popost-preview-empty')).toBeVisible()
  return renderId
}

async function recoverWithValidFont(page: Page, runtime: PopostRuntime): Promise<void> {
  await page.getByTestId('popost-font-input').fill('Noto Sans CJK SC')
  await savePopostVersion(page, 2)
  await selectPopostEngine(page, 'self')
  await generatePopostPreview(page)
  const panel = page.getByTestId('popost-manifest-panel')
  await expect(panel).toHaveAttribute('data-kind', 'preview')
  await expect(panel).toHaveAttribute('data-engine', 'self')
  await expect(page.getByTestId('popost-fact-engine')).toContainText('自研')
  await expect(page.getByTestId('popost-fact-license')).toContainText('可用于对外多租户')
  await expect(page.getByTestId('popost-fact-checks')).toHaveText('全部检查项通过')
  await capturePopostScreenshot(page, '07-self-preview.png')
  const stored = await renderAndDownload(page, runtime, {
    version: 2,
    engine: 'self',
    narrationText: DEFAULT_NARRATION,
    sceneNarration: null,
    name: FONT_NAME,
  })
  await expect(page.getByTestId('popost-fact-license')).toContainText('可用于对外多租户')
  await expect(page.getByTestId('popost-fact-engine')).toContainText('自研')
  const succeeded = page.locator(`[data-testid="popost-render-item"][data-render-id="${stored.renderId}"]`)
  await expect(succeeded).toHaveAttribute('data-status', 'succeeded')
  await capturePopostScreenshot(page, '08-self-render.png')
}

export async function runFontFailureAndRecoveryFlow(page: Page, runtime: PopostRuntime): Promise<void> {
  await openPopostPage(page, runtime)
  await prepareFontDraft(page, runtime)
  await createPopostThroughUi(page, FONT_NAME)
  await page.getByTestId('popost-render-button').click()
  await waitPopostActionFailed(page, '整片渲染', 'POPOST_FONT_UNAVAILABLE')
  const errorText = await page.getByTestId('popost-action-status').innerText()
  assert.match(errorText, /字体未获准用于渲染/u)
  await assertFailedRenderRecorded(page)
  await capturePopostScreenshot(page, '06-font-failure.png')
  await recoverWithValidFont(page, runtime)
}

export async function runViewerReadonlyFlow(page: Page, runtime: PopostRuntime): Promise<void> {
  await openPopostPage(page, runtime, false)
  await expect(page.getByTestId('popost-readonly-note')).toBeVisible()
  await expect(page.getByTestId('popost-permission')).toContainText('只读')
  await expect(page.getByTestId('popost-create-button')).toBeDisabled()
  await expect(page.getByTestId('popost-save-button')).toBeDisabled()
  await expect(page.getByTestId('popost-name-input')).toBeDisabled()
  await expect(page.getByTestId('popost-preview-button')).toBeDisabled()
  await expect(page.getByTestId('popost-render-button')).toBeDisabled()
  await expect(page.getByTestId('popost-projects-panel')).toBeVisible()
  await capturePopostScreenshot(page, '09-viewer-readonly.png')
}

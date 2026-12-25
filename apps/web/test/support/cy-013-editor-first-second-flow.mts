import { expect, type Page } from '@playwright/test'
import type { EditorWebServices } from './editor-web-services.mts'
import { openEditor, seekVideo, waitReadyPreview } from './cy-001-editor-flow.mts'
import { manuscriptScreenshot } from './cy-013-manuscript-services.mts'

async function initializeTimeline150(page: Page, services: EditorWebServices): Promise<void> {
  await openEditor(page, services)
  await page.getByTestId('editor-init-fps').fill('30')
  await page.getByTestId('editor-init-frames').fill('150')
  await page.getByTestId('editor-init-subtitle-add').click()
  await expect(page.getByTestId('editor-init-subtitle-row')).toHaveCount(1)
  await page.getByTestId('editor-init-subtitle-from').fill('0')
  await page.getByTestId('editor-init-subtitle-to').fill('45')
  await page.getByTestId('editor-init-subtitle-text').fill('今天去公圆')
  await page.getByTestId('editor-init-submit').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  const segments = page.getByTestId('editor-preview-segment')
  await expect(segments).toHaveCount(1)
  await expect(segments.first()).toHaveAttribute('data-kind', 'source')
  await expect(segments.first()).toHaveAttribute('data-from-frame', '0')
  await expect(segments.first()).toHaveAttribute('data-to-frame', '150')
}

async function replaceFirstSecondAndSave(page: Page, services: EditorWebServices): Promise<void> {
  await page.getByTestId('editor-add-replacement').click()
  const rows = page.getByTestId('editor-replacement-row')
  await expect(rows).toHaveCount(1)
  await rows.first().getByTestId('editor-replacement-asset').selectOption(services.imageAssetId)
  await rows.first().getByTestId('editor-replacement-from').fill('0')
  await rows.first().getByTestId('editor-replacement-to').fill('30')
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('1 处替换 · 1 条字幕')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 1 · 替换首秒 · 保留原音轨')
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('editor-notice')).toContainText('已另存为修订 1')
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
}

async function verifyFirstSecondReplacement(page: Page, services: EditorWebServices): Promise<void> {
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-history-count')).toHaveText('2 个修订')
  const itemOne = page.locator('[data-testid="editor-history-item"][data-revision="1"]')
  const itemZero = page.locator('[data-testid="editor-history-item"][data-revision="0"]')
  await expect(itemOne).toHaveAttribute('data-active', 'true')
  await expect(itemZero).toHaveAttribute('data-active', 'false')
  await expect(itemOne).toContainText('150 帧')
  await expect(itemOne).toContainText('替换 1 处 · 字幕 1 条 · 原音轨 保留')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await expect(page.getByTestId('editor-preview-source')).toHaveAttribute(
    'data-asset-id',
    services.sourceAssetId,
  )
  const segments = page.getByTestId('editor-preview-segment')
  await expect(segments).toHaveCount(2)
  const first = segments.nth(0)
  const second = segments.nth(1)
  await expect(first).toHaveAttribute('data-kind', 'replacement')
  await expect(first).toHaveAttribute('data-from-frame', '0')
  await expect(first).toHaveAttribute('data-to-frame', '30')
  await expect(first).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(second).toHaveAttribute('data-kind', 'source')
  await expect(second).toHaveAttribute('data-from-frame', '30')
  await expect(second).toHaveAttribute('data-to-frame', '150')
  await expect(second).toHaveAttribute('data-asset-id', services.sourceAssetId)
  await seekVideo(page, 0, 0)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute(
    'data-asset-id',
    services.imageAssetId,
  )
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute('data-from-frame', '0')
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute('data-to-frame', '30')
  const image = page.getByTestId('editor-preview-replacement-image')
  await expect(image).toBeVisible({ timeout: 15000 })
  await expect
    .poll(
      () =>
        image.evaluate((node) => {
          const element = node as HTMLImageElement
          return { complete: element.complete, width: element.naturalWidth, height: element.naturalHeight }
        }),
      { timeout: 15000 },
    )
    .toEqual({ complete: true, width: 240, height: 426 })
  await manuscriptScreenshot(page, '10-editor-first-second-replacement.png')
  await seekVideo(page, 1.1, 33)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
}

export async function runEditorFirstSecondFlow(page: Page, services: EditorWebServices): Promise<void> {
  await initializeTimeline150(page, services)
  await replaceFirstSecondAndSave(page, services)
  await verifyFirstSecondReplacement(page, services)
}

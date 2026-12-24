import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  editorScreenshot,
  readExternalState,
  saveExternalRevision,
  type EditorWebServices,
} from './editor-web-services.mts'
import { assertPlayable, seekVideo, waitReadyPreview } from './cy-001-editor-flow.mts'

export async function verifyOldRevisionZero(page: Page): Promise<void> {
  await page.locator('[data-testid="editor-history-select"][data-revision="0"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 0 · 初版时间线 · 保留原音轨')
  await expect(page.locator('[data-testid="editor-history-item"][data-revision="0"]')).toHaveAttribute(
    'data-active',
    'true',
  )
  await expect(page.getByTestId('editor-view-latest')).toBeVisible()
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('初版字幕：保留原音轨')
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(1)
  await expect(page.getByTestId('editor-preview-segment').first()).toHaveAttribute('data-kind', 'source')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await seekVideo(page, 0.1, 3)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('初版字幕：保留原音轨')
  await assertPlayable(page)
  await seekVideo(page, 0.0, 0)
}

export async function saveExternalRevisionTwo(page: Page, services: EditorWebServices): Promise<void> {
  const saved = await saveExternalRevision(services, {
    expectedRevision: 1,
    replacements: [],
    subtitles: [{ fromFrame: 0, toFrame: 60, text: '外部更新：第二修订' }],
  })
  assert.equal(saved.status, 201, `外部另存修订 2 失败: ${saved.text}`)
  const state = await readExternalState(services)
  assert.equal(state.currentRevision, 2)
  assert.equal(state.revisions.length, 3)
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
  await page.getByTestId('editor-draft-subtitle-add').click()
  await expect(page.getByTestId('editor-draft-subtitle-row')).toHaveCount(3)
}

export async function verifyStaleConflict(page: Page, services: EditorWebServices): Promise<void> {
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-conflict')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('editor-conflict')).toContainText('已有更新的修订，本次内容未覆盖')
  await expect(page.getByTestId('editor-conflict')).toContainText('工程已更新，请重新打开后修改。')
  await expect(page.getByTestId('editor-error')).toContainText('工程已更新，请重新打开后修改。')
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('editor-draft-subtitle-row')).toHaveCount(3)
  const state = await readExternalState(services)
  assert.equal(state.currentRevision, 2)
  assert.equal(state.revisions.length, 3)
}

export async function verifyReloadedRevisionTwo(page: Page, services: EditorWebServices): Promise<void> {
  await page.getByTestId('editor-reload').click()
  await expect(page.getByTestId('editor-conflict')).toHaveCount(0, { timeout: 15000 })
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 2 · 时间线修订 · 保留原音轨')
  await expect(page.getByTestId('editor-history-count')).toHaveText('3 个修订')
  const item2 = page.locator('[data-testid="editor-history-item"][data-revision="2"]')
  await expect(item2).toHaveAttribute('data-active', 'true')
  await expect(item2).toContainText('时间线修订 · 保留原音轨')
  await expect(item2).toContainText('替换 0 处 · 字幕 1 条 · 原音轨 保留')
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(1)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('外部更新：第二修订')
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('0 处替换 · 1 条字幕')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await waitReadyPreview(page)
  await assertPlayable(page)
  const saved = await saveExternalRevision(services, {
    expectedRevision: 2,
    replacements: [
      {
        fromFrame: 30,
        toFrame: 50,
        assetId: services.imageAssetId,
        versionId: services.imageVersionId,
      },
    ],
    subtitles: [{ fromFrame: 0, toFrame: 30, text: '第三修订：首段字幕' }],
  })
  assert.equal(saved.status, 201, `外部另存修订 3 失败: ${saved.text}`)
}

export async function verifyRetainedHistoryPlayback(page: Page, services: EditorWebServices): Promise<void> {
  await page.locator('[data-testid="editor-history-select"][data-revision="1"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute(
    'data-asset-id',
    services.imageAssetId,
  )
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(2)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('修订一：首秒替换字幕')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await assertPlayable(page)
  await editorScreenshot(page, '06-old-revision-1-retained.png')
  await page.locator('[data-testid="editor-history-select"][data-revision="0"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('初版字幕：保留原音轨')
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
  await assertPlayable(page)
  await page.locator('[data-testid="editor-history-select"][data-revision="2"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '2', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('外部更新：第二修订')
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(1)
  await assertPlayable(page)
}

export async function verifyReloadedRevisionThree(page: Page, services: EditorWebServices): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('editor-page')).toBeVisible()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '3', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-history-count')).toHaveText('4 个修订')
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 3 · 素材替换修订 · 保留原音轨')
  await expect(page.locator('[data-testid="editor-history-item"][data-revision="3"]')).toHaveAttribute(
    'data-active',
    'true',
  )
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(3)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('第三修订：首段字幕')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await seekVideo(page, 1.1, 33)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute(
    'data-asset-id',
    services.imageAssetId,
  )
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute('data-from-frame', '30')
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute('data-to-frame', '50')
  await assertPlayable(page)
  await seekVideo(page, 0.0, 0)
  const state = await readExternalState(services)
  assert.equal(state.currentRevision, 3)
  assert.equal(state.revisions.length, 4)
}

import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { readExternalState, type EditorWebServices } from './editor-web-services.mts'

type EditorOpenTarget = Pick<
  EditorWebServices,
  'webBase' | 'email' | 'password' | 'workspaceId' | 'projectId' | 'sourceAssetId'
>

async function login(page: Page, services: EditorOpenTarget): Promise<void> {
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(services.email)
  await page.getByTestId('login-password').fill(services.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
}

export async function openEditor(page: Page, services: EditorOpenTarget): Promise<void> {
  await login(page, services)
  const query = new URLSearchParams({ workspaceId: services.workspaceId })
  await page.goto(`${services.webBase}/workbench/cy/projects/${services.projectId}/editor?${query}`, {
    waitUntil: 'domcontentloaded',
  })
  await expect(page).toHaveURL(/\/workbench\/cy\/projects\/[^/]+\/editor\?workspaceId=/u)
  await expect(page.getByTestId('editor-page')).toBeVisible()
  await expect(page.getByTestId('editor-page')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('editor-workspace')).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('editor-setup-panel')).toBeVisible()
  await expect(page.getByTestId('editor-source-select')).toHaveValue(services.sourceAssetId)
}

export async function initializeRevisionZero(page: Page): Promise<void> {
  await page.getByTestId('editor-init-fps').fill('30')
  await page.getByTestId('editor-init-frames').fill('60')
  await page.getByTestId('editor-init-subtitle-add').click()
  await expect(page.getByTestId('editor-init-subtitle-row')).toHaveCount(1)
  await page.getByTestId('editor-init-subtitle-from').fill('0')
  await page.getByTestId('editor-init-subtitle-to').fill('30')
  await page.getByTestId('editor-init-subtitle-text').fill('初版字幕：保留原音轨')
  await page.getByTestId('editor-init-submit').click()
  await expect(page.getByTestId('editor-history-panel')).toBeVisible()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 0 · 初版时间线 · 保留原音轨')
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
}

export async function waitReadyPreview(page: Page): Promise<void> {
  await expect(page.getByTestId('editor-preview-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 25000,
  })
  await expect(page.getByTestId('editor-preview-video')).toHaveAttribute('data-metadata', 'true', {
    timeout: 25000,
  })
}

async function videoState(page: Page): Promise<{
  width: number
  height: number
  readyState: number
  duration: number
  error: string | null
  currentTime: number
}> {
  return await page.getByTestId('editor-preview-video').evaluate((node) => {
    const element = node as HTMLVideoElement
    return {
      width: element.videoWidth,
      height: element.videoHeight,
      readyState: element.readyState,
      duration: element.duration,
      error: element.error?.message ?? null,
      currentTime: element.currentTime,
    }
  })
}

export async function assertPlayable(page: Page): Promise<void> {
  const video = page.getByTestId('editor-preview-video')
  await expect
    .poll(async () => (await videoState(page)).readyState, { timeout: 5000 })
    .toBeGreaterThanOrEqual(2)
  const initial = await videoState(page)
  assert.equal(initial.width, 404)
  assert.equal(initial.height, 720)
  assert.equal(initial.error, null)
  assert.ok(initial.readyState >= 2, `视频应可播放，实际 readyState=${initial.readyState}`)
  assert.ok(initial.duration > 1.5 && initial.duration < 2.5, `实际时长=${initial.duration}`)
  const start = initial.currentTime
  await video.evaluate(async (node) => {
    const element = node as HTMLVideoElement
    element.muted = true
    await element.play()
  })
  await expect
    .poll(() => video.evaluate((node) => (node as HTMLVideoElement).currentTime), { timeout: 5000 })
    .toBeGreaterThan(start + 0.05)
  await video.evaluate((node) => (node as HTMLVideoElement).pause())
}

export async function seekVideo(page: Page, seconds: number, frame: number): Promise<void> {
  await page.getByTestId('editor-preview-video').evaluate((node, targetSeconds) => {
    const element = node as HTMLVideoElement
    element.pause()
    element.currentTime = targetSeconds
  }, seconds)
  await expect(page.getByTestId('editor-preview-stage')).toHaveAttribute('data-frame', String(frame), {
    timeout: 5000,
  })
}

export async function verifyInitialRevision(page: Page, services: EditorWebServices): Promise<void> {
  await expect(page.getByTestId('editor-preview-source')).toHaveAttribute(
    'data-asset-id',
    services.sourceAssetId,
  )
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-asset-id',
    services.sourceAssetId,
  )
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(1)
  await expect(page.getByTestId('editor-preview-segment').first()).toHaveAttribute('data-kind', 'source')
  await expect(page.getByTestId('editor-preview-segment').first()).toHaveAttribute('data-from-frame', '0')
  await expect(page.getByTestId('editor-preview-segment').first()).toHaveAttribute('data-to-frame', '60')
  await expect(page.getByTestId('editor-history-count')).toHaveText('1 个修订')
  const item = page.locator('[data-testid="editor-history-item"][data-revision="0"]')
  await expect(item).toHaveAttribute('data-active', 'true')
  await expect(item).toContainText('初版')
  await expect(item).toContainText('初版时间线 · 保留原音轨')
  await expect(item).toContainText('1080×1920')
  await expect(item).toContainText('60 帧')
  await expect(item).toContainText('替换 0 处 · 字幕 1 条 · 原音轨 保留')
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('初版字幕：保留原音轨')
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
}

export async function verifyRevZeroPlayback(page: Page): Promise<void> {
  await seekVideo(page, 0.1, 3)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('初版字幕：保留原音轨')
  await assertPlayable(page)
  await seekVideo(page, 0.0, 0)
}

export async function fillRevisionOneDraft(page: Page, services: EditorWebServices): Promise<void> {
  await expect(page.getByTestId('editor-replacements-empty')).toBeVisible()
  await page.getByTestId('editor-add-replacement').click()
  await expect(page.getByTestId('editor-replacement-row')).toHaveCount(1)
  await page.getByTestId('editor-replacement-asset').selectOption(services.imageAssetId)
  await page.getByTestId('editor-replacement-from').fill('0')
  await page.getByTestId('editor-replacement-to').fill('30')
  await expect(page.getByTestId('editor-draft-subtitle-row')).toHaveCount(1)
  await page.getByTestId('editor-draft-subtitle-text').first().fill('修订一：首秒替换字幕')
  await page.getByTestId('editor-draft-subtitle-add').click()
  await expect(page.getByTestId('editor-draft-subtitle-row')).toHaveCount(2)
  const rows = page.getByTestId('editor-draft-subtitle-row')
  await rows.nth(1).getByTestId('editor-draft-subtitle-from').fill('30')
  await rows.nth(1).getByTestId('editor-draft-subtitle-to').fill('60')
  await rows.nth(1).getByTestId('editor-draft-subtitle-text').fill('修订一：后段保留原音轨')
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('1 处替换 · 2 条字幕')
}

export async function rejectOverlappingReplacement(page: Page, services: EditorWebServices): Promise<void> {
  await page.getByTestId('editor-add-replacement').click()
  await expect(page.getByTestId('editor-replacement-row')).toHaveCount(2)
  const second = page.getByTestId('editor-replacement-row').nth(1)
  await second.getByTestId('editor-replacement-asset').selectOption(services.imageAssetId)
  await second.getByTestId('editor-replacement-from').fill('15')
  await second.getByTestId('editor-replacement-to').fill('45')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-error')).toContainText('同一元素的修改时段不能重叠。')
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  const state = await readExternalState(services)
  assert.equal(state.currentRevision, 0)
  assert.equal(state.revisions.length, 1)
  await second.getByTestId('editor-remove-replacement').click()
  await expect(page.getByTestId('editor-replacement-row')).toHaveCount(1)
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('1 处替换 · 2 条字幕')
}

export async function saveRevisionOne(page: Page): Promise<void> {
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 1 · 替换首秒 · 保留原音轨')
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('editor-notice')).toContainText('已另存为修订 1')
  await expect(page.getByTestId('editor-error')).toHaveCount(0)
}

export async function verifyRevisionOne(page: Page, services: EditorWebServices): Promise<void> {
  await waitReadyPreview(page)
  await expect(page.getByTestId('editor-history-count')).toHaveText('2 个修订')
  const item1 = page.locator('[data-testid="editor-history-item"][data-revision="1"]')
  const item0 = page.locator('[data-testid="editor-history-item"][data-revision="0"]')
  await expect(item1).toHaveAttribute('data-active', 'true')
  await expect(item0).toHaveAttribute('data-active', 'false')
  await expect(item1).toContainText('替换首秒 · 保留原音轨')
  await expect(item1).toContainText('替换 1 处 · 字幕 2 条 · 原音轨 保留')
  await expect(item0).toContainText('初版时间线 · 保留原音轨')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await expect(page.getByTestId('editor-preview-source')).toHaveAttribute(
    'data-asset-id',
    services.sourceAssetId,
  )
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(2)
  const first = page.getByTestId('editor-preview-segment').nth(0)
  const second = page.getByTestId('editor-preview-segment').nth(1)
  await expect(first).toHaveAttribute('data-kind', 'replacement')
  await expect(first).toHaveAttribute('data-from-frame', '0')
  await expect(first).toHaveAttribute('data-to-frame', '30')
  await expect(first).toHaveAttribute('data-asset-id', services.imageAssetId)
  await expect(second).toHaveAttribute('data-kind', 'source')
  await expect(second).toHaveAttribute('data-from-frame', '30')
  await expect(second).toHaveAttribute('data-to-frame', '60')
  await expect(second).toHaveAttribute('data-asset-id', services.sourceAssetId)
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
          return {
            complete: element.complete,
            width: element.naturalWidth,
            height: element.naturalHeight,
          }
        }),
      { timeout: 15000 },
    )
    .toEqual({ complete: true, width: 240, height: 426 })
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('修订一：首秒替换字幕')
}

export async function verifyRevisionOnePlayback(page: Page): Promise<void> {
  await seekVideo(page, 0.0, 0)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(1)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('修订一：首秒替换字幕')
  await assertPlayable(page)
  await seekVideo(page, 1.1, 33)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('修订一：后段保留原音轨')
  await seekVideo(page, 0.0, 0)
}

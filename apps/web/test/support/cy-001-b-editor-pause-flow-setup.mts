import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { openEditor, seekVideo, waitReadyPreview } from './cy-001-editor-flow.mts'
import { pauseScreenshot, readPauseEditorState, type PauseWebServices } from './editor-pause-web-services.mts'

type VideoInfo = {
  width: number
  height: number
  readyState: number
  duration: number
  error: string | null
}

async function videoInfo(page: Page): Promise<VideoInfo> {
  return await page.getByTestId('editor-preview-video').evaluate((node) => {
    const element = node as HTMLVideoElement
    return {
      width: element.videoWidth,
      height: element.videoHeight,
      readyState: element.readyState,
      duration: element.duration,
      error: element.error?.message ?? null,
    }
  })
}

async function verifyPreviewVideoSixSeconds(page: Page): Promise<void> {
  await expect
    .poll(async () => (await videoInfo(page)).readyState, { timeout: 15000 })
    .toBeGreaterThanOrEqual(2)
  const info = await videoInfo(page)
  assert.equal(info.width, 404)
  assert.equal(info.height, 720)
  assert.equal(info.error, null)
  assert.ok(info.duration > 5.5 && info.duration < 6.5, `预览代理时长异常: ${info.duration}`)
}

export async function initializePauseRevisionZero(page: Page, services: PauseWebServices): Promise<void> {
  await openEditor(page, services)
  await page.getByTestId('editor-init-width').fill('360')
  await page.getByTestId('editor-init-height').fill('640')
  await page.getByTestId('editor-init-fps').fill('30')
  await page.getByTestId('editor-init-frames').fill('180')
  await page.getByTestId('editor-init-subtitle-add').click()
  await expect(page.getByTestId('editor-init-subtitle-row')).toHaveCount(1)
  await page.getByTestId('editor-init-subtitle-from').fill('130')
  await page.getByTestId('editor-init-subtitle-to').fill('160')
  await page.getByTestId('editor-init-subtitle-text').fill('初版字幕：保留原音轨')
  await page.getByTestId('editor-init-submit').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 0 · 初版时间线 · 保留原音轨')
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0')
  await waitReadyPreview(page)
}

export async function verifyOffDefault(page: Page, services: PauseWebServices): Promise<void> {
  await expect(page.getByTestId('editor-pause-panel')).toHaveAttribute('data-enabled', 'false')
  await expect(page.getByTestId('editor-pause-toggle')).not.toBeChecked()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'off')
  await expect(page.getByTestId('editor-pause-status')).toContainText('已关闭 · 保留全片与全部原音轨')
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑关闭 · 保留全片与全部原音轨',
  )
  await expect(page.getByTestId('editor-preview-pause-cut')).toHaveCount(0)
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(1)
  await expect(page.getByTestId('editor-preview-segment').first()).toHaveAttribute('data-to-frame', '180')
  const item0 = page.locator('[data-testid="editor-history-item"][data-revision="0"]')
  await expect(item0).toContainText('180 帧')
  await expect(item0).toContainText('6s')
  await expect(item0).toContainText('停顿剪辑关闭 · 保留全片与全部原音轨')
  const position = page.getByTestId('editor-preview-subtitle-position')
  await expect(position).toHaveCount(1)
  await expect(position).toHaveAttribute('data-output-from-frame', '')
  await expect(position).toContainText('130–160 帧（4.333s–5.333s）')
  await verifyPreviewVideoSixSeconds(page)
  await seekVideo(page, 4.5, 135)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('初版字幕：保留原音轨')
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
  await seekVideo(page, 0, 0)
  await pauseScreenshot(page, '01-off-default-full-film.png')
}

export async function togglePauseOnAndVerifyAnalysis(page: Page): Promise<void> {
  await page.getByTestId('editor-pause-toggle').check()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-pause-panel')).toHaveAttribute('data-enabled', 'true')
  await expect(page.getByTestId('editor-pause-status')).toContainText('已开启 · 分析 pta_')
  await expect(page.getByTestId('editor-pause-options')).toHaveText(
    '静音阈值 -45dB · 最短静音 620ms · 两端各留白 200ms',
  )
  await expect(page.getByTestId('editor-pause-silence-interval')).toContainText('1.5s–4s')
  await expect(page.getByTestId('editor-pause-voice-interval')).toContainText('0s–1.56s')
  await expect(page.getByTestId('editor-pause-voice-interval')).toContainText('3.94s–5.5s')
  await expect(page.getByTestId('editor-pause-local-voice-interval')).toContainText('0s–1.56s')
  await expect(page.getByTestId('editor-pause-local-voice-interval')).toContainText('3.94s–5.5s')
  await expect(page.getByTestId('editor-pause-comparison')).toHaveAttribute('data-consistent', 'true')
  await expect(page.getByTestId('editor-pause-review')).toContainText('无需人工复核')
  await expect(page.getByTestId('editor-pause-cut')).toHaveCount(1)
  const cut = page.getByTestId('editor-pause-cut')
  await expect(cut).toHaveAttribute('data-id', 'ptc_1_1700_3800')
  await expect(cut).toHaveAttribute('data-status', 'pending')
  await expect(cut).toHaveAttribute('data-from-frame', '51')
  await expect(cut).toHaveAttribute('data-to-frame', '114')
  await expect(cut).toHaveAttribute('data-reasons', '')
  await expect(cut).toContainText('源 51–114 帧')
  await expect(cut).toContainText('待确认')
  const confirm = page.getByTestId('editor-pause-cut-confirm')
  await expect(confirm).toBeEnabled()
  await expect(confirm).not.toBeChecked()
  await expect(page.getByTestId('editor-pause-cut-count')).toHaveText('共 1 处 · 已勾选 0 处')
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑关闭 · 保留全片与全部原音轨',
  )
  await pauseScreenshot(page, '02-pause-analysis-review.png')
}

export async function rejectOverlapsAndPrepareRevisionOne(
  page: Page,
  services: PauseWebServices,
): Promise<void> {
  await expect(page.getByTestId('editor-replacements-empty')).toBeVisible()
  await page.getByTestId('editor-add-replacement').click()
  await expect(page.getByTestId('editor-replacement-row')).toHaveCount(1)
  await page.getByTestId('editor-replacement-asset').selectOption(services.imageAssetId)
  await page.getByTestId('editor-replacement-from').fill('0')
  await page.getByTestId('editor-replacement-to').fill('30')
  await page.getByTestId('editor-add-replacement').click()
  await expect(page.getByTestId('editor-replacement-row')).toHaveCount(2)
  const secondReplacement = page.getByTestId('editor-replacement-row').nth(1)
  await secondReplacement.getByTestId('editor-replacement-asset').selectOption(services.imageAssetId)
  await secondReplacement.getByTestId('editor-replacement-from').fill('15')
  await secondReplacement.getByTestId('editor-replacement-to').fill('45')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-error')).toContainText('同一元素的修改时段不能重叠。')
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  assert.equal((await readPauseEditorState(services)).currentRevision, 0)
  await secondReplacement.getByTestId('editor-remove-replacement').click()
  await expect(page.getByTestId('editor-replacement-row')).toHaveCount(1)

  await page.getByTestId('editor-pause-cut-confirm').check()
  await expect(page.getByTestId('editor-pause-cut-count')).toHaveText('共 1 处 · 已勾选 1 处')
  const subtitleFrom = page.getByTestId('editor-draft-subtitle-from').first()
  const subtitleTo = page.getByTestId('editor-draft-subtitle-to').first()
  const subtitleText = page.getByTestId('editor-draft-subtitle-text').first()
  await subtitleFrom.fill('60')
  await subtitleTo.fill('90')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-error')).toContainText('停顿剪辑点与字幕时段重叠')
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '0')
  await expect(page.getByTestId('editor-pause-cut-confirm')).toBeChecked()
  const rejected = await readPauseEditorState(services)
  assert.equal(rejected.currentRevision, 0)
  assert.equal(rejected.revisions.length, 1)
  await pauseScreenshot(page, '03-pause-subtitle-overlap-rejected.png')

  await subtitleFrom.fill('130')
  await subtitleTo.fill('160')
  await subtitleText.fill('修订一：首秒替换字幕')
  await expect(page.getByTestId('editor-draft-counts')).toHaveText('1 处替换 · 1 条字幕')
}

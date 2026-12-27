import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { seekVideo, waitReadyPreview } from './cy-001-editor-flow.mts'
import { pauseScreenshot, readPauseEditorState, type PauseWebServices } from './editor-pause-web-services.mts'

async function verifyTrimmedCutAndPosition(page: Page): Promise<void> {
  const reviewedCut = page.getByTestId('editor-preview-pause-cut')
  await expect(reviewedCut).toHaveCount(1)
  await expect(reviewedCut).toHaveAttribute('data-id', 'ptc_1_1700_3800')
  await expect(reviewedCut).toHaveAttribute('data-from-frame', '51')
  await expect(reviewedCut).toHaveAttribute('data-to-frame', '114')
  await expect(reviewedCut).toHaveAttribute('data-output-from-frame', '51')
  await expect(reviewedCut).toHaveAttribute('data-output-to-frame', '51')
  await expect(reviewedCut).toHaveAttribute('data-removed-frames', '63')
  const position = page.getByTestId('editor-preview-subtitle-position')
  await expect(position).toHaveAttribute('data-from-frame', '130')
  await expect(position).toHaveAttribute('data-to-frame', '160')
  await expect(position).toHaveAttribute('data-output-from-frame', '67')
  await expect(position).toHaveAttribute('data-output-to-frame', '97')
  await expect(position).toContainText('输出 67–97 帧（2.233s–3.233s） · 源 130–160 帧')
  await expect(position).toContainText('修订一：首秒替换字幕')
}

async function verifyTrimmedPreview(page: Page, services: PauseWebServices): Promise<void> {
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute('data-preserved', 'true')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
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
  await expect(second).toHaveAttribute('data-to-frame', '180')
  await expect(page.getByTestId('editor-pause-toggle')).toBeChecked()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-pause-cut-confirm')).toBeChecked()
  await waitReadyPreview(page)
  await seekVideo(page, 0, 0)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveAttribute(
    'data-asset-id',
    services.imageAssetId,
  )
  await seekVideo(page, 4.5, 135)
  await expect(page.getByTestId('editor-preview-overlay')).toHaveCount(0)
  await expect(page.getByTestId('editor-preview-subtitle')).toContainText('修订一：首秒替换字幕')
  await seekVideo(page, 0, 0)
  await pauseScreenshot(page, '04-trimmed-revision1.png')
}

export async function saveTrimmedRevisionOne(page: Page, services: PauseWebServices): Promise<void> {
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText(
    '修订 1 · 替换首秒 · 缩短停顿 1 处 · 保留原音轨',
  )
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1')
  await expect(page.getByTestId('editor-notice')).toContainText('已另存为修订 1')
  await expect(page.getByTestId('editor-history-count')).toHaveText('2 个修订')
  const item1 = page.locator('[data-testid="editor-history-item"][data-revision="1"]')
  await expect(item1).toHaveAttribute('data-active', 'true')
  await expect(item1).toContainText('替换首秒 · 缩短停顿 1 处 · 保留原音轨')
  await expect(item1).toContainText('117 帧')
  await expect(item1).toContainText('3.9s')
  await expect(item1).toContainText('停顿剪辑开启 · 已确认 1 处 · 缩短 63 帧 · 输出 117 帧（3.9s）')
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑开启 · 已确认 1 处 · 缩短 63 帧 · 输出 117 帧（3.9s）',
  )
  await verifyTrimmedCutAndPosition(page)
  await verifyTrimmedPreview(page, services)
  const state = await readPauseEditorState(services)
  assert.equal(state.currentRevision, 1)
  assert.equal(state.revisions.length, 2)
}

export async function compareInitialAndRevisionOne(page: Page): Promise<void> {
  await page.locator('[data-testid="editor-history-select"][data-revision="0"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '0', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 0 · 初版时间线 · 保留原音轨')
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑关闭 · 保留全片与全部原音轨',
  )
  await expect(page.getByTestId('editor-preview-pause-cut')).toHaveCount(0)
  const initialPosition = page.getByTestId('editor-preview-subtitle-position')
  await expect(initialPosition).toHaveAttribute('data-output-from-frame', '')
  await expect(initialPosition).toContainText('130–160 帧（4.333s–5.333s）')
  await expect(page.getByTestId('editor-preview-segment')).toHaveCount(1)
  await expect(page.getByTestId('editor-preview-segment').first()).toHaveAttribute('data-to-frame', '180')
  await expect(page.locator('[data-testid="editor-history-item"][data-revision="0"]')).toHaveAttribute(
    'data-active',
    'true',
  )
  await pauseScreenshot(page, '05-compare-initial-rev0.png')
  await page.locator('[data-testid="editor-history-select"][data-revision="1"]').click()
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '1', {
    timeout: 10000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText(
    '修订 1 · 替换首秒 · 缩短停顿 1 处 · 保留原音轨',
  )
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑开启 · 已确认 1 处 · 缩短 63 帧 · 输出 117 帧（3.9s）',
  )
  await expect(page.getByTestId('editor-preview-subtitle-position')).toContainText(
    '输出 67–97 帧（2.233s–3.233s） · 源 130–160 帧',
  )
  await pauseScreenshot(page, '06-compare-trimmed-rev1.png')
}

export async function savePauseOffRevisionTwo(page: Page, services: PauseWebServices): Promise<void> {
  await page.getByTestId('editor-pause-toggle').uncheck()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'off')
  await expect(page.getByTestId('editor-pause-panel')).toHaveAttribute('data-enabled', 'false')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '2', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText('修订 2 · 替换首秒 · 保留原音轨')
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '2')
  await expect(page.getByTestId('editor-history-count')).toHaveText('3 个修订')
  const item2 = page.locator('[data-testid="editor-history-item"][data-revision="2"]')
  await expect(item2).toContainText('180 帧')
  await expect(item2).toContainText('6s')
  await expect(item2).toContainText('停顿剪辑关闭 · 保留全片与全部原音轨')
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑关闭 · 保留全片与全部原音轨',
  )
  await expect(page.getByTestId('editor-preview-pause-cut')).toHaveCount(0)
  const position = page.getByTestId('editor-preview-subtitle-position')
  await expect(position).toHaveAttribute('data-output-from-frame', '')
  await expect(position).toContainText('130–160 帧（4.333s–5.333s）')
  await expect(page.getByTestId('editor-audio-track')).toHaveAttribute(
    'data-version-id',
    services.sourceVersionId,
  )
  await expect(page.getByTestId('editor-pause-toggle')).not.toBeChecked()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'off')
  await pauseScreenshot(page, '07-pause-off-restored-full.png')
  const state = await readPauseEditorState(services)
  assert.equal(state.currentRevision, 2)
  assert.equal(state.revisions.length, 3)
}

export async function saveUnconfirmedEnabledRevisionThree(page: Page): Promise<void> {
  await page.getByTestId('editor-pause-toggle').check()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-pause-cut')).toHaveCount(1)
  await expect(page.getByTestId('editor-pause-cut-confirm')).not.toBeChecked()
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '3', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-preview-title')).toContainText(
    '修订 3 · 替换首秒 · 停顿剪辑待确认 · 保留原音轨',
  )
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '3')
  await expect(page.getByTestId('editor-history-count')).toHaveText('4 个修订')
  const item3 = page.locator('[data-testid="editor-history-item"][data-revision="3"]')
  await expect(item3).toContainText('180 帧')
  await expect(item3).toContainText('6s')
  await expect(item3).toContainText('停顿剪辑开启 · 待确认剪辑点 · 保留全片 180 帧')
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑开启 · 待确认剪辑点 · 保留全片 180 帧',
  )
  await expect(page.getByTestId('editor-preview-pause-waiting')).toContainText(
    '尚无已确认的停顿剪辑点，当前修订保留全片',
  )
  await expect(page.getByTestId('editor-preview-pause-cut')).toHaveCount(0)
  const position = page.getByTestId('editor-preview-subtitle-position')
  await expect(position).toHaveAttribute('data-output-from-frame', '')
  await expect(position).toContainText('130–160 帧（4.333s–5.333s）')
  await expect(page.getByTestId('editor-pause-toggle')).toBeChecked()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-pause-cut-confirm')).not.toBeChecked()
  await pauseScreenshot(page, '08-unconfirmed-keeps-full.png')
}

async function verifyUncertainAnalysis(page: Page): Promise<void> {
  await expect(page.getByTestId('editor-pause-cut')).toHaveCount(1)
  const cut = page.getByTestId('editor-pause-cut')
  await expect(cut).toHaveAttribute('data-id', 'ptc_1_200_1800')
  await expect(cut).toHaveAttribute('data-status', 'uncertain')
  await expect(cut).toHaveAttribute('data-from-frame', '6')
  await expect(cut).toHaveAttribute('data-to-frame', '54')
  const reasons = (await cut.getAttribute('data-reasons')) ?? ''
  for (const reason of ['analysis_review_required', 'no_voice_evidence', 'duration_mismatch', 'edge_pause']) {
    assert.ok(reasons.includes(reason), `不确定原因应包含 ${reason}，实际: ${reasons}`)
  }
  await expect(page.getByTestId('editor-pause-cut-confirm')).toBeDisabled()
  await expect(page.getByTestId('editor-pause-cut-confirm')).not.toBeChecked()
  await expect(page.getByTestId('editor-pause-cut-reasons')).toContainText('分析结果需人工复核')
  await expect(page.getByTestId('editor-pause-cut-reasons')).toContainText('缺少人声证据')
  await expect(page.getByTestId('editor-pause-review')).toContainText('分析结果需人工复核')
  await expect(page.getByTestId('editor-pause-review')).toContainText('不确定的剪辑点不会应用')
  await expect(page.getByTestId('editor-pause-cut-count')).toHaveText('共 1 处 · 已勾选 0 处')
  await pauseScreenshot(page, '09-uncertain-review-analysis.png')
}

async function verifyUncertainRevisionFour(page: Page): Promise<void> {
  await expect(page.getByTestId('editor-preview-title')).toContainText(
    '修订 4 · 替换首秒 · 停顿剪辑待确认 · 保留原音轨',
  )
  await expect(page.getByTestId('editor-preview-revision')).toHaveAttribute('data-revision', '4')
  await expect(page.getByTestId('editor-history-count')).toHaveText('5 个修订')
  const item4 = page.locator('[data-testid="editor-history-item"][data-revision="4"]')
  await expect(item4).toContainText('180 帧')
  await expect(item4).toContainText('6s')
  await expect(item4).toContainText('停顿剪辑开启 · 待确认剪辑点 · 保留全片 180 帧')
  await expect(page.getByTestId('editor-preview-pause-summary')).toHaveText(
    '停顿剪辑开启 · 待确认剪辑点 · 保留全片 180 帧',
  )
  await expect(page.getByTestId('editor-preview-pause-cut')).toHaveCount(0)
  const position = page.getByTestId('editor-preview-subtitle-position')
  await expect(position).toHaveAttribute('data-output-from-frame', '')
  await expect(position).toContainText('130–160 帧（4.333s–5.333s）')
  await expect(page.getByTestId('editor-pause-toggle')).toBeChecked()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-pause-cut-confirm')).toBeDisabled()
  await pauseScreenshot(page, '10-uncertain-unconfirmed-keeps-full.png')
}

export async function verifyUncertainReviewRevisionFour(
  page: Page,
  services: PauseWebServices,
): Promise<void> {
  await page.getByTestId('editor-pause-toggle').uncheck()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'off')
  services.modelsSimulator.setAnalysisOutcome('review')
  await page.getByTestId('editor-pause-toggle').check()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('editor-pause-cut')).toHaveAttribute('data-id', 'ptc_1_1700_3800')
  const orders = () =>
    services.modelsSimulator.requests.filter((r) => r.method === 'POST' && r.path === '/v1/speech/analyses')
  assert.equal(orders().length, 1)
  const previous = await page.getByTestId('editor-pause-status').textContent()
  page.once('dialog', (dialog) => void dialog.dismiss())
  await page.getByTestId('editor-pause-redo').click()
  assert.equal(orders().length, 1)
  assert.equal(await page.getByTestId('editor-pause-status').textContent(), previous)
  await page.route('**/pause-trim/analyses', (route) => route.fulfill({ status: 502, json: {} }), {
    times: 1,
  })
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByTestId('editor-pause-redo').click()
  await expect(page.getByTestId('editor-pause-status')).toContainText('重新分析失败，已保留原分析')
  await expect(page.getByTestId('editor-pause-cut')).toHaveAttribute('data-id', 'ptc_1_1700_3800')
  assert.equal(orders().length, 1)
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByTestId('editor-pause-redo').click()
  await expect(page.getByTestId('editor-pause-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await verifyUncertainAnalysis(page)
  assert.equal(orders().length, 2)
  assert.notEqual(await page.getByTestId('editor-pause-status').textContent(), previous)
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-current-revision')).toHaveAttribute('data-revision', '4', {
    timeout: 15000,
  })
  await verifyUncertainRevisionFour(page)
  services.modelsSimulator.setAnalysisOutcome(undefined)
  const state = await readPauseEditorState(services)
  assert.equal(state.currentRevision, 4)
  assert.equal(state.revisions.length, 5)
}

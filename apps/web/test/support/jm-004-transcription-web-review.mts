import { expect, type Page } from '@playwright/test'
import { expectNotice, waitNarrationPage } from './jm-001-narration-web-flow.mts'
import {
  INITIAL_SCRIPT,
  TEN_SECOND_BEFORE_PUNCTUATION,
  TEN_SECOND_LINE,
  TEN_SECOND_ORIGINAL,
  TEN_SECOND_RAW,
  TEN_SECOND_RAW_LINE,
  putCount,
  setTenSecondScenario,
} from './jm-004-transcription-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { assertCopyText } from './jm-004-transcription-web-media.mts'
import { progressBox, waitRetranscribeComplete } from './jm-004-transcription-web-progress.mts'
import { clickAndAwait, type ModelTraffic } from './sh-004-models-web-flow.mts'

export const PUNCTUATION_PREVIEW_SCRIPT = '今天天气很好，我们一起去公园散步。\n第二段，继续。'

async function assertSegments(page: Page): Promise<void> {
  await expect(page.getByTestId('transcription-review-heading')).toHaveText('回听校对 · 2句建议重点检查')
  const first = page.getByTestId('transcription-segment-0')
  const second = page.getByTestId('transcription-segment-1')
  await expect(page.getByTestId('transcription-segment-0')).toHaveCount(1)
  await expect(page.getByTestId('transcription-segment-1')).toHaveCount(1)
  await expect(first).toHaveAttribute('data-needs-review', 'true')
  await expect(first).toHaveAttribute('data-begin-ms', '0')
  await expect(first).toHaveAttribute('data-end-ms', '4280')
  await expect(second).toHaveAttribute('data-begin-ms', '5760')
  await expect(second).toHaveAttribute('data-end-ms', '9720')
  await expect(page.getByTestId('transcription-segment-text-0')).toHaveText(TEN_SECOND_LINE)
  await expect(page.getByTestId('transcription-segment-text-1')).toHaveText(TEN_SECOND_LINE)
  await expect(page.getByTestId('transcription-segment-raw-0')).toContainText(TEN_SECOND_RAW_LINE)
  await expect(page.getByTestId('transcription-segment-reasons-0')).toContainText('部分词语把握较低')
  await expect(page.getByTestId('transcription-segment-uncertain-0')).toContainText('重点回听词语：公园')
}

async function assertSourceAndChanges(page: Page): Promise<void> {
  await expect(page.getByTestId('transcription-original-text')).toHaveText(TEN_SECOND_ORIGINAL)
  expect(await page.getByTestId('transcription-raw-text').textContent()).toBe(TEN_SECOND_RAW)
  await expect(page.getByTestId('transcription-before-punctuation')).toHaveText(TEN_SECOND_BEFORE_PUNCTUATION)
  await expect(page.getByTestId('transcription-version-state')).toHaveAttribute('data-edited', 'false')
  await expect(page.getByTestId('transcription-version-state')).toContainText('当前文案与识别原文一致')
  await expect(page.getByTestId('transcription-review-note')).toContainText(
    '可疑句为辅助提示，不代表其他文字一定正确',
  )
  const changes = page.locator('[data-testid^="transcription-punctuation-change-"]')
  await expect(changes).toHaveCount(2)
  await expect(page.getByTestId('transcription-punctuation-change-0')).toContainText('位置 6')
  await expect(page.getByTestId('transcription-punctuation-change-1')).toContainText('位置 23')
  const summary = page.getByTestId('transcription-timeline-summary')
  await expect(summary).toContainText('句 2')
  await expect(summary).toContainText('词 16')
  await expect(summary).toContainText('重复台词已保留')
}

async function assertInitialBackup(page: Page): Promise<void> {
  await expect(page.getByTestId('transcription-backups')).toContainText('重识别前备份（1）')
  await expect(page.getByTestId('transcription-backup-text-0')).toHaveText(INITIAL_SCRIPT)
  await expect(page.getByTestId('transcription-replace-hint')).toContainText(
    '重新识别会替换下方文案；现有文案会单独备份',
  )
}

export async function assertReviewContent(page: Page): Promise<void> {
  await expect(page.getByTestId('transcription-review')).toBeVisible()
  await assertSegments(page)
  await assertSourceAndChanges(page)
  await assertInitialBackup(page)
  await assertCopyText(page, 'transcription-copy-original', TEN_SECOND_ORIGINAL)
  await assertCopyText(page, 'transcription-copy-raw', TEN_SECOND_RAW)
}

export async function previewPunctuationOnly(page: Page, traffic: ModelTraffic): Promise<void> {
  const ascii = '今天天气很好,我们一起去公园散步。\n第二段,继续。'
  await page.getByTestId('narration-task-script').fill(ascii)
  const putsBefore = putCount(traffic)
  const pending = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/punctuation-preview'),
  )
  await page.getByTestId('transcription-punctuation-preview').click()
  expect((await pending).status()).toBe(200)
  await expect(page.getByTestId('narration-task-script')).toHaveValue(PUNCTUATION_PREVIEW_SCRIPT)
  expect(PUNCTUATION_PREVIEW_SCRIPT.replace(/[\s,，.。;；、]/gu, '')).toBe(
    ascii.replace(/[\s,，.。;；、]/gu, ''),
  )
  await expect(page.getByTestId('transcription-punctuation-message')).toHaveText(
    '已辅助补标点，仅调整标点、未改字词；请回听确认断句。',
  )
  await expect(page.getByTestId('transcription-preview-summary')).toContainText('本次预览调整 2 处标点')
  expect(putCount(traffic)).toBe(putsBefore)
  await expect(page.getByTestId('transcription-original-text')).toHaveText(TEN_SECOND_ORIGINAL)
  await expect(page.getByTestId('transcription-version-state')).toHaveAttribute('data-edited', 'true')
}

export async function reloadAndReopenTask(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  await waitNarrationPage(page, services, true)
  const item = page.locator(`[data-testid="narration-task-item"][data-task-id="${taskId}"]`)
  const response = await clickAndAwait(page, item, 'GET', `/jm/tasks/${taskId}`, 200)
  const { task } = (await response.json()) as {
    task: { version: number; script: string }
  }
  expect(task.version).toBe(2)
  expect(task.script).toBe(TEN_SECOND_ORIGINAL)
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await expect(page.getByTestId('narration-task-script')).toHaveValue(PUNCTUATION_PREVIEW_SCRIPT)
  await expect(page.getByTestId('transcription-original-text')).toHaveText(TEN_SECOND_ORIGINAL)
  await expect(page.getByTestId('transcription-backups')).toContainText('重识别前备份（1）')
  await expect(page.getByTestId('narration-draft-status')).toContainText('未写入正式任务')
  await expect(page.getByTestId('transcription-punctuation-message')).toHaveCount(0)
}

export async function saveCorrectedScript(page: Page, taskId: string, corrected: string): Promise<void> {
  await page.getByTestId('narration-task-script').fill(corrected)
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'PUT', `/jm/tasks/${taskId}`, 200)
  await expectNotice(page, 'ok', '草稿已保存（v3）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v3')
  await expect(page.getByTestId('narration-task-script')).toHaveValue(corrected)
  await expect(page.getByTestId('transcription-version-state')).toHaveAttribute('data-edited', 'true')
  await expect(page.getByTestId('transcription-original-text')).toHaveText(TEN_SECOND_ORIGINAL)
  await expect(page.getByTestId('transcription-backups')).toContainText('重识别前备份（1）')
}

export async function retranscribeWithBackup(
  page: Page,
  services: NarrationWebServices,
  corrected: string,
): Promise<void> {
  setTenSecondScenario(services, {
    submitStatus: 'normalizing',
    steps: ['normalizing', 'succeeded', 'succeeded'],
  })
  await clickAndAwait(page, page.getByTestId('transcription-start-button'), 'POST', '/transcribe', 202)
  await expect(progressBox(page, 'normalizing')).toBeVisible()
  await waitRetranscribeComplete(page)
  await expect(page.getByTestId('transcription-backups')).toContainText('重识别前备份（2）')
  await expect(page.getByTestId('transcription-backup-text-0')).toHaveText(INITIAL_SCRIPT)
  await expect(page.getByTestId('transcription-backup-text-1')).toHaveText(corrected)
  const name = await page.getByTestId('transcription-backup-1').locator('strong').textContent()
  expect(name).toMatch(/^重新识别前文案_\d{8}-\d{6}_[0-9a-f]{6}\.txt$/u)
  await assertCopyText(page, 'transcription-copy-backup-1', corrected)
  await expect(page.getByTestId('transcription-original-text')).toHaveText(TEN_SECOND_ORIGINAL)
}

export async function failRetranscribePreservesDraft(
  page: Page,
  services: NarrationWebServices,
  corrected: string,
): Promise<void> {
  setTenSecondScenario(services, {
    submitStatus: 'normalizing',
    steps: ['normalizing', 'failed'],
    error: { code: 'AUDIO_DECODE_FAILED', retryable: false },
  })
  await clickAndAwait(page, page.getByTestId('transcription-start-button'), 'POST', '/transcribe', 202)
  await expect(progressBox(page, 'failed')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('transcription-status')).toHaveText('识别失败')
  await expect(page.getByTestId('transcription-progress-message')).toHaveText('提取失败：音频解码失败')
  await expect(page.getByTestId('transcription-progress-percent')).toHaveText('未完成')
  await expect(page.getByTestId('transcription-progressbar')).toHaveCount(0)
  await expect(page.getByTestId('transcription-original-text')).toHaveText(TEN_SECOND_ORIGINAL)
  await expect(page.getByTestId('transcription-backup-text-0')).toHaveText(INITIAL_SCRIPT)
  await expect(page.getByTestId('transcription-backup-text-1')).toHaveText(corrected)
  await expect(page.getByTestId('narration-task-script')).toHaveValue(TEN_SECOND_ORIGINAL)
}

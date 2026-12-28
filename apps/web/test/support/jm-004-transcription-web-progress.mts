import { expect, type Page } from '@playwright/test'
import { expectNotice } from './jm-001-narration-web-flow.mts'
import { TEN_SECOND_ORIGINAL, sixtyHotwords, transcribePostCount } from './jm-004-transcription-web-flow.mts'
import type { ModelTraffic } from './sh-004-models-web-flow.mts'

type StageExpectation = {
  status: 'normalizing' | 'transcribing' | 'saving'
  label: string
  message: string
  activeStep: number
}

export function progressBox(page: Page, status: string) {
  return page.locator(`[data-testid="transcription-progress"][data-status="${status}"]`)
}

export async function assertHotwordBoundaries(page: Page, traffic: ModelTraffic): Promise<void> {
  const input = page.getByTestId('transcription-keywords-input')
  const start = page.getByTestId('transcription-start-button')
  const before = transcribePostCount(traffic)
  await input.fill('热'.repeat(601))
  await start.click()
  await expect(page.getByTestId('transcription-run-error')).toContainText('关键词最多600字')
  expect(transcribePostCount(traffic)).toBe(before)
  await input.fill(Array.from({ length: 61 }, (_, index) => `词${index}`).join('，'))
  await start.click()
  await expect(page.getByTestId('transcription-run-error')).toContainText('关键词最多60个')
  expect(transcribePostCount(traffic)).toBe(before)
  await input.fill(sixtyHotwords())
  await expect(page.getByTestId('transcription-keywords-count')).toContainText('60/60 个热词')
}

export async function assertProgressStage(page: Page, expected: StageExpectation): Promise<void> {
  const box = progressBox(page, expected.status)
  await expect(box).toBeVisible()
  await expect(box).toHaveAttribute('aria-live', 'polite')
  await expect(page.getByTestId('transcription-status')).toHaveText(expected.label)
  await expect(page.getByTestId('transcription-progress-message')).toHaveText(expected.message)
  await expect(page.getByTestId('transcription-progress-percent')).toHaveText('处理中')
  const bar = page.getByTestId('transcription-progressbar')
  await expect(bar).toHaveAttribute('data-indeterminate', 'true')
  expect(await bar.getAttribute('aria-valuenow')).toBeNull()
  await expect(bar).toHaveAttribute('aria-valuetext', '处理中')
  await expect(page.getByTestId('transcription-progress-time')).toHaveText('已识别音频 0:00 / 0:10')
  await expect(page.getByTestId(`transcription-step-${expected.activeStep}`)).toHaveAttribute(
    'data-step-status',
    'active',
  )
}

export async function waitTranscriptionComplete(page: Page): Promise<void> {
  await expect(progressBox(page, 'succeeded')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('transcription-status')).toHaveText('识别完成')
  await expect(page.getByTestId('transcription-progress-percent')).toHaveText('100%')
  const bar = page.getByTestId('transcription-progressbar')
  await expect(bar).toHaveAttribute('data-indeterminate', 'false')
  await expect(bar).toHaveAttribute('aria-valuenow', '100')
  await expect(bar).toHaveAttribute('aria-valuetext', '100%')
  await expect(page.getByTestId('transcription-progress-time')).toHaveText('已识别音频 0:10 / 0:10')
  for (let index = 0; index < 4; index += 1) {
    await expect(page.getByTestId(`transcription-step-${index}`)).toHaveAttribute('data-step-status', 'done')
  }
  await expect(page.getByTestId('transcription-progress-message')).toHaveText(
    '识别完成，已保存识别原文与校对信息',
  )
  await expect(page.getByTestId('narration-task-version')).toHaveText('v2')
  await expectNotice(page, 'ok', '语音转写已完成，已回填原文（v2）')
  await expect(page.getByTestId('narration-task-script')).toHaveValue(TEN_SECOND_ORIGINAL)
}

export async function waitRetranscribeComplete(page: Page): Promise<void> {
  await expect(progressBox(page, 'succeeded')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('narration-task-version')).toHaveText('v4')
  await expectNotice(page, 'ok', '语音转写已完成，已回填原文（v4）')
  await expect(page.getByTestId('narration-task-script')).toHaveValue(TEN_SECOND_ORIGINAL)
  await expect(page.getByTestId('transcription-progress-percent')).toHaveText('100%')
}

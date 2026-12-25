import { expect, type Page } from '@playwright/test'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { expectUploadRejected, jm004Screenshot } from './jm-004-transcription-web-flow.mts'
import { assertSegmentListenWindows } from './jm-004-transcription-web-media.mts'
import { assertProgressStage, waitTranscriptionComplete } from './jm-004-transcription-web-progress.mts'
import {
  assertReviewContent,
  failRetranscribePreservesDraft,
  retranscribeWithBackup,
  saveCorrectedScript,
} from './jm-004-transcription-web-review.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'

export const CORRECTED_SCRIPT =
  '校订版：今天天气很好，我们一起去公园散步。\n第二遍保留校对：今天天气很好，我们一起去公园散步。'

export async function assertInitialSpeechModel(page: Page): Promise<void> {
  await expect(page.getByTestId('transcription-model-select')).toHaveValue('speech-primary')
  await expect(page.getByTestId('transcription-model-profile')).toHaveAttribute(
    'data-purpose',
    'speech.transcribe',
  )
  await expect(page.getByTestId('model-param-language')).toHaveValue('zh')
  await expect(page.getByTestId('transcription-mode-select')).toHaveValue('medium')
}

export async function assertUploadRejections(page: Page): Promise<void> {
  await expectUploadRejected(
    page,
    { name: '空样片.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(0) },
    '对标视频文件为空',
  )
  await expectUploadRejected(
    page,
    { name: '说明.txt', mimeType: 'text/plain', buffer: Buffer.from('not-video', 'utf8') },
    '对标视频格式不受支持',
  )
}

export async function transcribeTenSecondSample(page: Page): Promise<void> {
  await clickAndAwait(page, page.getByTestId('transcription-start-button'), 'POST', '/transcribe', 202)
  await assertProgressStage(page, {
    status: 'normalizing',
    label: '音轨处理中',
    message: '正在提取视频音轨',
    activeStep: 0,
  })
  await jm004Screenshot(page, '01-normalizing-progress.png')
  await assertProgressStage(page, {
    status: 'transcribing',
    label: '文字识别中',
    message: '正在分析人声并识别文字，等待本轮结果',
    activeStep: 2,
  })
  await jm004Screenshot(page, '02-transcribing-progress.png')
  await assertProgressStage(page, {
    status: 'saving',
    label: '正在保存',
    message: '文字识别完成，正在备份文案、整理校对信息并保存',
    activeStep: 3,
  })
  await waitTranscriptionComplete(page)
  await assertReviewContent(page)
  await assertSegmentListenWindows(page)
  await jm004Screenshot(page, '03-completed-review.png')
}

export async function saveRetranscribeAndFail(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<void> {
  await saveCorrectedScript(page, taskId, CORRECTED_SCRIPT)
  await jm004Screenshot(page, '05-corrected-saved.png')
  await retranscribeWithBackup(page, services, CORRECTED_SCRIPT)
  await jm004Screenshot(page, '06-retranscribe-backups.png')
  await failRetranscribePreservesDraft(page, services, CORRECTED_SCRIPT)
  await jm004Screenshot(page, '07-failure-preserves-draft.png')
}

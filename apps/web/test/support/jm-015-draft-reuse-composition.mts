import { createHash } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { syntheticClip } from '../../../api/test/support/jm-014-composition-media.mts'
import { assertNoSecretLeak } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import {
  LINE,
  resetSegmentReviewScenario,
  setSegmentReviewScenario,
} from './jm-013-segment-review-web-flow.mts'
import {
  composeViaApi,
  readTaskVersion,
  reviewClipViaApi,
  uploadClipViaApi,
} from './jm-014-composition-web-flow.mts'
import {
  assertJm015SafeExport,
  createJm015Task,
  downloadJm015Bytes,
  downloadJm015Json,
  expectNotice,
  getJm015Task,
  openJm015Task,
  openJm015Workspace,
  type Jm015Task,
} from './jm-015-web-flow.mts'

const SECOND_TEXT = '第二段合成成片文案内容'

type PreparedComposition = {
  taskC: Jm015Task
  outputFile: string
  outputSha: string
}

async function prepareCompositionTask(services: NarrationWebServices): Promise<PreparedComposition> {
  const taskC = await createJm015Task(services, {
    name: 'JM-015 历史成片任务',
    script: `${LINE}${SECOND_TEXT}`,
    scene: 'JM-015 合成成片场景',
    speed: 1,
    budget: 120,
    segments: [
      { index: 1, text: LINE, duration: 5, status: 'draft', cost: 0, file: null },
      { index: 2, text: SECOND_TEXT, duration: 5, status: 'draft', cost: 0, file: null },
    ],
  })
  const red = syntheticClip({ color: 'red', seconds: 4 })
  const blue = syntheticClip({ color: 'blue', seconds: 4 })
  await uploadClipViaApi(services, taskC.id, 0, red, '第01段红.mp4')
  await uploadClipViaApi(services, taskC.id, 1, blue, '第02段蓝.mp4')
  setSegmentReviewScenario(services, LINE)
  await reviewClipViaApi(services, taskC.id, 0)
  setSegmentReviewScenario(services, SECOND_TEXT)
  await reviewClipViaApi(services, taskC.id, 1)
  resetSegmentReviewScenario(services)
  const version = await readTaskVersion(services, taskC.id)
  const composed = await composeViaApi(services, taskC.id, version)
  return {
    taskC,
    outputFile: composed.composition.output.fileName,
    outputSha: composed.composition.output.sha256,
  }
}

async function restartAndCheckHistory(
  page: Page,
  services: NarrationWebServices,
  prepared: PreparedComposition,
) {
  const { taskC, outputFile } = prepared
  const { blocked, traffic } = await openJm015Workspace(page, services)
  await openJm015Task(page, taskC.id)
  await expectNotice(page, 'ok', '已打开口播任务')
  const restartResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith(`/jm/tasks/${taskC.id}/restart`),
  )
  await page.getByTestId('narration-task-restart').click()
  await page.getByTestId('narration-restart-confirm-submit').click()
  expect((await restartResponse).status()).toBe(200)
  await expectNotice(page, 'ok', '已在当前任务开始第2轮')
  const history = page.getByTestId('narration-round-history')
  await expect(history).toHaveAttribute('data-loaded', 'true')
  const item = page.getByTestId('narration-round-item')
  await expect(item)
    .toContainText('历史视频与记录（1轮）')
    .catch(() => undefined)
  await expect(history).toContainText('历史视频与记录（1轮）')
  await expect(item).toHaveAttribute('data-output-file', outputFile)
  await expect(item).toContainText(outputFile)
  await expect(page.getByTestId('narration-round-download-full_video')).toBeVisible()
  await services.screenshot(page, '15-composition-history.png')
  return { blocked, traffic }
}

async function assertCompositionDownloads(
  page: Page,
  services: NarrationWebServices,
  prepared: PreparedComposition,
) {
  const { outputFile, outputSha } = prepared
  const fullDownload = await downloadJm015Bytes(page, page.getByTestId('narration-round-download-full_video'))
  expect(fullDownload.name).toBe(outputFile)
  expect(fullDownload.bytes.byteLength).toBeGreaterThan(0)
  expect(createHash('sha256').update(fullDownload.bytes).digest('hex')).toBe(outputSha)
  const segmentDownload = await downloadJm015Bytes(
    page,
    page.getByTestId('narration-round-download-segment-1'),
  )
  expect(segmentDownload.bytes.byteLength).toBeGreaterThan(0)
  expect(segmentDownload.name).toMatch(/\.mp4$/u)
  const record = await downloadJm015Json(page, page.getByTestId('narration-round-download-record'))
  assertJm015SafeExport(record.text, services)
  const recordOutput = record.data.output as Record<string, unknown>
  expect(recordOutput.file_name).toBe(outputFile)
  expect(record.data.segments).toHaveLength(2)
}

async function assertCompositionExport(
  page: Page,
  services: NarrationWebServices,
  taskC: Jm015Task,
  outputFile: string,
) {
  const exported = await downloadJm015Json(page, page.getByTestId('narration-export-script'))
  assertJm015SafeExport(exported.text, services)
  const exportHistory = exported.data.history as Record<string, unknown>[]
  expect((exportHistory[0]?.output as Record<string, unknown>)?.file_name).toBe(outputFile)
  const afterRestart = await getJm015Task(services, taskC.id)
  expect(exported.data.task_id).toBe(taskC.id)
  expect(exported.data.task_version).toBe(afterRestart.version)
  await services.screenshot(page, '16-composition-exported.png')
}

export async function runCompositionHistoryScenario(page: Page, services: NarrationWebServices) {
  const prepared = await prepareCompositionTask(services)
  try {
    const { blocked, traffic } = await restartAndCheckHistory(page, services, prepared)
    await assertCompositionDownloads(page, services, prepared)
    await assertCompositionExport(page, services, prepared.taskC, prepared.outputFile)
    await assertNoSecretLeak(page, traffic, services)
    expect(blocked).toEqual([])
  } finally {
    resetSegmentReviewScenario(services)
  }
}

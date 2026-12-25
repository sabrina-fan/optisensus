import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import { expectNotice, waitNarrationPage } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { clickAndAwait, type ModelTraffic } from './sh-004-models-web-flow.mts'
import {
  repeatedTenSecondTimeline,
  tenSecondDurationPts,
} from '../../../api/test/support/jm-004-transcription-fixtures.mts'

export const JM004_SCREENSHOT_DIR = resolve(root, '.scratch/delivery/evidence/JM-004')
export const INITIAL_SCRIPT = '旧校订稿'
export const TEN_SECOND_LINE = '今天天气很好，我们一起去公园散步。'
export const TEN_SECOND_ORIGINAL = `${TEN_SECOND_LINE}${TEN_SECOND_LINE}`
export const TEN_SECOND_RAW_LINE = '今天天氣很好,我們一起去公園散步。'
export const TEN_SECOND_RAW = `${TEN_SECOND_RAW_LINE}\n${TEN_SECOND_RAW_LINE}`
export const TEN_SECOND_BEFORE_PUNCTUATION =
  '今天天气很好,我们一起去公园散步。今天天气很好,我们一起去公园散步。'
export const BENCHMARK_FILE_NAME = '合成10秒重复口播.mp4'
export const BENCHMARK_BYTES = Buffer.from('synthetic-jm-004-ten-second-sample-0001', 'utf8')

export async function jm004Screenshot(page: Page, name: string): Promise<void> {
  await mkdir(JM004_SCREENSHOT_DIR, { recursive: true })
  await page.screenshot({ path: resolve(JM004_SCREENSHOT_DIR, name), fullPage: true })
}

export async function openNarrationPage(
  page: Page,
  services: NarrationWebServices,
  canWrite: boolean,
): Promise<void> {
  await page.goto(
    `${services.webBase}/workbench/jm/projects/${services.projectId}/narration?workspaceId=${services.workspaceId}`,
    { waitUntil: 'networkidle' },
  )
  await waitNarrationPage(page, services, canWrite)
}

export async function createJm004Task(page: Page, script = INITIAL_SCRIPT): Promise<string> {
  await page.getByTestId('narration-task-new').click()
  await expect(page.getByTestId('narration-task-version')).toHaveText('未保存')
  await page.getByTestId('narration-task-name').fill('JM-004 十秒重复口播')
  await page.getByTestId('narration-task-script').fill(script)
  await page.getByTestId('narration-task-scene').fill('JM-004 合成场景')
  const stateLoaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/transcription'),
  )
  await clickAndAwait(page, page.getByTestId('narration-task-save'), 'POST', '/jm/tasks', 201)
  await expectNotice(page, 'ok', '草稿已保存（v1）')
  await expect(page.getByTestId('narration-task-version')).toHaveText('v1')
  const item = page.getByTestId('narration-task-item').first()
  await expect(item).toHaveAttribute('data-version', '1')
  const taskId = await item.getAttribute('data-task-id')
  expect(taskId).toBeTruthy()
  expect((await stateLoaded).status()).toBe(200)
  return taskId!
}

export async function expectUploadRejected(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
  fragment: string,
): Promise<void> {
  await page.getByTestId('transcription-file-input').setInputFiles(file)
  const error = page.getByTestId('transcription-upload-error')
  await expect(error).toBeVisible()
  await expect(error).toContainText(fragment)
}

export async function uploadJm004Benchmark(page: Page, services: NarrationWebServices): Promise<void> {
  const completion = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/complete'),
  )
  await page.route(`${services.assetsBase}/**`, async (route) => {
    if (route.request().method() === 'PUT') await new Promise((done) => setTimeout(done, 90))
    await route.continue()
  })
  await page.getByTestId('transcription-file-input').setInputFiles({
    name: BENCHMARK_FILE_NAME,
    mimeType: 'video/mp4',
    buffer: BENCHMARK_BYTES,
  })
  const progress = page.getByTestId('transcription-upload-progress')
  await expect(progress).toBeVisible()
  await expect(progress).toContainText(BENCHMARK_FILE_NAME)
  const response = await completion
  expect(response.status()).toBe(201)
  await page.unroute(`${services.assetsBase}/**`)
  await expect(progress).toHaveCount(0)
  await expect(page.getByTestId('transcription-upload-error')).toHaveCount(0)
  const sha256 = createHash('sha256').update(BENCHMARK_BYTES).digest('hex')
  const benchmark = page.getByTestId('transcription-benchmark')
  await expect(benchmark).toBeVisible()
  await expect(benchmark).toHaveAttribute('data-sha256', sha256)
  await expect(benchmark).toContainText(BENCHMARK_FILE_NAME)
  await expect(benchmark).toContainText(`${BENCHMARK_BYTES.length} 字节`)
  await expect(page.getByTestId('transcription-benchmark-sha256')).toContainText(sha256)
}

export function setTenSecondScenario(
  services: NarrationWebServices,
  input: {
    submitStatus?: 'normalizing' | 'transcribing'
    steps?: readonly ('normalizing' | 'transcribing' | 'succeeded' | 'failed' | 'cancelled')[]
    error?: { code: string; retryable: boolean }
  } = {},
): void {
  services.simulator.setSpeechScenario({
    submitStatus: input.submitStatus ?? 'normalizing',
    steps: input.steps ?? [
      'normalizing',
      'normalizing',
      'transcribing',
      'transcribing',
      'transcribing',
      'succeeded',
      'succeeded',
    ],
    timeline: repeatedTenSecondTimeline(),
    durationPts: tenSecondDurationPts,
    ...(input.error === undefined ? {} : { error: input.error }),
  })
}

export function transcribePostCount(traffic: ModelTraffic): number {
  return traffic.requests.filter(
    (request) => request.method === 'POST' && new URL(request.url).pathname.endsWith('/transcribe'),
  ).length
}

export function putCount(traffic: ModelTraffic): number {
  return traffic.requests.filter((request) => request.method === 'PUT').length
}

export function sixtyHotwords(): string {
  return Array.from({ length: 60 }, (_, index) => `词${index}`).join('，')
}

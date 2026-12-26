import assert from 'node:assert/strict'
import { expect, type Locator, type Page, type Response } from '@playwright/test'
import type { JmGenerationAttempt } from '../../lib/jm-generation-types.ts'
import { loginNarration } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openNarrationPage } from './jm-004-transcription-web-flow.mts'
import { setSegmentReviewScenario } from './jm-013-segment-review-web-flow.mts'
import {
  assertAsyncPendingPanel,
  assertAsyncSucceededPanel,
} from './jm-010-generation-web-async-assertions.mts'
import {
  assertFirstAttemptPayload,
  assertFirstGeneratedPanel,
  assertReplaceAttempt,
  assertReplaceHistory,
  assertSecondAttemptPayload,
  assertSecondGeneratedPanel,
  assertWebApiFirstSegment,
} from './jm-010-generation-web-assertions.mts'
import {
  WEB_GEN_SEGMENT_1,
  WEB_GEN_SEGMENT_2,
  createGenerationTaskViaUi,
  getTaskViaApi,
  reloadAndOpenGenerationTask,
  saveSegmentsViaApi,
  seedGeneratedArtifact,
  seedTailFrameFixture,
} from './jm-010-generation-web-flow.mts'
import type { GenerationEnvelope } from './jm-010-generation-web-flow.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'

async function bodyOf(response: Response): Promise<GenerationEnvelope> {
  return (await response.json()) as GenerationEnvelope
}

function segmentTaskPath(taskId: string, suffix: string): string {
  return `/tasks/${taskId}/${suffix}`
}

async function submitGenerationStep(
  page: Page,
  taskId: string,
  testId: string,
  action: 'submit' | 'replace',
): Promise<GenerationEnvelope> {
  const response = await clickAndAwait(
    page,
    page.getByTestId(testId),
    'POST',
    `/tasks/${taskId}/generation/${action}`,
    200,
  )
  return bodyOf(response)
}

async function reviewAndConfirmSegment(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  reviewIndex: number,
  text: string,
): Promise<void> {
  setSegmentReviewScenario(services, text, { durationMs: 2400 })
  await expect(page.getByTestId(`segment-review-button-${reviewIndex}`)).toBeEnabled()
  await clickAndAwait(
    page,
    page.getByTestId(`segment-review-button-${reviewIndex}`),
    'POST',
    segmentTaskPath(taskId, `segments/${reviewIndex}/review`),
    200,
  )
  await expect(page.getByTestId(`segment-state-${reviewIndex}`)).toHaveAttribute('data-state', 'passed')
  await page.getByTestId(`segment-confirm-button-${reviewIndex}`).click()
  await expect(page.getByTestId(`segment-confirm-dialog-${reviewIndex}`)).toBeVisible()
  await clickAndAwait(
    page,
    page.getByTestId(`segment-confirm-submit-${reviewIndex}`),
    'POST',
    segmentTaskPath(taskId, `segments/${reviewIndex}/confirm`),
    200,
  )
  await expect(page.getByTestId(`segment-state-${reviewIndex}`)).toHaveAttribute('data-state', 'confirmed')
}

export async function openNarrationGenerationFlow(
  page: Page,
  services: NarrationWebServices,
): Promise<string> {
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  const taskId = await createGenerationTaskViaUi(page, services, {
    name: 'JM-010 口播两段编排',
    script: `${WEB_GEN_SEGMENT_1}\n${WEB_GEN_SEGMENT_2}`,
  })
  const saved = await saveSegmentsViaApi(services, taskId, [
    { text: WEB_GEN_SEGMENT_1, duration: 5 },
    { text: WEB_GEN_SEGMENT_2, duration: 6 },
  ])
  expect(saved.version).toBe(3)
  await reloadAndOpenGenerationTask(page, services, taskId)
  return taskId
}

export async function submitFirstNarrationSegment(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  panel: Locator,
): Promise<JmGenerationAttempt> {
  const submit1Body = await submitGenerationStep(page, taskId, 'narration-generation-submit-1', 'submit')
  assert.equal(submit1Body.status, 'ok')
  assert.equal(submit1Body.replayed, false)
  const attempt1 = submit1Body.attempt
  assert.ok(attempt1, '第 1 段提交响应缺少 attempt')
  assertFirstAttemptPayload(attempt1)
  await assertFirstGeneratedPanel(page, attempt1)
  await assertWebApiFirstSegment(page, panel, services, taskId, attempt1)
  return attempt1
}

export async function extractTailFrameForSecondSegment(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  panel: Locator,
  attempt1: JmGenerationAttempt,
): Promise<void> {
  seedGeneratedArtifact(services, attempt1)
  assert.ok(attempt1.artifact, '第 1 段生成记录缺少 artifact')
  seedTailFrameFixture(services, attempt1.artifact.platformVersionId)
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('segment-state-0')).toHaveAttribute('data-state', 'unreviewed')
  await reviewAndConfirmSegment(page, services, taskId, 0, WEB_GEN_SEGMENT_1)
  const confirmedTask = await getTaskViaApi(services, taskId)
  assert.ok(typeof confirmedTask.version === 'number' && Number.isSafeInteger(confirmedTask.version))
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${confirmedTask.version}`)
  await expect(panel).toHaveAttribute('data-task-version', String(confirmedTask.version))
  await expect(page.getByTestId('segment-version-0-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('narration-extract-tail-frame')).toBeEnabled()
  await expect(page.getByTestId('narration-tail-frame-source')).toContainText('generated-')
  const tailResponse = await clickAndAwait(
    page,
    page.getByTestId('narration-extract-tail-frame'),
    'POST',
    segmentTaskPath(taskId, 'tail-frame'),
    200,
  )
  const tailBody = (await tailResponse.json()) as { task: { version: number } }
  await expect(page.getByTestId('narration-tail-frame-status')).toHaveText('缓存有效')
  await expect(page.getByTestId('narration-tail-frame-cache')).toContainText('720×1280')
  await expect(panel).toHaveAttribute('data-task-version', String(tailBody.task.version))
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${tailBody.task.version}`)
  await services.screenshot(page, '03-tail-frame-ready.png')
}

export async function submitSecondNarrationSegment(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<JmGenerationAttempt> {
  const submit2Body = await submitGenerationStep(page, taskId, 'narration-generation-submit-2', 'submit')
  const attempt2 = submit2Body.attempt
  assert.ok(attempt2, '第 2 段提交响应缺少 attempt')
  assertSecondAttemptPayload(attempt2)
  await assertSecondGeneratedPanel(page, attempt2)
  seedGeneratedArtifact(services, attempt2)
  await reviewAndConfirmSegment(page, services, taskId, 1, WEB_GEN_SEGMENT_2)
  await services.screenshot(page, '04-two-segments-confirmed.png')
  return attempt2
}

export async function replaceSecondNarrationSegment(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  panel: Locator,
  attempt2: JmGenerationAttempt,
): Promise<JmGenerationAttempt> {
  const replacePrompt = '替换提示：第二段更换口播画面并重新生成。'
  await expect(page.getByTestId('narration-prompt-text-2')).toBeEnabled()
  await page.getByTestId('narration-prompt-text-2').fill(replacePrompt)
  const promptResponse = await clickAndAwait(
    page,
    page.getByTestId('narration-prompts-save'),
    'PUT',
    segmentTaskPath(taskId, 'prompts'),
    200,
  )
  const promptBody = (await promptResponse.json()) as { task: { version: number } }
  await expect(panel).toHaveAttribute('data-task-version', String(promptBody.task.version))
  await expect(page.getByTestId('narration-generation-replace-2')).toBeEnabled()
  const replaceBody = await submitGenerationStep(page, taskId, 'narration-generation-replace-2', 'replace')
  const attempt3 = replaceBody.attempt
  assert.ok(attempt3, '单段替换响应缺少 attempt')
  assertReplaceAttempt(attempt3, attempt2, replacePrompt)
  await assertReplaceHistory(page, attempt2, attempt3)
  return attempt3
}

export function stopNarrationGeneration(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<{
  stopBody: GenerationEnvelope
  submitsBeforeStop: number
  stopReason: string
}> {
  const submitsBeforeStop = services.simulator.operations.filter(
    (operation) => operation.kind === 'submit',
  ).length
  const stopReason = '合成验收停止后续段'
  return stopGenerationRequest(page, taskId, stopReason).then((stopBody) => ({
    stopBody,
    submitsBeforeStop,
    stopReason,
  }))
}

async function stopGenerationRequest(
  page: Page,
  taskId: string,
  stopReason: string,
): Promise<GenerationEnvelope> {
  await page.getByTestId('narration-generation-stop-reason').fill(stopReason)
  const stopResponse = await clickAndAwait(
    page,
    page.getByTestId('narration-generation-stop'),
    'POST',
    `/tasks/${taskId}/generation/stop`,
    200,
  )
  return bodyOf(stopResponse)
}

export async function submitAsyncFirstNarrationSegment(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<JmGenerationAttempt> {
  const panel = page.getByTestId('narration-generation-panel')
  await expect(panel).toHaveAttribute('data-can-write', 'true')
  await expect(page.getByTestId('narration-generation-plan-1')).toHaveText('720p 标准生成（口播首段）')
  await expect(page.getByTestId('narration-generation-submit-1')).toBeEnabled()
  const submitBody = await submitGenerationStep(page, taskId, 'narration-generation-submit-1', 'submit')
  const pending = submitBody.attempt
  assert.ok(pending, '异步提交响应缺少 attempt')
  assert.equal(pending.status, 'pending')
  assert.equal(pending.resolution, '720p')
  assert.equal(pending.parameters.draft, false)
  assert.equal(pending.parameters.omniReferenceTaskType, 'reference')
  assert.ok(pending.invocationId && pending.invocationId.length > 0)
  assert.ok(pending.providerRequestId && pending.providerRequestId.length > 0)
  assert.equal(pending.versionId, null)
  assert.equal(pending.artifact, null)
  assert.equal(pending.completedAt, null)
  await assertAsyncPendingPanel(page, pending)
  await services.screenshot(page, '07-async-pending.png')
  return pending
}

export async function refreshAsyncFirstNarrationSegment(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  pending: JmGenerationAttempt,
): Promise<JmGenerationAttempt> {
  const refreshBody = await submitRefreshStep(page, taskId)
  const succeeded = refreshBody.attempt
  assert.ok(succeeded, '查单响应缺少 attempt')
  assertRefreshAttempt(succeeded, pending)
  await assertAsyncSucceededPanel(page, pending, succeeded)
  await services.screenshot(page, '08-async-refreshed.png')
  return succeeded
}

async function submitRefreshStep(page: Page, taskId: string): Promise<GenerationEnvelope> {
  const response = await clickAndAwait(
    page,
    page.getByTestId('narration-generation-refresh-1'),
    'POST',
    `/tasks/${taskId}/generation/refresh`,
    200,
  )
  return bodyOf(response)
}

function assertRefreshAttempt(succeeded: JmGenerationAttempt, pending: JmGenerationAttempt): void {
  assert.equal(succeeded.attemptId, pending.attemptId)
  assert.equal(succeeded.status, 'succeeded')
  assert.equal(succeeded.invocationId, pending.invocationId)
  assert.equal(succeeded.providerRequestId, pending.providerRequestId)
  assert.equal(succeeded.resolution, '720p')
  assert.equal(succeeded.versionNumber, 1)
  assert.ok(succeeded.versionId)
  assert.ok(succeeded.artifact)
  assert.equal(succeeded.artifact.width, 720)
  assert.equal(succeeded.artifact.height, 1280)
}

import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'
import type { JmGenerationAttempt, JmGenerationView } from '../../lib/jm-generation-types.ts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import {
  getBudgetViaApi,
  getGenerationViaApi,
  getSegmentReviewsViaApi,
  getTaskViaApi,
} from './jm-010-generation-web-flow.mts'

export type StoppedGenerationEnvelope = {
  status: string
  generation: JmGenerationView
  attempt: JmGenerationAttempt | null
}

export async function assertInitialNarrationPanel(
  page: Page,
  panel: Locator,
  services: NarrationWebServices,
): Promise<void> {
  await expect(panel).toHaveAttribute('data-can-write', 'true')
  await expect(panel).toHaveAttribute('data-stopped', 'false')
  await expect(panel).toHaveAttribute('data-task-version', '3')
  await expect(page.getByTestId('narration-generation-readonly')).toHaveCount(0)
  const policy = page.getByTestId('narration-generation-policy')
  await expect(policy).toContainText('口播首段按 720p 标准生成')
  await expect(policy).toContainText('后续段按 480p 样片生成并引用第一段尾帧')
  await expect(policy).toContainText('带看各段 480p')
  await expect(policy).toContainText('停止后不再派发下一段')
  await expect(policy).toContainText('超时不会自动换账号')
  await expect(policy).toContainText('失效参考必须重新复核确认')
  await expect(page.getByTestId('narration-generation-status')).toContainText('可编排提交 · 任务 v3')
  await expect(page.getByTestId('narration-generation-plan-1')).toHaveText('720p 标准生成（口播首段）')
  await expect(page.getByTestId('narration-generation-plan-2')).toHaveText('480p 样片生成（引用第一段尾帧）')
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'none')
  await expect(page.getByTestId('narration-generation-state-2')).toHaveAttribute('data-status', 'none')
  await expect(page.getByTestId('narration-generation-submit-1')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-submit-2')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-replace-1')).toHaveCount(0)
  await expect(page.getByTestId('narration-generation-refresh-1')).toHaveCount(0)
  await services.screenshot(page, '01-generation-initial.png')
}

export function assertFirstAttemptPayload(attempt1: JmGenerationAttempt): void {
  assert.equal(attempt1.segmentIndex, 1)
  assert.equal(attempt1.mode, 'generate')
  assert.equal(attempt1.status, 'succeeded')
  assert.equal(attempt1.resolution, '720p')
  assert.equal(attempt1.aspectRatio, '9:16')
  assert.equal(attempt1.parameters.draft, false)
  assert.equal(attempt1.parameters.omniReferenceTaskType, 'reference')
  assert.equal(attempt1.versionNumber, 1)
  assert.ok(attempt1.providerRequestId && attempt1.providerRequestId.length > 0)
  assert.ok(attempt1.invocationId && attempt1.invocationId.length > 0)
  assert.ok(attempt1.versionId && attempt1.versionId.length > 0)
  assert.ok(attempt1.artifact, '第 1 段生成记录缺少 artifact')
  assert.equal(attempt1.artifact.width, 720)
  assert.equal(attempt1.artifact.height, 1280)
  assert.deepEqual(
    attempt1.references.map((reference) => reference.label),
    ['person', 'voice'],
  )
  assert.equal(attempt1.continuity, null)
}

export async function assertFirstGeneratedPanel(page: Page, attempt1: JmGenerationAttempt): Promise<void> {
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-state-1')).toHaveText('已完成')
  await expect(page.getByTestId('narration-generation-provider-1')).toContainText(attempt1.providerRequestId!)
  await expect(page.getByTestId('narration-generation-version-1')).toContainText('成片版本 v1')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText(attempt1.versionId!)
  const artifact1 = page.getByTestId('narration-generation-artifact-1')
  await expect(artifact1).toHaveAttribute('data-width', '720')
  await expect(artifact1).toHaveAttribute('data-height', '1280')
  await expect(artifact1).toHaveAttribute('data-platform-version-id', attempt1.artifact!.platformVersionId)
  await expect(artifact1).toHaveAttribute('data-digest', attempt1.artifact!.digest)
  await expect(page.getByTestId('narration-generation-references-1')).toHaveAttribute(
    'data-reference-labels',
    'person,voice',
  )
  await expect(page.getByTestId('narration-generation-meta-1')).toContainText('720p')
  await expect(page.getByTestId('narration-generation-meta-1')).toContainText('video-generation')
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('第1段生成完成')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('v1')
  await expect(page.getByTestId('narration-generation-replace-1')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-submit-1')).toHaveCount(0)
  const checkBill = page.getByTestId('narration-generation-refresh-1')
  await expect(checkBill).toHaveCount(1)
  await expect(checkBill).toHaveText('查单')
  await expect(checkBill).toBeEnabled()
  await expect(
    page.getByTestId('jm-price-1').getByText('供应商实扣 0.000080 元', { exact: true }),
  ).toHaveCount(1)
}

export async function assertWebApiFirstSegment(
  page: Page,
  panel: Locator,
  services: NarrationWebServices,
  taskId: string,
  attempt1: JmGenerationAttempt,
): Promise<void> {
  const generationAfter1 = await getGenerationViaApi(services, taskId)
  assert.equal(generationAfter1.attempts.length, 1)
  assert.deepEqual(generationAfter1.attempts[0], attempt1)
  const taskAfter1 = await getTaskViaApi(services, taskId)
  assert.equal(taskAfter1.version, generationAfter1.taskVersion)
  await expect(panel).toHaveAttribute('data-task-version', String(generationAfter1.taskVersion))
  await expect(page.getByTestId('narration-task-version')).toHaveText(`v${generationAfter1.taskVersion}`)
  await services.screenshot(page, '02-segment1-generated.png')
}

export function assertSecondAttemptPayload(attempt2: JmGenerationAttempt): void {
  assert.equal(attempt2.segmentIndex, 2)
  assert.equal(attempt2.mode, 'generate')
  assert.equal(attempt2.status, 'succeeded')
  assert.equal(attempt2.resolution, '480p')
  assert.equal(attempt2.parameters.draft, true)
  assert.equal(attempt2.parameters.omniReferenceTaskType, 'reference')
  assert.equal(attempt2.versionNumber, 1)
  assert.ok(attempt2.providerRequestId && attempt2.providerRequestId.length > 0)
  assert.ok(attempt2.versionId && attempt2.versionId.length > 0)
  assert.ok(attempt2.artifact, '第 2 段生成记录缺少 artifact')
  assert.equal(attempt2.artifact.width, 496)
  assert.equal(attempt2.artifact.height, 864)
  assert.deepEqual(
    attempt2.references.map((reference) => reference.label),
    ['person', 'tail_frame', 'voice'],
  )
}

export async function assertSecondGeneratedPanel(page: Page, attempt2: JmGenerationAttempt): Promise<void> {
  await expect(page.getByTestId('narration-generation-state-2')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-provider-2')).toContainText(attempt2.providerRequestId!)
  await expect(page.getByTestId('narration-generation-version-2')).toContainText('成片版本 v1')
  await expect(page.getByTestId('narration-generation-version-2')).toContainText(attempt2.versionId!)
  const artifact2 = page.getByTestId('narration-generation-artifact-2')
  await expect(artifact2).toHaveAttribute('data-width', '496')
  await expect(artifact2).toHaveAttribute('data-height', '864')
  await expect(artifact2).toHaveAttribute('data-platform-version-id', attempt2.artifact!.platformVersionId)
  await expect(page.getByTestId('narration-generation-references-2')).toHaveAttribute(
    'data-reference-labels',
    'person,tail_frame,voice',
  )
  await expect(page.getByTestId('narration-generation-notice')).toContainText('第2段生成完成')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('480p')
  await expect(page.getByTestId('narration-generation-replace-2')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-submit-2')).toHaveCount(0)
}

export function assertReplaceAttempt(
  attempt3: JmGenerationAttempt,
  attempt2: JmGenerationAttempt,
  replacePrompt: string,
): void {
  assert.ok(attempt3.artifact, '替换记录缺少 artifact')
  assert.equal(attempt3.segmentIndex, 2)
  assert.equal(attempt3.mode, 'replace')
  assert.equal(attempt3.status, 'succeeded')
  assert.equal(attempt3.resolution, '480p')
  assert.equal(attempt3.parameters.draft, true)
  assert.equal(attempt3.parameters.omniReferenceTaskType, 'reference')
  assert.equal(attempt3.prompt, replacePrompt)
  assert.equal(attempt3.versionNumber, 2)
  assert.notEqual(attempt3.versionId, attempt2.versionId)
  assert.notEqual(attempt3.providerRequestId, attempt2.providerRequestId)
  assert.notEqual(attempt3.artifact.platformVersionId, attempt2.artifact!.platformVersionId)
  assert.notEqual(attempt3.artifact.digest, attempt2.artifact!.digest)
}

export async function assertReplaceHistory(
  page: Page,
  attempt2: JmGenerationAttempt,
  attempt3: JmGenerationAttempt,
): Promise<void> {
  const history2 = page.getByTestId('narration-generation-history-2')
  await expect(history2.locator('li')).toHaveCount(2)
  const oldAttempt = page.getByTestId(`narration-generation-attempt-${attempt2.attemptId}`)
  await expect(oldAttempt).toHaveAttribute('data-mode', 'generate')
  await expect(oldAttempt).toHaveAttribute('data-version-number', '1')
  await expect(oldAttempt).toHaveAttribute('data-version-id', attempt2.versionId!)
  const newAttempt = page.getByTestId(`narration-generation-attempt-${attempt3.attemptId}`)
  await expect(newAttempt).toHaveAttribute('data-mode', 'replace')
  await expect(newAttempt).toHaveAttribute('data-version-number', '2')
  await expect(newAttempt).toHaveAttribute('data-version-id', attempt3.versionId!)
  await expect(page.getByTestId('narration-generation-history-1').locator('li')).toHaveCount(1)
  await expect(page.getByTestId('narration-generation-notice')).toContainText('第2段替换完成')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('v2')
}

export async function assertOldVersionPreserved(
  services: NarrationWebServices,
  page: Page,
  taskId: string,
  attempt2: JmGenerationAttempt,
  attempt3: JmGenerationAttempt,
): Promise<void> {
  await expect(page.getByTestId('segment-state-1')).toHaveAttribute('data-state', 'unreviewed')
  await expect(page.getByTestId('segment-version-1-1')).toHaveAttribute('data-active', 'false')
  await expect(page.getByTestId('segment-version-1-1')).toHaveAttribute('data-confirmed', 'true')
  await expect(page.getByTestId('segment-version-1-2')).toHaveAttribute('data-active', 'true')
  await expect(page.getByTestId('segment-version-1-2')).toHaveAttribute('data-confirmed', 'false')
  const reviewState = await getSegmentReviewsViaApi(services, taskId)
  const seg2Review = reviewState.segments[1]!
  assert.equal(seg2Review.activeVersionId, attempt3.versionId)
  assert.equal(seg2Review.versions.length, 2)
  const oldVersion = seg2Review.versions.find((version) => version.versionId === attempt2.versionId)
  const newVersion = seg2Review.versions.find((version) => version.versionId === attempt3.versionId)
  assert.ok(oldVersion && newVersion)
  assert.equal(oldVersion.isActive, false)
  assert.ok(oldVersion.confirmation, '旧版本确认记录应保留')
  assert.equal(newVersion.isActive, true)
  assert.equal(newVersion.confirmation, null)
  const generationAfterReplace = await getGenerationViaApi(services, taskId)
  assert.equal(generationAfterReplace.attempts.length, 3)
  const persistedOld = generationAfterReplace.attempts.find(
    (attempt) => attempt.attemptId === attempt2.attemptId,
  )
  assert.equal(persistedOld?.status, 'succeeded')
  assert.equal(persistedOld?.versionNumber, 1)
  assert.equal(persistedOld?.versionId, attempt2.versionId)
  await services.screenshot(page, '05-replaced-v2-history.png')
}

export async function assertStoppedNarration(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
  panel: Locator,
  stop: {
    stopBody: StoppedGenerationEnvelope
    submitsBeforeStop: number
    stopReason: string
  },
): Promise<void> {
  const { stopBody, submitsBeforeStop, stopReason } = stop
  assert.equal(stopBody.status, 'ok')
  assert.equal(stopBody.attempt, null)
  assert.equal(stopBody.generation.stopped, true)
  assert.equal(stopBody.generation.stopReason, stopReason)
  assert.equal(stopBody.generation.activeAttemptId, null)
  await expect(panel).toHaveAttribute('data-stopped', 'true')
  await expect(page.getByTestId('narration-generation-status')).toHaveAttribute('data-stopped', 'true')
  await expect(page.getByTestId('narration-generation-status')).toContainText('已停止')
  await expect(page.getByTestId('narration-generation-status')).toContainText(
    `任务 v${stopBody.generation.taskVersion}`,
  )
  await expect(page.getByTestId('narration-generation-summary')).toContainText(`停止原因：${stopReason}`)
  await expect(page.getByTestId('narration-generation-stop')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-stop-reason')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-replace-1')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-replace-2')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-notice')).toContainText('已停止生成')
  await expect(page.getByTestId('narration-generation-notice')).toContainText(stopReason)
  await assertStoppedPersistence(services, taskId, stopBody.generation, submitsBeforeStop, stopReason)
  await services.screenshot(page, '06-stopped.png')
}

async function assertStoppedPersistence(
  services: NarrationWebServices,
  taskId: string,
  generation: JmGenerationView,
  submitsBeforeStop: number,
  stopReason: string,
): Promise<void> {
  const generationAfterStop = await getGenerationViaApi(services, taskId)
  assert.equal(generationAfterStop.stopped, true)
  assert.equal(generationAfterStop.stopReason, stopReason)
  assert.equal(generationAfterStop.activeAttemptId, null)
  const submitsAfterStop = services.simulator.operations.filter(
    (operation) => operation.kind === 'submit',
  ).length
  assert.equal(submitsAfterStop, submitsBeforeStop, '停止后不得再派发新的提交')
  const taskAfterStop = await getTaskViaApi(services, taskId)
  const taskVersionAfterStop = taskAfterStop.version
  assert.equal(typeof taskVersionAfterStop, 'number')
  assert.ok(typeof taskVersionAfterStop === 'number' && taskVersionAfterStop >= generation.taskVersion)
}

export async function assertSettledBudget(
  services: NarrationWebServices,
  taskId: string,
  requestCount: number,
  total: number,
): Promise<void> {
  const budget = await getBudgetViaApi(services, taskId)
  assert.equal(budget.requests.length, requestCount)
  for (const request of budget.requests) {
    assert.equal(request.status, 'settled')
    assert.equal(request.measured_quantity, 80)
    assert.equal(request.settled_amount, 80)
  }
  assert.equal(budget.actual_spent_total, total)
  assert.equal(budget.reserved_total, 0)
  assert.equal(budget.account?.settled_amount, total)
  assert.equal(budget.account?.reserved_amount, 0)
  assert.equal(budget.reconciliation.balanced, true)
}

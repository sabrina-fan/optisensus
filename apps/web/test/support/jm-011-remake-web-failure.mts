import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  getSegmentReviewsViaApi,
  type BudgetSummary,
  type SegmentReviewSummary,
} from './jm-010-generation-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import {
  confirmRemakeThroughUi,
  jm011CompositionScreenshot,
  jm011Screenshot,
  readGenerationAndBudget,
  submitOperationCount,
} from './jm-011-remake-web-flow.mts'
import { readFinalState } from './jm-014-composition-web-flow.mts'
import type { JmGenerationAttempt } from '../../lib/jm-generation-types.ts'

type FailureContext = {
  taskId: string
  compositionId: string
  beforeReviews: SegmentReviewSummary
}

async function triggerFailedRemake(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<number> {
  const submitsBeforeFailure = submitOperationCount(services)
  services.simulator.failNextSubmit(502, 'MODEL_PROVIDER_REJECTED')
  await confirmRemakeThroughUi(page, taskId, 1, 503)
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'error')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('第1段重做失败')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('旧版本')
  await expect(page.getByTestId('narration-remake-preview-1')).toHaveCount(0)
  await expect(page.getByTestId('narration-generation-version-1')).toHaveText('成片版本：已有')
  await expect(page.getByTestId('final-composition-panel')).toHaveAttribute('data-current-composition-id', '')
  const finalCard = page.getByTestId('final-composition-card')
  await expect(finalCard).toHaveAttribute('data-status', 'historical')
  await expect(finalCard.getByTestId('final-stale-segment-0')).toContainText('第1段：成片使用 v1（当前 v2）')
  return submitsBeforeFailure
}

async function assertFailureGeneration(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<BudgetSummary> {
  const { generation: generationAfterFailure, budget: budgetAfterFailure } = await readGenerationAndBudget(
    services,
    taskId,
  )
  assert.equal(generationAfterFailure.attempts.length, 2)
  assert.equal(generationAfterFailure.attempts[0]!.status, 'succeeded')
  const failedAttempt = generationAfterFailure.attempts[1]!
  assert.equal(failedAttempt.status, 'failed')
  assert.equal(failedAttempt.errorCode, 'MODEL_PROVIDER_REJECTED')
  assert.equal(failedAttempt.versionId, null)
  assert.equal(failedAttempt.artifact, null)
  assert.equal(generationAfterFailure.activeAttemptId, null)
  await expect(
    page.locator(`[data-testid="narration-generation-attempt-${failedAttempt.attemptId}"]`),
  ).toHaveAttribute('data-status', 'failed')
  return budgetAfterFailure
}

async function assertFailureState(
  services: NarrationWebServices,
  ctx: FailureContext,
  attempt: JmGenerationAttempt,
  budgetAfterFailure: BudgetSummary,
): Promise<void> {
  const afterFailureReviews = await getSegmentReviewsViaApi(services, ctx.taskId)
  const seg1AfterFailure = afterFailureReviews.segments[0]!
  assert.equal(seg1AfterFailure.versions.length, 2)
  const activeAfterFailure = seg1AfterFailure.versions.find((version) => version.isActive)
  assert.ok(activeAfterFailure)
  assert.equal(activeAfterFailure.versionId, attempt.versionId)
  assert.equal(activeAfterFailure.versionNumber, 2)
  assert.equal(activeAfterFailure.sha256, attempt.artifact!.digest)
  assert.deepEqual(afterFailureReviews.segments[1], ctx.beforeReviews.segments[1])
  const finalAfterFailure = await readFinalState(services, ctx.taskId)
  assert.equal(finalAfterFailure.currentCompositionId, null)
  assert.equal(finalAfterFailure.compositions.length, 1)
  assert.equal(finalAfterFailure.compositions[0]!.compositionId, ctx.compositionId)
  assert.equal(finalAfterFailure.compositions[0]!.status, 'historical')
  assert.equal(finalAfterFailure.compositions[0]!.historicalReason, 'segment_changed')
  const seg1BudgetRequests = budgetAfterFailure.requests.filter((request) => request.segment_index === 1)
  assert.deepEqual(
    seg1BudgetRequests.map((request) => request.status),
    ['settled', 'released'],
  )
  assert.equal(seg1BudgetRequests[0]!.settled_amount, 80)
  assert.equal(seg1BudgetRequests[1]!.settled_amount, 0)
  assert.equal(seg1BudgetRequests[1]!.reserved_amount, 0)
  assert.equal(budgetAfterFailure.requests.filter((request) => request.segment_index === 2).length, 0)
  assert.equal(budgetAfterFailure.actual_spent_total, 80)
  assert.equal(budgetAfterFailure.reconciliation.balanced, true)
}

export async function runRemakeFailurePhase(
  page: Page,
  services: NarrationWebServices,
  ctx: FailureContext,
  attempt: JmGenerationAttempt,
): Promise<void> {
  const submitsBeforeFailure = await triggerFailedRemake(page, services, ctx.taskId)
  const budgetAfterFailure = await assertFailureGeneration(page, services, ctx.taskId)
  await assertFailureState(services, ctx, attempt, budgetAfterFailure)
  assert.equal(submitOperationCount(services), submitsBeforeFailure + 1)
  await jm011Screenshot(page, '05-remake-failed-historical-preserved.png')
  await jm011CompositionScreenshot(page, '05-panel-composition-still-historical.png')
}

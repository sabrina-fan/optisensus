import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { JmGenerationAttempt } from '../../lib/jm-generation-types.ts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import {
  getBudgetViaApi,
  getGenerationViaApi,
  getSegmentReviewsViaApi,
} from './jm-010-generation-web-flow.mts'

export async function assertAsyncPendingPanel(page: Page, pending: JmGenerationAttempt): Promise<void> {
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'pending')
  await expect(page.getByTestId('narration-generation-state-1')).toHaveText('排队中')
  await expect(page.getByTestId('narration-generation-provider-1')).toContainText(pending.providerRequestId!)
  await expect(page.getByTestId('narration-generation-provider-1')).toContainText(pending.invocationId!)
  await expect(page.getByTestId('narration-generation-version-1')).toHaveText('成片版本：尚无')
  await expect(page.getByTestId('narration-generation-artifact-1')).toHaveText('成片产物：尚无')
  await expect(page.getByTestId('narration-generation-refresh-1')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-submit-1')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-replace-1')).toHaveCount(0)
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('第1段生成已提交')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('查单')
}

export async function assertAsyncSucceededPanel(
  page: Page,
  pending: JmGenerationAttempt,
  succeeded: JmGenerationAttempt,
): Promise<void> {
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText('成片版本 v1')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText(succeeded.versionId!)
  const artifact = page.getByTestId('narration-generation-artifact-1')
  await expect(artifact).toHaveAttribute('data-width', '720')
  await expect(artifact).toHaveAttribute('data-height', '1280')
  await expect(artifact).toHaveAttribute('data-platform-version-id', succeeded.artifact!.platformVersionId)
  await expect(page.getByTestId('narration-generation-provider-1')).toContainText(pending.providerRequestId!)
  const checkBill = page.getByTestId('narration-generation-refresh-1')
  await expect(checkBill).toHaveCount(1)
  await expect(checkBill).toHaveText('查单')
  await expect(checkBill).toBeEnabled()
  await expect(
    page.getByTestId('jm-price-1').getByText('供应商实扣 0.000080 元', { exact: true }),
  ).toHaveCount(1)
  await expect(page.getByTestId('narration-generation-replace-1')).toBeEnabled()
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('查单成功')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('v1')
}

export async function assertAsyncPersistence(
  services: NarrationWebServices,
  taskId: string,
  pending: JmGenerationAttempt,
  succeeded: JmGenerationAttempt,
): Promise<void> {
  const generation = await getGenerationViaApi(services, taskId)
  assert.equal(generation.attempts.length, 1)
  assert.equal(generation.attempts[0]!.status, 'succeeded')
  assert.equal(generation.attempts[0]!.versionId, succeeded.versionId)
  assert.equal(generation.attempts[0]!.providerRequestId, pending.providerRequestId)
  const reviews = await getSegmentReviewsViaApi(services, taskId)
  assert.equal(reviews.segments[0]!.activeVersionId, succeeded.versionId)
  const budget = await getBudgetViaApi(services, taskId)
  assert.equal(budget.requests.length, 1)
  assert.equal(budget.requests[0]!.status, 'settled')
  assert.equal(budget.requests[0]!.settled_amount, 80)
  assert.equal(budget.actual_spent_total, 80)
  assert.equal(budget.reconciliation.balanced, true)
  expect(
    services.simulator.operations.filter(
      (operation) => operation.kind === 'lookup' && operation.invocationId === pending.invocationId,
    ).length,
  ).toBeGreaterThanOrEqual(1)
}

import { holdReceipt } from './ui-006-recovery.mts'
import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { finishWebAudit } from './jm-010-generation-web-audit.mts'
import {
  openGenerationTask,
  reloadAndOpenGenerationTask,
  WEB_GEN_ASYNC_PROFILE,
} from './jm-010-generation-web-flow.mts'
import { loginNarration, recordNarrationTraffic } from './jm-001-narration-web-flow.mts'
import type { NarrationWebServices } from './jm-001-narration-web-services.mts'
import { openNarrationPage } from './jm-004-transcription-web-flow.mts'
import {
  downloadSegmentThroughUi,
  jm011PanelScreenshot,
  jm011Screenshot,
  prepareAsyncRecoveryTask,
  readBudget,
  refreshGenerationViaApi,
  seedArtifactForAttempt,
  sha256Hex,
  submitOperationCount,
} from './jm-011-remake-web-flow.mts'
import { jmGeneratedBytes } from '../../../api/test/support/mp-005-simulator-generation.mts'
import { clickAndAwait } from './sh-004-models-web-flow.mts'
import type { JmGenerationAttempt, JmGenerationView } from '../../lib/jm-generation-types.ts'

type RecoveryScenario = {
  taskId: string
  pending: JmGenerationAttempt
  submitsBefore: number
}

async function prepareUncertainRecovery(services: NarrationWebServices): Promise<RecoveryScenario> {
  const { taskId, pending } = await prepareAsyncRecoveryTask(services, WEB_GEN_ASYNC_PROFILE, {
    name: 'JM-011 异步恢复与停止',
    idempotencyKey: 'web-jm011-recovery-1',
  })
  assert.equal(pending.status, 'pending')
  assert.ok(pending.invocationId && pending.providerRequestId)
  assert.equal(pending.reservedAmount, 500)

  const { attempt: failed } = await refreshGenerationViaApi(services, taskId, {
    attemptId: pending.attemptId,
  })
  assert.equal(failed.status, 'uncertain')
  assert.equal(failed.errorCode, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(failed.invocationId, pending.invocationId)
  assert.equal(failed.providerRequestId, pending.providerRequestId)
  assert.equal(failed.versionId, null)
  assert.equal(failed.artifact, null)
  const submitsBefore = submitOperationCount(services)
  const budgetPending = await readBudget(services, taskId)
  assert.equal(budgetPending.actual_spent_total, 0)
  assert.equal(budgetPending.reconciliation.balanced, true)
  assert.equal(budgetPending.requests.length, 1)
  assert.equal(budgetPending.requests[0]!.status, 'review_required')
  assert.equal(budgetPending.requests[0]!.reserved_amount, 500)
  return { taskId, pending, submitsBefore }
}

async function assertUncertainUi(
  page: Page,
  services: NarrationWebServices,
  scenario: RecoveryScenario,
): Promise<void> {
  const { taskId, pending, submitsBefore } = scenario
  await loginNarration(page, services)
  await openNarrationPage(page, services, true)
  await openGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'uncertain')
  await expect(page.getByTestId('narration-generation-state-1')).toHaveText('待核对')
  await expect(page.getByTestId('narration-generation-provider-1')).toContainText(pending.providerRequestId!)
  const uncertainHint = page.getByTestId('narration-generation-uncertain-1')
  await expect(uncertainHint).toBeVisible()
  await expect(uncertainHint).toContainText('待核对')
  await expect(uncertainHint).toContainText(pending.providerRequestId!)
  await expect(uncertainHint).toHaveAttribute('data-invocation-id', pending.invocationId!)
  await expect(uncertainHint).toHaveAttribute('data-provider-request-id', pending.providerRequestId!)
  await expect(page.getByTestId('narration-generation-refresh-1')).toBeEnabled()
  assert.equal(submitOperationCount(services), submitsBefore)
  await jm011Screenshot(page, '01-uncertain-persisted.png')
  await jm011PanelScreenshot(page, '01-panel-uncertain-persisted.png')
}

async function assertReloadStillUncertain(
  page: Page,
  services: NarrationWebServices,
  scenario: RecoveryScenario,
): Promise<void> {
  const { taskId, pending, submitsBefore } = scenario
  await reloadAndOpenGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'uncertain')
  await expect(page.getByTestId('narration-generation-provider-1')).toContainText(pending.providerRequestId!)
  await expect(page.getByTestId('narration-generation-uncertain-1')).toContainText(pending.providerRequestId!)
  assert.equal(submitOperationCount(services), submitsBefore)
  await jm011Screenshot(page, '02-uncertain-after-reload.png')
}

async function assertSettledRefreshBudget(services: NarrationWebServices, taskId: string): Promise<void> {
  const budgetSettled = await readBudget(services, taskId)
  assert.equal(budgetSettled.requests.length, 1)
  assert.equal(budgetSettled.requests[0]!.status, 'settled')
  assert.equal(budgetSettled.requests[0]!.settled_amount, 80)
  assert.equal(budgetSettled.actual_spent_total, 80)
  assert.equal(budgetSettled.reconciliation.balanced, true)
}

async function refreshViaUiAndAssertSucceeded(
  page: Page,
  services: NarrationWebServices,
  scenario: RecoveryScenario,
): Promise<JmGenerationAttempt> {
  const { taskId, pending, submitsBefore } = scenario
  const lookupOffset = services.simulator.requests.length
  const refreshResponse = await clickAndAwait(
    page,
    page.getByTestId('narration-generation-refresh-1'),
    'POST',
    `/tasks/${taskId}/generation/refresh`,
    200,
  )
  const refreshBody = (await refreshResponse.json()) as {
    status: string
    generation: JmGenerationView
    attempt: JmGenerationAttempt
  }
  assert.equal(refreshBody.status, 'ok')
  const attempt = refreshBody.attempt
  assert.equal(attempt.status, 'succeeded')
  assert.equal(attempt.attemptId, pending.attemptId)
  assert.equal(attempt.providerRequestId, pending.providerRequestId)
  assert.equal(attempt.versionNumber, 1)
  assert.ok(attempt.versionId)
  assert.ok(attempt.artifact)
  assert.equal(attempt.artifact.width, 720)
  assert.equal(attempt.artifact.height, 1280)
  const lookups = services.simulator.requests
    .slice(lookupOffset)
    .filter((request) => request.method === 'GET' && request.path.includes(pending.invocationId!))
  assert.ok(lookups.length >= 1, '查单应按保存的供应商调用号查询')
  for (const lookup of lookups) {
    assert.equal(lookup.headers.actorId, services.ownerUserId)
    assert.equal(lookup.headers.namespace, services.namespace)
    assert.equal(lookup.claims?.actorId, services.ownerUserId)
    assert.equal(lookup.claims?.ownerNamespace, services.namespace)
  }
  seedArtifactForAttempt(services, attempt)
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText('成片版本 v1')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText(attempt.versionId!)
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('查单成功')
  await expect(page.getByTestId('narration-generation-uncertain-1')).toHaveCount(0)
  assert.equal(submitOperationCount(services), submitsBefore)
  await assertSettledRefreshBudget(services, taskId)
  await jm011Screenshot(page, '03-refresh-succeeded.png')
  return attempt
}

async function stopViaUiAndAssertPersisted(
  page: Page,
  services: NarrationWebServices,
  taskId: string,
): Promise<void> {
  const submitsBeforeStop = submitOperationCount(services)
  await page.getByTestId('narration-generation-stop-reason').fill('验收停止后续段')
  const stopResponse = await clickAndAwait(
    page,
    page.getByTestId('narration-generation-stop'),
    'POST',
    `/tasks/${taskId}/generation/stop`,
    200,
  )
  const stopBody = (await stopResponse.json()) as { status: string; generation: JmGenerationView }
  assert.equal(stopBody.status, 'ok')
  assert.equal(stopBody.generation.stopped, true)
  assert.equal(stopBody.generation.stopReason, '验收停止后续段')
  await expect(page.getByTestId('narration-generation-panel')).toHaveAttribute('data-stopped', 'true')
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('已停止生成')
  await expect(page.getByTestId('narration-generation-submit-2')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-stop')).toBeDisabled()
  assert.equal(submitOperationCount(services), submitsBeforeStop)
  await reloadAndOpenGenerationTask(page, services, taskId)
  await expect(page.getByTestId('narration-generation-panel')).toHaveAttribute('data-stopped', 'true')
  await expect(page.getByTestId('narration-generation-status')).toContainText('已停止')
  await expect(page.getByTestId('narration-generation-state-1')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('narration-generation-version-1')).toContainText('成片版本 v1')
  await expect(page.getByTestId('narration-generation-submit-2')).toBeDisabled()
  await expect(page.getByTestId('narration-generation-download-1')).toBeEnabled()
  assert.equal(submitOperationCount(services), submitsBeforeStop)
}

async function assertDownloadedSegment(
  page: Page,
  services: NarrationWebServices,
  attempt: JmGenerationAttempt,
): Promise<void> {
  const download = await downloadSegmentThroughUi(page, 1)
  assert.equal(download.suggestedFilename, 'segment-1-v1.mp4')
  const expectedBytes = jmGeneratedBytes(attempt.artifact!.platformVersionId)
  assert.equal(sha256Hex(download.bytes), attempt.artifact!.digest)
  assert.deepEqual(download.bytes, expectedBytes)
  await expect(page.getByTestId('narration-generation-notice')).toHaveAttribute('data-tone', 'ok')
  await expect(page.getByTestId('narration-generation-notice')).toContainText('下载')
  await jm011Screenshot(page, '03-stopped-download.png')
}

export async function runRecoveryWebScenario(page: Page, services: NarrationWebServices): Promise<void> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked, [services.assetsBase])
  const traffic = recordNarrationTraffic(page)
  const gate = holdReceipt(services)
  try {
    const scenario = await prepareUncertainRecovery(services)
    await assertUncertainUi(page, services, scenario)
    await assertReloadStillUncertain(page, services, scenario)
    gate.release()
    const attempt = await refreshViaUiAndAssertSucceeded(page, services, scenario)
    await stopViaUiAndAssertPersisted(page, services, scenario.taskId)
    await assertDownloadedSegment(page, services, attempt)
    await finishWebAudit(page, traffic, services, blocked)
  } finally {
    gate.close()
  }
}

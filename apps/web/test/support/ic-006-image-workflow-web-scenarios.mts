import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  bindConfigNodeInUi,
  cancelItemAndWait,
  checkItemAndWait,
  expectBindConfigError,
  fillRunItem,
  login,
  openFromWorkbenchDetail,
  openImageWorkflowsPage,
  refreshRunAndWait,
  reloadImageWorkflowsPage,
  submitRunAndWait,
  type ApiRun,
} from './ic-006-image-workflow-web-flow.mts'
import {
  imageWorkflowScreenshot,
  type ImageWorkflowWebServices,
} from './ic-006-image-workflow-web-services.mts'

function cardOf(page: Page, itemId: string) {
  return page.locator(`[data-testid="image-workflow-run-item"][data-item-id="${itemId}"]`)
}

function runItemAt(run: ApiRun, index: number): ApiRun['items'][number] {
  const item = run.items[index]
  assert.ok(item)
  return item
}

function firstRegistered(run: ApiRun) {
  const item = run.items[0]
  assert.ok(item)
  const result = item.result
  assert.ok(result)
  const entry = result.registered[0]
  assert.ok(entry)
  return entry
}

async function expectBindingAttrs(
  page: Page,
  services: ImageWorkflowWebServices,
  bindingId: string,
  profileKey: string,
): Promise<void> {
  const row = page.locator(`[data-testid="image-workflow-binding-item"][data-binding-id="${bindingId}"]`)
  await expect(row).toHaveAttribute('data-template-version', '1')
  await expect(row).toHaveAttribute('data-snapshot-hash', services.syncTemplate.snapshotHash)
  await expect(row).toHaveAttribute('data-node-id', 'config-node')
  await expect(row).toHaveAttribute('data-profile-key', profileKey)
}

function assertSyncRunShape(run: ApiRun, services: ImageWorkflowWebServices, canvasVersion: number): void {
  assert.equal(run.status, 'succeeded')
  assert.equal(run.templateId, services.syncTemplate.templateId)
  assert.equal(run.templateVersion, 1)
  assert.equal(run.templateSnapshotHash, services.syncTemplate.snapshotHash)
  assert.equal(run.canvasVersion, canvasVersion)
  assert.deepEqual(run.progress, {
    total: 2,
    pending: 0,
    running: 0,
    succeeded: 2,
    failed: 0,
    cancelled: 0,
  })
  assert.equal(run.items.length, 2)
  assert.equal(run.items[0]?.prompt, '水彩风格的湖面')
  assert.equal(run.items[1]?.prompt, '油画风格的山峦')
  for (const item of run.items) {
    assert.equal(item.status, 'succeeded')
    assert.equal(item.result?.registered.length, 1)
    assert.match(item.result?.registered[0]?.version.sha256 ?? '', /^[a-f0-9]{64}$/u)
  }
}

async function expectSyncRunUi(
  page: Page,
  run: ApiRun,
  services: ImageWorkflowWebServices,
  canvasVersion: number,
): Promise<void> {
  const detail = page.getByTestId('image-workflow-run-detail')
  await expect(detail).toHaveAttribute('data-run-id', run.runId)
  await expect(detail).toHaveAttribute('data-run-status', 'succeeded')
  await expect(page.getByTestId('image-workflow-run-status')).toHaveAttribute('data-status', 'succeeded')
  const progress = page.getByTestId('image-workflow-run-progress')
  await expect(progress).toHaveAttribute('data-total', '2')
  await expect(progress).toHaveAttribute('data-succeeded', '2')
  await expect(progress).toHaveAttribute('data-pending', '0')
  await expect(progress).toHaveAttribute('data-failed', '0')
  const version = page.getByTestId('image-workflow-run-version')
  await expect(version).toHaveAttribute('data-template-version', '1')
  await expect(version).toHaveAttribute('data-snapshot-hash', services.syncTemplate.snapshotHash)
  await expect(version).toHaveAttribute('data-canvas-version', String(canvasVersion))
  const cards = page.locator('[data-testid="image-workflow-run-item"]')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0).getByTestId('image-workflow-run-item-prompt')).toHaveText('水彩风格的湖面')
  await expect(cards.nth(1).getByTestId('image-workflow-run-item-prompt')).toHaveText('油画风格的山峦')
  for (const item of run.items) {
    const entry = item.result?.registered[0]
    assert.ok(entry)
    const card = cardOf(page, item.itemId)
    await expect(card).toHaveAttribute('data-item-status', 'succeeded')
    const registered = card.getByTestId('image-workflow-run-item-registered')
    await expect(registered).toHaveAttribute('data-asset-id', entry.assetId)
    await expect(registered).toHaveAttribute('data-version-id', entry.version.versionId)
    await expect(registered).toHaveAttribute('data-sha256', entry.version.sha256)
  }
}

export async function runSyncScenario(page: Page, services: ImageWorkflowWebServices): Promise<void> {
  await login(page, services)
  await openFromWorkbenchDetail(page, services)
  const bound = await bindConfigNodeInUi(page, {
    templateId: services.syncTemplate.templateId,
    templateName: services.syncTemplate.name,
    canvasId: services.syncCanvas.canvasId,
    nodeId: services.syncCanvas.nodeId,
  })
  assert.equal(bound.snapshotHash, services.syncTemplate.snapshotHash)
  await expectBindingAttrs(page, services, bound.bindingId, 'image-default')
  await expect(page.getByTestId('image-workflow-node-config')).toContainText('image-default')
  await fillRunItem(page, 0, '湖面第一张', { subject: '湖面', style: '水彩' })
  await fillRunItem(page, 1, '山峦第二张', { subject: '山峦', style: '油画' })
  const source = page.getByRole('region', { name: '提示词来源' })
  await expect(source).toContainText('水彩风格的湖面')
  await expect(source).toContainText('当前模型不接收提示词')
  const run = await submitRunAndWait(page)
  assertSyncRunShape(run, services, bound.canvasVersion)
  await expectSyncRunUi(page, run, services, bound.canvasVersion)
  await imageWorkflowScreenshot(page, '01-sync-bound-and-archived.png')
  await reloadImageWorkflowsPage(page, services)
  await expect(
    page.locator(`[data-testid="image-workflow-run-history-item"][data-run-id="${run.runId}"]`),
  ).toBeVisible()
  await expect(page.getByTestId('image-workflow-run-detail')).toHaveAttribute('data-run-id', run.runId)
  await expect(page.getByTestId('image-workflow-run-detail')).toHaveAttribute('data-run-status', 'succeeded')
  const first = run.items[0]
  assert.ok(first)
  await expect(cardOf(page, first.itemId)).toHaveAttribute('data-item-status', 'succeeded')
  const entry = firstRegistered(run)
  await expect(cardOf(page, first.itemId).getByTestId('image-workflow-run-item-registered')).toHaveAttribute(
    'data-sha256',
    entry.version.sha256,
  )
}

function assertAsyncStarted(run: ApiRun): void {
  assert.equal(run.status, 'running')
  assert.deepEqual(run.progress, {
    total: 2,
    pending: 0,
    running: 2,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
  })
  assert.equal(run.items.length, 2)
  for (const item of run.items) {
    assert.equal(item.status, 'running')
    assert.equal(item.invocation?.status, 'pending')
  }
}

async function expectCheckedFirst(page: Page, checked: ApiRun, firstId: string, secondId: string) {
  assert.equal(checked.status, 'running')
  assert.equal(checked.items[0]?.status, 'succeeded')
  assert.equal(checked.items[1]?.status, 'running')
  const entry = firstRegistered(checked)
  await expect(cardOf(page, firstId)).toHaveAttribute('data-item-status', 'succeeded')
  await expect(cardOf(page, secondId)).toHaveAttribute('data-item-status', 'running')
  await expect(cardOf(page, firstId).getByTestId('image-workflow-run-item-registered')).toHaveAttribute(
    'data-sha256',
    entry.version.sha256,
  )
  await expect(page.getByTestId('image-workflow-run-progress')).toHaveAttribute('data-succeeded', '1')
  await expect(page.getByTestId('image-workflow-run-progress')).toHaveAttribute('data-running', '1')
}

async function expectCancelledSecond(
  page: Page,
  checked: ApiRun,
  cancelled: ApiRun,
  firstId: string,
  secondId: string,
) {
  assert.equal(cancelled.status, 'partial')
  assert.deepEqual(cancelled.progress, {
    total: 2,
    pending: 0,
    running: 0,
    succeeded: 1,
    failed: 0,
    cancelled: 1,
  })
  const first = runItemAt(cancelled, 0)
  const second = runItemAt(cancelled, 1)
  const checkedFirst = runItemAt(checked, 0)
  assert.equal(first.status, 'succeeded')
  assert.deepEqual(first.result, checkedFirst.result)
  assert.equal(first.invocation?.invocationId, checkedFirst.invocation?.invocationId)
  assert.equal(second.status, 'cancelled')
  assert.equal(second.result, null)
  assert.equal(second.error?.code, 'MODEL_INVOCATION_CANCELLED')
  const entry = firstRegistered(cancelled)
  await expect(page.getByTestId('image-workflow-run-detail')).toHaveAttribute('data-run-status', 'partial')
  await expect(page.getByTestId('image-workflow-run-progress')).toHaveAttribute('data-succeeded', '1')
  await expect(page.getByTestId('image-workflow-run-progress')).toHaveAttribute('data-cancelled', '1')
  await expect(cardOf(page, firstId)).toHaveAttribute('data-item-status', 'succeeded')
  await expect(cardOf(page, firstId).getByTestId('image-workflow-run-item-registered')).toHaveAttribute(
    'data-sha256',
    entry.version.sha256,
  )
  await expect(cardOf(page, secondId)).toHaveAttribute('data-item-status', 'cancelled')
  await expect(cardOf(page, secondId).getByTestId('image-workflow-run-item-error')).toContainText(
    'MODEL_INVOCATION_CANCELLED',
  )
  await expect(cardOf(page, firstId).getByTestId('image-workflow-item-cancel-button')).toBeDisabled()
}

async function expectRestoredAsyncRun(
  page: Page,
  run: ApiRun,
  firstId: string,
  secondId: string,
): Promise<void> {
  const entry = firstRegistered(run)
  await expect(
    page.locator(`[data-testid="image-workflow-run-history-item"][data-run-id="${run.runId}"]`),
  ).toBeVisible()
  await expect(page.getByTestId('image-workflow-run-detail')).toHaveAttribute('data-run-id', run.runId)
  await expect(page.getByTestId('image-workflow-run-detail')).toHaveAttribute('data-run-status', 'partial')
  await expect(cardOf(page, firstId)).toHaveAttribute('data-item-status', 'succeeded')
  await expect(cardOf(page, firstId).getByTestId('image-workflow-run-item-registered')).toHaveAttribute(
    'data-sha256',
    entry.version.sha256,
  )
  await expect(cardOf(page, secondId)).toHaveAttribute('data-item-status', 'cancelled')
  await expect(cardOf(page, secondId).getByTestId('image-workflow-run-item-error')).toContainText(
    'MODEL_INVOCATION_CANCELLED',
  )
}

export async function runAsyncScenario(page: Page, services: ImageWorkflowWebServices): Promise<void> {
  await login(page, services)
  await openImageWorkflowsPage(page, services)
  const bound = await bindConfigNodeInUi(page, {
    templateId: services.asyncTemplate.templateId,
    templateName: services.asyncTemplate.name,
    canvasId: services.asyncCanvas.canvasId,
    nodeId: services.asyncCanvas.nodeId,
  })
  assert.equal(bound.snapshotHash, services.asyncTemplate.snapshotHash)
  await expectBindingAttrs(page, services, bound.bindingId, 'image-async')
  await fillRunItem(page, 0, '异步甲', { subject: '异步甲' })
  await fillRunItem(page, 1, '异步乙', { subject: '异步乙' })
  const run = await submitRunAndWait(page)
  assertAsyncStarted(run)
  const first = run.items[0]
  const second = run.items[1]
  assert.ok(first && second)
  const checked = await checkItemAndWait(page, run.runId, first.itemId)
  await expectCheckedFirst(page, checked, first.itemId, second.itemId)
  const cancelled = await cancelItemAndWait(page, run.runId, second.itemId)
  await expectCancelledSecond(page, checked, cancelled, first.itemId, second.itemId)
  await imageWorkflowScreenshot(page, '02-async-partial-after-cancel.png')
  const refreshed = await refreshRunAndWait(page, run.runId)
  assert.equal(refreshed.status, 'partial')
  assert.deepEqual(refreshed.progress, cancelled.progress)
  assert.deepEqual(refreshed.items[0]?.result, checked.items[0]?.result)
  await reloadImageWorkflowsPage(page, services)
  await expectRestoredAsyncRun(page, refreshed, first.itemId, second.itemId)
  await expect(page.locator('[data-testid="image-workflow-run-history-item"]')).toHaveCount(2)
  await imageWorkflowScreenshot(page, '03-reopened-history.png')
}

export async function runBindingErrorScenario(page: Page, services: ImageWorkflowWebServices): Promise<void> {
  await login(page, services)
  await openImageWorkflowsPage(page, services)
  const before = await page.locator('[data-testid="image-workflow-binding-item"]').count()
  const error = await expectBindConfigError(page, {
    templateId: services.syncTemplate.templateId,
    canvasId: services.missingConfigCanvas.canvasId,
    nodeId: services.missingConfigCanvas.nodeId,
  })
  assert.equal(error.code, 'IMAGE_WORKFLOW_CONFIG_INVALID')
  assert.ok(error.message.length > 0)
  await expect(page.locator('[data-testid="image-workflow-binding-item"]')).toHaveCount(before)
  await imageWorkflowScreenshot(page, '04-binding-error.png')
}

async function expectAllDisabled(page: Page, testId: string, minimum = 1): Promise<void> {
  const buttons = page.getByTestId(testId)
  const count = await buttons.count()
  assert.ok(count >= minimum, `${testId} 应至少存在 ${minimum} 个，实际 ${count}`)
  for (const button of await buttons.all()) {
    await expect(button).toBeDisabled()
  }
}

export async function runViewerScenario(page: Page, services: ImageWorkflowWebServices): Promise<void> {
  await login(page, services, services.viewerEmail)
  await openImageWorkflowsPage(page, services)
  await expect(page.getByTestId('image-workflows-page')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('image-workflow-readonly-note')).toBeVisible()
  await expect(page.getByTestId('image-workflow-template-select')).toBeDisabled()
  await expect(page.getByTestId('image-workflow-canvas-select')).toBeDisabled()
  await expect(page.getByTestId('image-workflow-node-select')).toBeDisabled()
  for (const testId of [
    'image-workflow-bind-button',
    'image-workflow-add-item',
    'image-workflow-run-button',
    'image-workflow-refresh-button',
    'image-workflow-remove-item-0',
    'image-workflow-item-check-button',
    'image-workflow-item-cancel-button',
  ]) {
    await expectAllDisabled(page, testId)
  }
  await expect(page.getByTestId('image-workflow-run-detail')).toHaveAttribute('data-run-status', 'partial')
  await expect(page.locator('[data-testid="image-workflow-run-item-registered"]')).toHaveCount(1)
  await imageWorkflowScreenshot(page, '05-viewer-readonly.png')
}

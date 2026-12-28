import assert from 'node:assert/strict'
import { expect, type Locator, type Page, type Route } from '@playwright/test'
import {
  holdRequestsOf,
  projectAssetCount,
  submitInvocationsOf,
  type VideoRuntime,
} from './ic-008-video-runtime.mts'

export type LostReceiptState = {
  task: Locator
  idempotencyKey: string
  assetId: string
  versionId: string
}

export type RecoveryBefore = {
  operationsBefore: number
  requestsBefore: number
  assetsBefore: number
}

export async function interceptLostReceipt(page: Page, captured: Record<string, unknown>[]): Promise<void> {
  let intercepted = false
  const handler = async (route: Route): Promise<void> => {
    if (intercepted || route.request().method() !== 'POST') {
      await route.fallback()
      return
    }
    intercepted = true
    const response = await route.fetch({ maxRedirects: 0 })
    expect(response.ok()).toBe(true)
    captured.push((await response.json()) as Record<string, unknown>)
    await route.abort('failed')
  }
  const origin = new URL(page.url()).origin
  await page.route((url) => url.origin === origin && url.pathname.endsWith('/models/generate'), handler)
}

export async function expectLostReceiptState(input: {
  page: Page
  runtime: VideoRuntime
  captured: Record<string, unknown>[]
  simulator: VideoRuntime['services']['modelSimulator']
  before: RecoveryBefore
}): Promise<LostReceiptState> {
  const { page, runtime, captured, simulator, before } = input
  const task = page.getByTestId('video-task-item').first()
  await expect(page.getByTestId('video-task-item')).toHaveCount(1, { timeout: 15_000 })
  await expect(task).toHaveAttribute('data-status', 'recovering')
  const idempotencyKey = await task.getAttribute('data-idempotency-key')
  assert.ok(idempotencyKey)
  await expect(task.getByTestId('video-task-error')).toContainText('VIDEO_SERVICE_UNAVAILABLE')
  await expect(task.getByTestId('video-task-recover')).toBeVisible()
  await expect(page.getByTestId('video-notice')).toContainText('提交回执未确认')
  const committed = captured[0]
  assert.ok(committed)
  const committedInvocation = committed.invocation as { status?: string }
  assert.equal(committedInvocation.status, 'succeeded')
  assert.equal(committed.replayed, false)
  const registered = committed.registered as {
    assetId: string
    version: { versionId: string }
  }[]
  assert.equal(registered.length, 1)
  const assetId = registered[0]!.assetId
  const versionId = registered[0]!.version.versionId
  expect(submitInvocationsOf(simulator, before.operationsBefore)).toHaveLength(1)
  expect(holdRequestsOf(simulator, before.requestsBefore)).toHaveLength(1)
  expect(await projectAssetCount(runtime)).toBe(before.assetsBefore + 1)
  return { task, idempotencyKey, assetId, versionId }
}

export async function expectRecoveringAfterReload(
  page: Page,
  idempotencyKey: string,
  simulator: VideoRuntime['services']['modelSimulator'],
  operationsBefore: number,
): Promise<void> {
  await page.reload({ waitUntil: 'networkidle' })
  const restored = page.getByTestId('video-task-item').first()
  await expect(restored).toHaveCount(1)
  await expect(restored).toHaveAttribute('data-status', 'recovering')
  await expect(restored).toHaveAttribute('data-idempotency-key', idempotencyKey)
  expect(submitInvocationsOf(simulator, operationsBefore)).toHaveLength(1)
}

export async function recoverLostReceipt(input: {
  page: Page
  runtime: VideoRuntime
  simulator: VideoRuntime['services']['modelSimulator']
  before: RecoveryBefore
  expected: LostReceiptState
}): Promise<void> {
  const { page, runtime, simulator, before, expected } = input
  const restored = page.getByTestId('video-task-item').first()
  const recoverResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/models/generate/video/recover'),
  )
  await restored.getByTestId('video-task-recover').click()
  const recoveredResponse = await recoverResponse
  expect(recoveredResponse.status()).toBe(200)
  const recoveredPayload = (await recoveredResponse.json()) as { replayed?: boolean }
  assert.equal(recoveredPayload.replayed, true)
  const recovered = page.getByTestId('video-task-item').first()
  await expect(recovered).toHaveCount(1)
  await expect(recovered).toHaveAttribute('data-status', 'succeeded', { timeout: 15_000 })
  await expect(recovered).toHaveAttribute('data-idempotency-key', expected.idempotencyKey)
  await expect(recovered.getByTestId('video-task-replayed')).toContainText('未重复扣费')
  const result = recovered.getByTestId('video-result').first()
  await expect(result).toHaveAttribute('data-asset-id', expected.assetId)
  await expect(result).toHaveAttribute('data-version-id', expected.versionId)
  expect(submitInvocationsOf(simulator, before.operationsBefore)).toHaveLength(1)
  expect(holdRequestsOf(simulator, before.requestsBefore)).toHaveLength(1)
  expect(await projectAssetCount(runtime)).toBe(before.assetsBefore + 1)
}

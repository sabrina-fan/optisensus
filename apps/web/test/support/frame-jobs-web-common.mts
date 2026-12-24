import assert from 'node:assert/strict'
import { expect, type Locator, type Page } from '@playwright/test'

export type JobIdentity = {
  readonly jobId: string
  readonly intentKey: string
  readonly executionId: string
}

export function jobCard(page: Page): Locator {
  return page.getByTestId('frame-job-card')
}

export async function clickReconcile(page: Page): Promise<void> {
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().includes('/reconcile') &&
      response.status() === 200,
  )
  await page.getByTestId('frame-reconcile').click()
  await responsePromise
  await expect(page.getByTestId('frame-reconcile')).toHaveText('查单 / 刷新进度')
}

export async function expectJobStatus(page: Page, status: string): Promise<Locator> {
  const card = jobCard(page)
  await expect(card).toHaveAttribute('data-status', status)
  return card
}

export async function readJobIdentity(page: Page): Promise<JobIdentity> {
  const card = jobCard(page)
  const jobId = await card.getAttribute('data-job-id')
  const intentKey = await card.getAttribute('data-intent-key')
  const executionId = (await page.getByTestId('frame-execution-id').innerText()).trim()
  assert.ok(jobId, '任务卡片应包含 jobId')
  assert.ok(intentKey, '任务卡片应包含业务号')
  return { jobId, intentKey, executionId }
}

export async function waitUntilIso(iso: string, extraMs = 30): Promise<void> {
  const delay = Date.parse(iso) - Date.now() + extraMs
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
}

export async function expectReservationRow(page: Page, unit: string, status: string): Promise<Locator> {
  const row = page.locator(`[data-testid="frame-reservation"][data-unit="${unit}"][data-status="${status}"]`)
  await expect(row).toHaveCount(1)
  return row
}

export async function expectOutboxItem(page: Page, status: string): Promise<Locator> {
  const item = page.locator(
    `[data-testid="frame-outbox-item"][data-operation="submit"][data-status="${status}"]`,
  )
  await expect(item).toHaveCount(1)
  return item
}

export async function expectRecon(page: Page, name: string, value: string): Promise<void> {
  await expect(page.getByTestId(`frame-recon-${name}`)).toHaveAttribute('data-value', value)
}

export function evidenceKindsOf(rows: Locator): Promise<string[]> {
  return rows.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-kind') ?? ''))
}

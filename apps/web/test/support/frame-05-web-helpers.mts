import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { root } from './identity-fixtures.mts'
import { frameJobsBasePath } from '../../lib/frame-jobs-model.ts'
import type { FrameStudioWebServices } from './frame-studio-web-services.mts'

export type Frame05State = {
  readonly projectId: string
  readonly versionId: string
  readonly baseBody: Record<string, unknown>
}

const screenshotDir = resolve(root, '.scratch/delivery/evidence/frame-05')

export function frame05Screenshot(page: Page, name: string): Promise<void> {
  return mkdir(screenshotDir, { recursive: true }).then(() =>
    page.screenshot({ path: resolve(screenshotDir, name), fullPage: true }).then(() => undefined),
  )
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

export function cloneJobBody(
  base: Record<string, unknown>,
  intentKey: string,
  authorizationExpiresAt: string,
): Record<string, unknown> {
  const source = base.source as Record<string, unknown>
  return { ...base, intentKey, source: { ...source, authorizationExpiresAt } }
}

export function frame05Path(services: FrameStudioWebServices): string {
  return frameJobsBasePath(services.workspaceId, services.project.id)
}

export async function createApiJob(
  services: FrameStudioWebServices,
  body: Record<string, unknown>,
): Promise<string> {
  const result = await services.api(services.jobApiPath(services.project.id), {
    method: 'POST',
    body,
    cookie: services.account.cookie,
  })
  assert.equal(result.status, 201, result.text)
  const job = result.body.job as { jobId: string }
  assert.match(job.jobId, /^tsk_/u)
  return job.jobId
}

export async function reconcileApi(
  services: FrameStudioWebServices,
  jobId: string,
): Promise<Record<string, unknown>> {
  const result = await services.api(`${services.jobApiPath(services.project.id)}/${jobId}/reconcile`, {
    method: 'POST',
    cookie: services.account.cookie,
  })
  assert.equal(result.status, 200, result.text)
  return result.body.job as Record<string, unknown>
}

export async function getApiJob(
  services: FrameStudioWebServices,
  jobId: string,
): Promise<Record<string, unknown>> {
  const result = await services.api(`${services.jobApiPath(services.project.id)}/${jobId}`, {
    cookie: services.account.cookie,
  })
  assert.equal(result.status, 200, result.text)
  return result.body.job as Record<string, unknown>
}

export async function eventsApi(
  services: FrameStudioWebServices,
  jobId: string,
): Promise<{ type: string; payload: Record<string, unknown> }[]> {
  const result = await services.api(`${services.jobApiPath(services.project.id)}/${jobId}/events`, {
    cookie: services.account.cookie,
  })
  assert.equal(result.status, 200, result.text)
  return result.body.events as { type: string; payload: Record<string, unknown> }[]
}

export async function openHistoryJob(page: Page, jobId: string): Promise<void> {
  const refresh = page.getByTestId('studio-history-refresh')
  await expect(refresh).toBeEnabled({ timeout: 15_000 })
  await refresh.click()
  const item = page.locator(`[data-testid="studio-history-item"][data-job-id="${jobId}"]`)
  await expect(item).toBeVisible({ timeout: 10_000 })
  await item.getByTestId('studio-history-open').click()
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-job-id', jobId)
}

export async function expectReservations(page: Page, status: string, settled?: string): Promise<void> {
  const rows = page.getByTestId('studio-reservation')
  await expect(rows).toHaveCount(2)
  for (const row of await rows.all()) {
    await expect(row).toHaveAttribute('data-status', status)
    if (settled !== undefined) {
      await expect(row).toHaveAttribute('data-settled-amount', settled)
    }
  }
}

export async function ledgerOf(services: FrameStudioWebServices, jobId: string): Promise<{ kind: string }[]> {
  const summary = await services.usageSummary(services.project.id, jobId)
  return (summary.ledgerEntries as { kind: string }[]) ?? []
}

export function seededOutput(
  services: FrameStudioWebServices,
  state: Frame05State,
  bytes: Buffer,
): Record<string, unknown> {
  const versionId = services.platform.assets.seedUnregisteredVersion({
    ownerNamespace: services.namespace,
    bytes,
    contentType: 'image/jpeg',
    fileName: 'frame-05-success-first.jpg',
    retentionClass: 'result',
  })
  return {
    objectVersion: versionId,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.length,
    contentType: 'image/jpeg',
    width: 1280,
    height: 720,
    actual: { pts: 0, timeBaseNumerator: 1, timeBaseDenominator: 300000 },
    sourceObjectVersion: state.versionId,
  }
}

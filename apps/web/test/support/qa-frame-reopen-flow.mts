import {
  expectOffsetFirstFrame,
  verifyNonzeroSource,
  verifyRotatedSource,
  assertHistoryRows,
  attachRotated,
  attachNonzero,
  verifyFrameOutput,
  submitFirstFrame,
} from './qa-frame-browser-origin.mts'
import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import {
  assertNoBrowserGrantLeak,
  openStudio,
  trackBrowserTraffic,
  usagesOf,
} from './frame-studio-web-fixtures.mts'
import type { FrameStudioWebServices } from './frame-studio-web-services.mts'
import {
  assetIdOfVersion,
  backendSummary,
  collectReconciliation,
  holdForRemote,
  screenshot,
  writeReport,
} from './qa-frame-reopen-evidence.mts'
import { openPreview, selectAsset, uploadViaUi, waitForJobTerminal } from './qa-frame-reopen-ui.mts'

type JobRef = {
  readonly jobId: string
  readonly versionId: string
  readonly outputVersionId: string
  readonly marker: string
}

type JobsBucket = Record<string, unknown>

function jobsOf(report: Record<string, unknown>): JobsBucket {
  return report.jobs as JobsBucket
}

async function runRotatedStep(
  page: Page,
  services: FrameStudioWebServices,
  report: Record<string, unknown>,
  evidenceDir: string,
  rotatedClipPath: string,
): Promise<JobRef> {
  const projectId = services.project.id
  await openStudio(page, services, projectId)
  await page.getByTestId('studio-source-kind').selectOption('material')
  const versionId = await uploadViaUi(page, rotatedClipPath, 'rotated-90.mp4')
  await verifyRotatedSource(page, 25_000)
  await screenshot(page, evidenceDir, '01-rotated-ready.png')
  const marker = await attachRotated(page, versionId)
  const jobId = await waitForJobTerminal(page, '', 'succeeded')
  const outputVersionId = await verifyFrameOutput(page, versionId, marker, 'rotated')
  await screenshot(page, evidenceDir, '02-rotated-job.png')
  jobsOf(report).rotated = await collectReconciliation(services, projectId, jobId)
  await writeReport(evidenceDir, report)
  return { jobId, versionId, outputVersionId, marker }
}

type NonzeroStepInput = {
  readonly page: Page
  readonly services: FrameStudioWebServices
  readonly report: Record<string, unknown>
  readonly evidenceDir: string
  readonly rotated: JobRef
  readonly nonzeroClipPath: string
}

async function runNonzeroStep(input: NonzeroStepInput): Promise<JobRef> {
  const { page, services, report, evidenceDir, rotated, nonzeroClipPath } = input
  const projectId = services.project.id
  await page.getByTestId('studio-source-kind').selectOption('output')
  const versionId = await uploadViaUi(page, nonzeroClipPath, 'nonzero-start.mp4', rotated.versionId)
  assert.notEqual(versionId, rotated.versionId)
  await verifyNonzeroSource(page)
  await screenshot(page, evidenceDir, '02-nonzero-default-first-frame.png')
  const marker = await attachNonzero(page, versionId)
  await screenshot(page, evidenceDir, '03-nonzero-boundary.png')
  const jobId = await waitForJobTerminal(page, rotated.jobId, 'succeeded')
  const outputVersionId = await verifyFrameOutput(page, versionId, marker, 'nonzero')
  assert.notEqual(outputVersionId, rotated.outputVersionId)
  await screenshot(page, evidenceDir, '04-nonzero-job.png')
  jobsOf(report).nonzero = await collectReconciliation(services, projectId, jobId)
  await writeReport(evidenceDir, report)
  return { jobId, versionId, outputVersionId, marker }
}

async function checkReopenedAssets(
  page: Page,
  rotatedAssetId: string,
  rotated: JobRef,
  nonzeroAssetId: string,
  nonzero: JobRef,
): Promise<void> {
  await page.getByTestId('studio-source-kind').selectOption('sample')
  await selectAsset(page, rotatedAssetId, rotated.versionId)
  await expect(page.getByTestId('studio-readiness')).toHaveAttribute('data-state', 'locatable')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('旋转 90°')
  await page.getByTestId('studio-source-kind').selectOption('output')
  await selectAsset(page, nonzeroAssetId, nonzero.versionId)
  await expect(page.getByTestId('studio-probe-detail')).toContainText('首 PTS 225000')
  await expectOffsetFirstFrame(page)
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '0')
}

async function assertRotatedHistory(
  page: Page,
  rotated: JobRef,
  nonzero: JobRef,
  evidenceDir: string,
): Promise<void> {
  await page.locator(`[data-testid="studio-history-open"][data-job-id="${rotated.jobId}"]`).click()
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-job-id', rotated.jobId)
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-version-id', rotated.versionId)
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('studio-job-attachments')).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-width', '720')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-height', '1280')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-marker', rotated.marker)
  await openPreview(page)
  await expect(page.getByTestId('studio-preview-image')).toBeVisible()
  await expect(page.getByTestId('studio-source-version')).toHaveAttribute(
    'data-version-id',
    nonzero.versionId,
  )
  await screenshot(page, evidenceDir, '05-reopen-rotated-history.png')
}

async function assertNonzeroHistory(page: Page, nonzero: JobRef, evidenceDir: string): Promise<void> {
  await page.locator(`[data-testid="studio-history-open"][data-job-id="${nonzero.jobId}"]`).click()
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-job-id', nonzero.jobId)
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-version-id', nonzero.versionId)
  await expect(page.getByTestId('studio-job-attachments')).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-actual-pts', '237500')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-marker', nonzero.marker)
  await openPreview(page)
  await screenshot(page, evidenceDir, '06-reopen-nonzero-history.png')
}

async function runReopenStep(
  page: Page,
  services: FrameStudioWebServices,
  rotated: JobRef,
  nonzero: JobRef,
  evidenceDir: string,
): Promise<{ rotatedAssetId: string; nonzeroAssetId: string }> {
  const projectId = services.project.id
  const executionsBeforeReopen = services.platform.executions.size
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  await page.getByTestId('studio-history-refresh').click()
  await assertHistoryRows(page, rotated, nonzero)
  const rotatedAssetId = await assetIdOfVersion(services, projectId, rotated.versionId)
  const nonzeroAssetId = await assetIdOfVersion(services, projectId, nonzero.versionId)
  await checkReopenedAssets(page, rotatedAssetId, rotated, nonzeroAssetId, nonzero)
  await assertRotatedHistory(page, rotated, nonzero, evidenceDir)
  await assertNonzeroHistory(page, nonzero, evidenceDir)
  assert.equal(services.platform.executions.size, executionsBeforeReopen, '重开核对历史不应重新执行取帧')
  const usageTotal = usagesOf(await services.usageSummary(projectId))
  assert.equal(usageTotal.provider_fee_micros, 720)
  assert.equal(usageTotal.compute_ms, 2400)
  return { rotatedAssetId, nonzeroAssetId }
}

async function runWrongDigestStep(
  page: Page,
  services: FrameStudioWebServices,
  report: Record<string, unknown>,
  evidenceDir: string,
  nonzero: JobRef,
): Promise<string> {
  const projectId = services.project.id
  services.platform.setOutputMutation('wrong_sha')
  const failedJobId = await submitFirstFrame(page, nonzero)
  await expect(page.getByTestId('studio-job-error')).toHaveAttribute('data-code', 'DIGEST_MISMATCH')
  await expect(page.getByTestId('studio-output-verification')).toHaveCount(0)
  await expect(page.getByTestId('studio-output-registration')).toHaveCount(0)
  await expect(page.locator('[data-testid="studio-reservation"]')).toHaveCount(2)
  for (const reservation of await page.locator('[data-testid="studio-reservation"]').all()) {
    await expect(reservation).toHaveAttribute('data-status', 'released')
    await expect(reservation).toHaveAttribute('data-settled-amount', '0')
  }
  await expect(page.getByTestId('studio-preview-issue')).toBeDisabled()
  await screenshot(page, evidenceDir, '07-wrong-digest-failed.png')
  services.platform.setOutputMutation('none')
  jobsOf(report).wrongDigest = await collectReconciliation(services, projectId, failedJobId)
  report.backend = await backendSummary(services, projectId)
  await writeReport(evidenceDir, report)
  return failedJobId
}

export async function runQaFrameScenario(
  page: Page,
  services: FrameStudioWebServices,
  evidenceDir: string,
  rotatedClipPath: string,
  nonzeroClipPath: string,
): Promise<void> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const { requests, responseTexts } = trackBrowserTraffic(page)
  const report: Record<string, unknown> = {
    environment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      previewTtlSeconds: 2,
      cosSimulator: 'assets-platform-stub in-memory HTTP stub (not real COS)',
    },
    jobs: {},
  }
  const rotated = await runRotatedStep(page, services, report, evidenceDir, rotatedClipPath)
  const nonzero = await runNonzeroStep({
    page,
    services,
    report,
    evidenceDir,
    rotated,
    nonzeroClipPath,
  })
  const assets = await runReopenStep(page, services, rotated, nonzero, evidenceDir)
  const failedJobId = await runWrongDigestStep(page, services, report, evidenceDir, nonzero)
  await assertNoBrowserGrantLeak(page, requests, responseTexts)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
  await holdForRemote(services, {
    projectId: services.project.id,
    rotated: { ...rotated, assetId: assets.rotatedAssetId },
    nonzero: { ...nonzero, assetId: assets.nonzeroAssetId },
    failed: { jobId: failedJobId, assetId: assets.nonzeroAssetId, versionId: nonzero.versionId },
  })
}

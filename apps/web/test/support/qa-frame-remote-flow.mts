import {
  expectOffsetFirstFrame,
  verifyNonzeroSource,
  verifyRotatedSource,
  assertHistoryRows,
  attachRotated,
  attachNonzero,
  verifyFrameOutput,
} from './qa-frame-browser-origin.mts'
import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { blockExternal } from './identity-web-support.mts'
import { loginBrowserAccount } from './permissions-web-browser.mts'
import { assertNoBrowserGrantLeak, trackBrowserTraffic, usagesOf } from './frame-studio-web-fixtures.mts'
import { studioPagePath } from './frame-studio-web-services.mts'
import { openPreview, selectAsset, uploadViaUi, waitForJobTerminal } from './qa-frame-reopen-ui.mts'
import { screenshot } from './qa-frame-reopen-evidence.mts'
import {
  assertMeasuredSettlement,
  collectRemoteBackendSummary,
  collectRemoteReconciliation,
  writeRemoteJson,
} from './qa-frame-remote-evidence.mts'
import { runPreviewExpiryAndReuse, runPreviewRevoke } from './qa-frame-remote-preview.mts'
import type { QaFrameRemoteServices } from './qa-frame-remote-services.mts'
import { stringOf } from './qa-frame-remote-api.mts'
import {
  assertExpectedVersion,
  holdForWindows,
  remoteEnvironment,
  runWrongDigestStep,
} from './qa-frame-remote-steps.mts'

type Json = Record<string, unknown>

type JobRef = {
  readonly jobId: string
  readonly versionId: string
  readonly outputVersionId: string
  readonly marker: string
}

type QaClips = {
  readonly rotatedClipPath: string
  readonly nonzeroClipPath: string
}

type RunOptions = {
  readonly expectedPlatformVersion?: string | undefined
}

function jobsOf(report: Json): Json {
  return report.jobs as Json
}

async function openRemoteStudio(page: Page, services: QaFrameRemoteServices): Promise<void> {
  await loginBrowserAccount(page, services.webBase, services.account.email)
  const path = studioPagePath(services.workspaceId, services.project.id)
  await page.goto(`${services.webBase}${path}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
}

async function waitForMeasuredSettlement(page: Page): Promise<void> {
  const reservations = page.locator('[data-testid="studio-reservation"]')
  await expect(reservations).toHaveCount(2, { timeout: 15_000 })
  await expect
    .poll(async () =>
      reservations.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-status'))),
    )
    .toEqual(['settled', 'settled'])
  await expect
    .poll(async () =>
      reservations.evaluateAll((nodes) =>
        nodes.map((node) => /^\d+$/u.test(node.getAttribute('data-measured') ?? '')),
      ),
    )
    .toEqual([true, true])
  await expect(page.locator('[data-testid="studio-event"][data-type="task.budget_settled"]')).toHaveCount(1)
}

async function runRotatedStep(
  page: Page,
  services: QaFrameRemoteServices,
  report: Json,
  evidenceDir: string,
  rotatedClipPath: string,
): Promise<JobRef> {
  const projectId = services.project.id
  await openRemoteStudio(page, services)
  await page.getByTestId('studio-source-kind').selectOption('material')
  const versionId = await uploadViaUi(page, rotatedClipPath, 'rotated-90.mp4')
  await verifyRotatedSource(page, 30_000)
  await screenshot(page, evidenceDir, 'remote-mac-01-rotated-ready.png')
  const marker = await attachRotated(page, versionId)
  const jobId = await waitForJobTerminal(page, '', 'succeeded')
  await waitForMeasuredSettlement(page)
  const outputVersionId = await verifyFrameOutput(page, versionId, marker, 'rotated')
  await screenshot(page, evidenceDir, 'remote-mac-02-rotated-job.png')
  const reconciliation = await collectRemoteReconciliation(services, projectId, jobId)
  assertMeasuredSettlement(reconciliation, '旋转 90° 成功单')
  jobsOf(report).rotated = reconciliation
  await writeRemoteJson(evidenceDir, 'reconciliation-remote.json', report)
  return { jobId, versionId, outputVersionId, marker }
}

type NonzeroInput = {
  readonly page: Page
  readonly services: QaFrameRemoteServices
  readonly report: Json
  readonly evidenceDir: string
  readonly rotated: JobRef
  readonly nonzeroClipPath: string
}

async function runNonzeroStep(input: NonzeroInput): Promise<JobRef> {
  const { page, services, report, evidenceDir, rotated, nonzeroClipPath } = input
  const projectId = services.project.id
  await page.getByTestId('studio-source-kind').selectOption('output')
  const versionId = await uploadViaUi(page, nonzeroClipPath, 'nonzero-start.mp4', rotated.versionId)
  assert.notEqual(versionId, rotated.versionId)
  await verifyNonzeroSource(page)
  await screenshot(page, evidenceDir, 'remote-mac-03-nonzero-default-first-frame.png')
  const marker = await attachNonzero(page, versionId)
  await screenshot(page, evidenceDir, 'remote-mac-04-nonzero-boundary.png')
  const jobId = await waitForJobTerminal(page, rotated.jobId, 'succeeded')
  await waitForMeasuredSettlement(page)
  const outputVersionId = await verifyFrameOutput(page, versionId, marker, 'nonzero')
  assert.notEqual(outputVersionId, rotated.outputVersionId)
  await screenshot(page, evidenceDir, 'remote-mac-05-nonzero-job.png')
  const reconciliation = await collectRemoteReconciliation(services, projectId, jobId)
  assertMeasuredSettlement(reconciliation, '非零首 PTS 成功单')
  jobsOf(report).nonzero = reconciliation
  await writeRemoteJson(evidenceDir, 'reconciliation-remote.json', report)
  return { jobId, versionId, outputVersionId, marker }
}

type ReopenedAssetsInput = {
  readonly page: Page
  readonly rotatedAssetId: string
  readonly rotated: JobRef
  readonly nonzeroAssetId: string
  readonly nonzero: JobRef
}

async function checkReopenedAssets(input: ReopenedAssetsInput): Promise<void> {
  const { page, rotatedAssetId, rotated, nonzeroAssetId, nonzero } = input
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

async function assertJobPreview(
  page: Page,
  jobId: string,
  versionId: string,
  evidenceDir: string,
  name: string,
): Promise<void> {
  await page.locator(`[data-testid="studio-history-open"][data-job-id="${jobId}"]`).click()
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-job-id', jobId)
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-version-id', versionId)
  await openPreview(page)
  await expect(page.getByTestId('studio-preview-image')).toBeVisible()
  await screenshot(page, evidenceDir, name)
}

type ReopenInput = {
  readonly page: Page
  readonly services: QaFrameRemoteServices
  readonly report: Json
  readonly rotated: JobRef
  readonly nonzero: JobRef
  readonly evidenceDir: string
}

async function runReopenStep(
  input: ReopenInput,
): Promise<{ rotatedAssetId: string; nonzeroAssetId: string }> {
  const { page, services, report, rotated, nonzero, evidenceDir } = input
  const projectId = services.project.id
  const beforeAssets = await services.api(
    `${services.jobApiPath(projectId).replace(/\/frame-jobs$/u, '')}/assets`,
    { cookie: services.account.cookie },
  )
  assert.equal(beforeAssets.status, 200, beforeAssets.text)
  const usageBefore = usagesOf(await services.usageSummary(projectId))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('frame-studio-workspace')).toBeVisible()
  await page.getByTestId('studio-history-refresh').click()
  await assertHistoryRows(page, rotated, nonzero)
  const assets = beforeAssets.body.assets as { id: string; currentVersion?: { versionId: string } }[]
  const rotatedAssetId = assets.find((item) => item.currentVersion?.versionId === rotated.versionId)?.id
  const nonzeroAssetId = assets.find((item) => item.currentVersion?.versionId === nonzero.versionId)?.id
  assert.ok(rotatedAssetId && nonzeroAssetId)
  await checkReopenedAssets({ page, rotatedAssetId, rotated, nonzeroAssetId, nonzero })
  await page.locator(`[data-testid="studio-history-open"][data-job-id="${rotated.jobId}"]`).click()
  await expect(page.getByTestId('studio-job-attachments')).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-width', '720')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-marker', rotated.marker)
  await assertJobPreview(
    page,
    rotated.jobId,
    rotated.versionId,
    evidenceDir,
    'remote-mac-06-reopen-rotated-history.png',
  )
  await page.locator(`[data-testid="studio-history-open"][data-job-id="${nonzero.jobId}"]`).click()
  await expect(page.getByTestId('studio-job-attachments')).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-output-verification')).toHaveAttribute('data-actual-pts', '237500')
  await assertJobPreview(
    page,
    nonzero.jobId,
    nonzero.versionId,
    evidenceDir,
    'remote-mac-07-reopen-nonzero-history.png',
  )
  const usageAfter = usagesOf(await services.usageSummary(projectId))
  assert.deepEqual(usageAfter, usageBefore, '重开核对历史不应新增用量')
  jobsOf(report).reopen = {
    rotatedAssetId,
    nonzeroAssetId,
    usageBefore,
    usageAfter,
    reexecuted: false,
  }
  await writeRemoteJson(evidenceDir, 'reconciliation-remote.json', report)
  return { rotatedAssetId, nonzeroAssetId }
}

async function rotatedOutputShaOf(services: QaFrameRemoteServices, jobId: string): Promise<string> {
  const response = await services.api(`${services.jobApiPath(services.project.id)}/${jobId}`, {
    cookie: services.account.cookie,
  })
  const job = (response.body.job ?? {}) as Json as Json
  const output = (job.output ?? {}) as Json
  const sha = stringOf(output.sha256)
  assert.equal(sha.length, 64)
  return sha
}

export async function runQaFrameRemoteScenario(
  page: Page,
  services: QaFrameRemoteServices,
  evidenceDir: string,
  clips: QaClips,
  options: RunOptions = {},
): Promise<void> {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const { requests, responseTexts } = trackBrowserTraffic(page)
  const report: Json = { environment: await remoteEnvironment(services), jobs: {} }
  assertExpectedVersion(report, options.expectedPlatformVersion)
  const rotated = await runRotatedStep(page, services, report, evidenceDir, clips.rotatedClipPath)
  const nonzero = await runNonzeroStep({
    page,
    services,
    report,
    evidenceDir,
    rotated,
    nonzeroClipPath: clips.nonzeroClipPath,
  })
  const assets = await runReopenStep({ page, services, report, rotated, nonzero, evidenceDir })
  const failedJobId = await runWrongDigestStep(page, services, report, evidenceDir, nonzero)
  const rotatedSha = await rotatedOutputShaOf(services, rotated.jobId)
  report.previewExpiry = await runPreviewExpiryAndReuse(
    services,
    services.project.id,
    rotated.jobId,
    rotatedSha,
  )
  await writeRemoteJson(evidenceDir, 'reconciliation-remote.json', report)
  const holdArtefacts = {
    rotated: { ...rotated, assetId: assets.rotatedAssetId },
    nonzero: { ...nonzero, assetId: assets.nonzeroAssetId, actualPts: 237_500 },
    failed: { jobId: failedJobId, assetId: assets.nonzeroAssetId, versionId: nonzero.versionId },
    expectedHistoryCount: 3,
  }
  report.windowsHold = await holdForWindows(services, holdArtefacts)
  report.previewRevoke = await runPreviewRevoke(services, services.project.id, rotated.jobId)
  report.backend = await collectRemoteBackendSummary(services, services.project.id, [
    rotated.jobId,
    nonzero.jobId,
    failedJobId,
  ])
  await assertNoBrowserGrantLeak(page, requests, responseTexts)
  expect(blocked, '浏览器只应访问本机 Web 服务').toEqual([])
  report.browser = { externalRequests: blocked.length, grantLeakChecked: true }
  await writeRemoteJson(evidenceDir, 'reconciliation-remote.json', report)
  await writeRemoteJson(evidenceDir, 'remote-mac-flow.json', {
    ok: true,
    rotated,
    nonzero,
    failedJobId,
    assets,
  })
}

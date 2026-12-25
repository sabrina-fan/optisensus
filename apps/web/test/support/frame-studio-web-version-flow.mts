import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import type { ExecutionRecord } from '../../../api/test/support/frame-studio-platform.mts'
import { DURATION, FEE, studioScreenshot, type FrameStudioWebServices } from './frame-studio-web-services.mts'
import {
  assertBlue,
  assertNoBrowserGrantLeak,
  assertRed,
  assetsPathOf,
  imagePixel,
  openStudio,
  trackBrowserTraffic,
  usagesOf,
  type StudioShared,
} from './frame-studio-web-fixtures.mts'
import {
  assertJobSucceeded,
  locateAt,
  submitAndReadJobId,
  waitForLocatable,
} from './frame-studio-web-flow-checks.mts'

async function selectAndCheckSharedAsset(page: Page, shared: StudioShared): Promise<void> {
  const assetSelect = page.getByTestId('studio-asset-select')
  await expect(assetSelect.locator(`option[value="${shared.assetId}"]`)).toHaveCount(1, {
    timeout: 10_000,
  })
  await assetSelect.selectOption(shared.assetId)
  const checkAsset = page.getByTestId('studio-check-asset')
  await expect(checkAsset).toBeEnabled()
  await checkAsset.click()
  await waitForLocatable(page)
  const sourceVersion = page.getByTestId('studio-source-version')
  await expect(sourceVersion).toHaveAttribute('data-version-id', shared.versionV1)
  await expect(sourceVersion).toHaveAttribute('data-file-name', 'studio-synthetic-a.mp4')
}

async function attachV1RedAt41_66(page: Page): Promise<void> {
  await locateAt(page, '0.04166', { frameIndex: 0, pts: 12_498, actualPts: 0 })
  await page.getByTestId('studio-attach-current').click()
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '1')
  assertRed(
    await imagePixel(page.getByTestId('studio-attachment').first().getByTestId('studio-attachment-preview')),
  )
}

async function submitDelayedV1Job(
  page: Page,
  services: FrameStudioWebServices,
  shared: StudioShared,
): Promise<{ readonly jobDelayedV1: string; readonly delayedExecution: ExecutionRecord }> {
  const executionsBeforeDelayed = new Set(services.platform.executions.keys())
  services.platform.setExecutionDelay(9_000)
  const jobDelayedV1 = await submitAndReadJobId(page, shared.jobGreen)
  await expect
    .poll(
      () =>
        [...services.platform.executions.values()].filter(
          (entry) =>
            entry.assetVersionId === shared.versionV1 && !executionsBeforeDelayed.has(entry.executionId),
        ).length,
      { timeout: 5_000 },
    )
    .toBe(1)
  const delayedExecution = [...services.platform.executions.values()].find(
    (entry) => entry.assetVersionId === shared.versionV1 && !executionsBeforeDelayed.has(entry.executionId),
  )
  assert.ok(delayedExecution, '延迟的 v1 任务应已提交到平台')
  services.platform.setExecutionDelay(0)
  assert.equal(delayedExecution.status, 'queued', 'v1 延迟执行应在 v2 工作期间保持未完成')
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-job-id', jobDelayedV1)
  return { jobDelayedV1, delayedExecution }
}

async function uploadVersionV2(
  page: Page,
  services: FrameStudioWebServices,
  shared: StudioShared,
  assetsPath: string,
): Promise<string> {
  const uploadAsVersion = page.getByTestId('studio-upload-as-version')
  await expect(uploadAsVersion).toBeEnabled()
  await uploadAsVersion.check()
  await expect(uploadAsVersion).toBeChecked()
  await page.getByTestId('studio-source-file').setInputFiles(services.clipB.path)
  await expect(page.getByTestId('studio-selected-file')).toContainText('studio-synthetic-a.mp4')
  await page.getByTestId('studio-start-upload').click()
  const sourceVersion = page.getByTestId('studio-source-version')
  await expect
    .poll(async () => (await sourceVersion.getAttribute('data-version-id')) ?? '', { timeout: 30_000 })
    .not.toBe(shared.versionV1)
  const versionV2 = await sourceVersion.getAttribute('data-version-id')
  assert.ok(versionV2, '同名异内容上传应创建新版本')
  await expect(page.getByTestId('studio-upload-status')).toHaveAttribute('data-status', 'completed', {
    timeout: 30_000,
  })
  await expect(sourceVersion).toHaveAttribute('data-version-id', versionV2)
  await expect(sourceVersion).toHaveAttribute('data-file-name', 'studio-synthetic-a.mp4')
  await waitForLocatable(page)
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '0')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('1920×1080')
  await studioScreenshot(page, '09-v2-uploaded-blue-browser-proof.png')

  const detailResponse = await services.api(`${assetsPath}/${encodeURIComponent(shared.assetId)}`, {
    cookie: services.account.cookie,
  })
  assert.equal(detailResponse.status, 200, detailResponse.text)
  const detailAsset = detailResponse.body.asset as Record<string, unknown>
  assert.equal(detailAsset.versionCount, 2)
  const detailCurrent = detailAsset.currentVersion as Record<string, unknown>
  assert.equal(detailCurrent.versionId, versionV2)
  assert.equal(detailCurrent.fileName, 'studio-synthetic-a.mp4')
  assert.equal(detailCurrent.versionNumber, 2)
  const detailVersions = detailAsset.versions as Record<string, unknown>[]
  assert.equal(detailVersions.length, 2)
  assert.ok(
    detailVersions.some((entry) => entry.versionId === shared.versionV1),
    '原 v1 应保留在素材版本列表',
  )
  const v2VersionRow = detailVersions.find((entry) => entry.versionId === versionV2)
  assert.equal(v2VersionRow?.fileName, 'studio-synthetic-a.mp4')
  assert.equal(v2VersionRow?.sha256, services.clipB.sha256)
  return versionV2
}

async function attachV2Blue(page: Page, versionV2: string): Promise<string> {
  const attachmentCount = page.getByTestId('studio-attachment-count')
  await page.getByTestId('studio-attach-current').click()
  await expect(attachmentCount).toHaveAttribute('data-count', '1')
  const v2Attachment = page.getByTestId('studio-attachment').first()
  const v2Marker = `[cy-frame seq=1 seconds=0.000 version=${versionV2}]`
  await expect(v2Attachment).toHaveAttribute('data-kind', 'current')
  await expect(v2Attachment).toHaveAttribute('data-marker', v2Marker)
  await expect(v2Attachment).toHaveAttribute('data-label', '0.00s · studio-synthetic-a.mp4')
  assertBlue(await imagePixel(v2Attachment.getByTestId('studio-attachment-preview')))
  return v2Marker
}

async function submitV2Job(
  page: Page,
  versionV2: string,
  previousJobId: string,
  marker: string,
): Promise<{
  readonly jobV2: string
  readonly outputObjectVersion: string
}> {
  const jobV2 = await submitAndReadJobId(page, previousJobId)
  const v2Output = await assertJobSucceeded(page, {
    actualPts: 0,
    marker,
    color: 'blue',
    attachmentsCount: 1,
    savedSeconds: '0.000',
    frameIndex: 0,
    expectedVersionId: versionV2,
  })
  return { jobV2, outputObjectVersion: v2Output.outputObjectVersion }
}

async function waitDelayedV1History(
  page: Page,
  delayedExecution: ExecutionRecord,
  jobDelayedV1: string,
  versionV1: string,
): Promise<void> {
  const delayedHistoryItem = page.locator(
    `[data-testid="studio-history-item"][data-job-id="${jobDelayedV1}"]`,
  )
  await expect.poll(() => delayedExecution.status, { timeout: 25_000 }).toBe('succeeded')
  await expect(delayedHistoryItem).toHaveAttribute('data-status', 'succeeded', { timeout: 10_000 })
  await expect(delayedHistoryItem).toHaveAttribute('data-version-id', versionV1)
  await expect(delayedHistoryItem).toHaveAttribute('data-request-pts', '12498')
  await expect(delayedHistoryItem).toHaveAttribute('data-attachment-count', '1')
}

async function assertCurrentV2Unaffected(
  page: Page,
  jobV2: string,
  versionV2: string,
  v2OutputObjectVersion: string,
  v2Marker: string,
): Promise<void> {
  const jobPanel = page.getByTestId('studio-job-panel')
  await expect(jobPanel).toHaveAttribute('data-job-id', jobV2)
  await expect(jobPanel).toHaveAttribute('data-version-id', versionV2)
  await expect(jobPanel).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('studio-preview-meta')).toHaveAttribute(
    'data-output-object-version',
    v2OutputObjectVersion,
  )
  await expect(page.getByTestId('studio-preview-meta')).toHaveAttribute('data-asset-version-id', versionV2)
  assertBlue(await imagePixel(page.getByTestId('studio-preview-image')))
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-attachment').first()).toHaveAttribute('data-marker', v2Marker)
  assertBlue(
    await imagePixel(page.getByTestId('studio-attachment').first().getByTestId('studio-attachment-preview')),
  )
}

type ReopenV1Input = {
  readonly shared: StudioShared
  readonly jobDelayedV1: string
  readonly versionV2: string
  readonly v2Marker: string
}

async function reopenDelayedV1History(
  page: Page,
  services: FrameStudioWebServices,
  input: ReopenV1Input,
): Promise<{ readonly v1LateOutputVersion: string; readonly executionsBefore: number }> {
  const { shared, jobDelayedV1, versionV2, v2Marker } = input
  const executionsBefore = services.platform.executions.size
  const historyOpen = page.locator(`[data-testid="studio-history-open"][data-job-id="${jobDelayedV1}"]`)
  await historyOpen.click()
  const jobPanel = page.getByTestId('studio-job-panel')
  await expect(jobPanel).toHaveAttribute('data-job-id', jobDelayedV1)
  await expect(jobPanel).toHaveAttribute('data-version-id', shared.versionV1)
  await expect(jobPanel).toHaveAttribute('data-status', 'succeeded')
  await expect(page.getByTestId('studio-source-version')).toHaveAttribute('data-version-id', versionV2)
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '1')
  await expect(page.getByTestId('studio-attachment').first()).toHaveAttribute('data-marker', v2Marker)
  const v1LateOutput = await assertJobSucceeded(page, {
    actualPts: 0,
    marker: `[cy-frame seq=1 seconds=0.042 version=${shared.versionV1}]`,
    color: 'red',
    attachmentsCount: 1,
    savedSeconds: '0.042',
    frameIndex: 0,
    expectedVersionId: shared.versionV1,
  })
  assert.equal(v1LateOutput.jobId, jobDelayedV1)
  return { v1LateOutputVersion: v1LateOutput.outputObjectVersion, executionsBefore }
}

export async function runStudioVersionIsolationFlow(
  page: Page,
  services: FrameStudioWebServices,
  shared: StudioShared,
): Promise<{ readonly versionV2: string; readonly jobDelayedV1: string; readonly jobV2: string }> {
  const { requests, responseTexts } = trackBrowserTraffic(page)
  const assetsPath = assetsPathOf(services, shared.projectId)
  await openStudio(page, services, shared.projectId)
  await selectAndCheckSharedAsset(page, shared)

  // 先在 v1 组好 41.66ms 附图并提交延迟执行任务；随后同名异内容上传 v2。
  await attachV1RedAt41_66(page)
  const { jobDelayedV1, delayedExecution } = await submitDelayedV1Job(page, services, shared)
  const versionV2 = await uploadVersionV2(page, services, shared, assetsPath)
  const v2Marker = await attachV2Blue(page, versionV2)
  assert.notEqual(delayedExecution.status, 'succeeded', '提交 v2 时延迟的 v1 任务尚未完成')
  const { jobV2, outputObjectVersion: v2OutputObjectVersion } = await submitV2Job(
    page,
    versionV2,
    jobDelayedV1,
    v2Marker,
  )

  // v1 迟到结果只进入原历史，不覆盖当前 v2 面板、预览和编辑附件。
  await waitDelayedV1History(page, delayedExecution, jobDelayedV1, shared.versionV1)
  await assertCurrentV2Unaffected(page, jobV2, versionV2, v2OutputObjectVersion, v2Marker)

  // 打开 v1 历史原单并重新鉴权：仍读 v1 输出（红帧），不改变当前 v2 源与编辑附件。
  const { v1LateOutputVersion, executionsBefore } = await reopenDelayedV1History(page, services, {
    shared,
    jobDelayedV1,
    versionV2,
    v2Marker,
  })
  assert.notEqual(v1LateOutputVersion, v2OutputObjectVersion)
  assert.equal(services.platform.executions.size, executionsBefore, '重新鉴权查看历史预览不得重新执行取帧')
  const usageTotal = usagesOf(await services.usageSummary(shared.projectId))
  assert.equal(usageTotal[FEE], 1_440)
  assert.equal(usageTotal[DURATION], 4_800)
  const platformUploadVersions = new Set(services.platform.uploads.map((entry) => entry.versionId))
  assert.ok(platformUploadVersions.has(v1LateOutputVersion), 'v1 迟到输出应上传 COS')
  assert.ok(platformUploadVersions.has(v2OutputObjectVersion), 'v2 输出应上传 COS')
  await studioScreenshot(page, '10-v2-current-history-v1-red-preview.png')
  await assertNoBrowserGrantLeak(page, requests, responseTexts)
  return { versionV2, jobDelayedV1, jobV2 }
}

import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { studioScreenshot, type FrameStudioWebServices } from './frame-studio-web-services.mts'
import { openStudio } from './frame-studio-web-fixtures.mts'
import { uploadSourceViaUi, waitForLocatable } from './frame-studio-web-flow-checks.mts'

async function assertNonrepresentableBlocked(page: Page): Promise<void> {
  const pointInput = page.getByTestId('studio-point-seconds')
  const mappingError = page.getByTestId('studio-mapping-error')
  const readiness = page.getByTestId('studio-readiness')
  const attach = page.getByTestId('studio-attach-current')
  const submit = page.getByTestId('studio-submit')
  const attachmentCount = page.getByTestId('studio-attachment-count')

  // 非整数时间基表示：0.000001s = 0.3 ticks，不取整猜帧。
  await pointInput.fill('0.000001')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'pending')
  await page.getByTestId('studio-locate').click()
  await expect(mappingError).toContainText('不取整')
  await expect(mappingError).toContainText('不吸附')
  await expect(page.getByTestId('studio-frame-position')).toHaveCount(0)
  await expect(page.getByTestId('studio-request-point')).toHaveCount(0)
  await expect(readiness).toHaveAttribute('data-state', 'failed')
  await expect(readiness).toHaveAttribute('data-reason', 'TIME_NOT_REPRESENTABLE')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'pending')
  await expect(attach).toBeDisabled()
  await expect(page.getByTestId('studio-attach-blocked')).toContainText('源版本尚不可定位')
  await expect(submit).toBeDisabled()
  await expect(page.getByTestId('studio-submit-blocked')).toContainText('源版本未就绪或不可定位')
  await expect(attachmentCount).toHaveAttribute('data-count', '0')
  await studioScreenshot(page, '11-negative-time-not-representable.png')
}

async function assertOutOfFrameBlocked(page: Page): Promise<void> {
  const pointInput = page.getByTestId('studio-point-seconds')
  const mappingError = page.getByTestId('studio-mapping-error')
  const readiness = page.getByTestId('studio-readiness')
  const attach = page.getByTestId('studio-attach-current')
  const submit = page.getByTestId('studio-submit')
  const attachmentCount = page.getByTestId('studio-attachment-count')

  // 超出可判定帧区间：0.5s = 150000 ticks（区间 [0,150000) 之外），不吸附到末帧。
  await pointInput.fill('0.5')
  await expect(mappingError).toHaveCount(0)
  await expect(page.getByTestId('studio-locate')).toBeEnabled()
  await page.getByTestId('studio-locate').click()
  await expect(mappingError).toContainText('超出可判定帧区间')
  await expect(mappingError).toContainText('不吸附')
  await expect(page.getByTestId('studio-frame-position')).toHaveCount(0)
  await expect(readiness).toHaveAttribute('data-state', 'failed')
  await expect(readiness).toHaveAttribute('data-reason', 'POINT_OUT_OF_FRAME')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('150000 ticks')
  await expect(page.getByTestId('studio-display-meta')).toContainText('1920×1080')
  await expect(attach).toBeDisabled()
  await expect(submit).toBeDisabled()
  await expect(attachmentCount).toHaveAttribute('data-count', '0')
  await studioScreenshot(page, '12-negative-out-of-frame-blocked.png')
}

async function assertMappingGapBlocked(page: Page, services: FrameStudioWebServices): Promise<void> {
  // 映射尾部存在空隙：探测时长 145000 ticks，请求 0.46875s = 140625 ticks 落入 [137500,145000) 空隙。
  services.platform.setProbeMutation({ durationPts: 145_000 })
  try {
    await page.getByTestId('studio-check-asset').click()
    await waitForLocatable(page)
    await expect(page.getByTestId('studio-probe-detail')).toContainText('145000 ticks')
    await expect(page.getByTestId('studio-probe-detail')).toContainText('末帧确认 是')
    const pointInput = page.getByTestId('studio-point-seconds')
    await pointInput.fill('0.46875')
    await page.getByTestId('studio-locate').click()
    const mappingError = page.getByTestId('studio-mapping-error')
    await expect(mappingError).toContainText('空隙')
    await expect(mappingError).toContainText('无法确定所选时刻的显示帧')
    await expect(page.getByTestId('studio-frame-position')).toHaveCount(0)
    const readiness = page.getByTestId('studio-readiness')
    await expect(readiness).toHaveAttribute('data-state', 'failed')
    await expect(readiness).toHaveAttribute('data-reason', 'MAPPING_GAP')
    await expect(page.getByTestId('studio-probe-detail')).toContainText('145000 ticks')
    await expect(page.getByTestId('studio-attach-current')).toBeDisabled()
    await expect(page.getByTestId('studio-submit')).toBeDisabled()
    await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '0')
    await studioScreenshot(page, '13-negative-mapping-gap-blocked.png')
  } finally {
    services.platform.setProbeMutation(undefined)
  }
}

async function assertNoJobsOrExecutions(
  services: FrameStudioWebServices,
  projectId: string,
  versionId: string,
  blockedLabel: string,
): Promise<void> {
  const jobs = await services.api(services.jobApiPath(projectId), { cookie: services.account.cookie })
  assert.equal(jobs.status, 200, jobs.text)
  assert.equal((jobs.body.jobs as unknown[]).length, 0, `${blockedLabel}不得创建取帧任务`)
  assert.equal(
    [...services.platform.executions.values()].filter((entry) => entry.assetVersionId === versionId).length,
    0,
    `${blockedLabel}不得触发平台执行`,
  )
}

export async function runStudioNegativeFlow(
  page: Page,
  services: FrameStudioWebServices,
): Promise<{ readonly projectId: string }> {
  const project = await services.createProject('FRAME-03 定位边界提示')
  await openStudio(page, services, project.id)
  const versionId = await uploadSourceViaUi(page, services.clipA.path, 'studio-synthetic-a.mp4')
  await waitForLocatable(page)
  await assertNonrepresentableBlocked(page)
  await assertOutOfFrameBlocked(page)
  await assertMappingGapBlocked(page, services)
  await assertNoJobsOrExecutions(services, project.id, versionId, '边界提示场景')
  return { projectId: project.id }
}

export async function runStudioUnprovenBrowserFlow(
  page: Page,
  services: FrameStudioWebServices,
): Promise<{ readonly projectId: string }> {
  const project = await services.createProject('FRAME-03 浏览器无法证明')
  await page.addInitScript(() => {
    Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', {
      value: undefined,
      configurable: true,
    })
  })
  await openStudio(page, services, project.id)
  const versionId = await uploadSourceViaUi(page, services.clipA.path, 'studio-synthetic-a.mp4')
  const readiness = page.getByTestId('studio-readiness')
  await expect(readiness).toHaveAttribute('data-state', 'locatable', { timeout: 25_000 })
  const proof = page.getByTestId('studio-browser-proof')
  await expect(proof).toHaveAttribute('data-ok', 'false', { timeout: 15_000 })
  await expect(proof).toHaveAttribute('data-code', 'BROWSER_FRAME_UNPROVEN')
  await expect(proof).toHaveAttribute('data-actual-pts', '')
  await expect(page.getByTestId('studio-browser-proof-message')).toContainText('requestVideoFrameCallback')
  await expect(page.getByTestId('studio-attach-current')).toBeDisabled()
  await expect(page.getByTestId('studio-attach-blocked')).toContainText('尚未证明浏览器实际显示帧')
  await expect(page.getByTestId('studio-submit')).toBeDisabled()
  await expect(page.getByTestId('studio-submit-blocked')).toContainText('尚未附上当前帧截图')
  await expect(page.getByTestId('studio-attachment-count')).toHaveAttribute('data-count', '0')
  await studioScreenshot(page, '14-browser-proof-unproven-blocked.png')
  await assertNoJobsOrExecutions(services, project.id, versionId, '无法证明显示帧时')
  return { projectId: project.id }
}

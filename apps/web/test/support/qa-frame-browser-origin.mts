import assert from 'node:assert/strict'
import { assertPreviewColor, attachCurrent, locate, waitForJobTerminal } from './qa-frame-reopen-ui.mts'
import { expect, type Page } from '@playwright/test'

// 两种验收都用首 PTS 225000、1/300000 时基、24 fps 的半秒视频。
export async function expectOffsetFirstFrame(page: Page): Promise<void> {
  await expect(page.getByTestId('studio-readiness')).toHaveAttribute('data-state', 'locatable')
  await expect(page.getByTestId('studio-request-point')).toHaveAttribute('data-pts', '225000')
  await expect(page.getByTestId('studio-request-point')).toContainText('保存 0.000 秒')
  await expect(page.getByTestId('studio-frame-mapping')).toContainText('[225000, 237500)')
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'true', {
    timeout: 10000,
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-actual-pts', '225000')
}

async function rejectOffsetOutsideVideo(page: Page): Promise<void> {
  // 容器时间 0.79167 s 不是有效的展示秒数，必须拒绝，不能自动兜回第二帧。
  await page.getByTestId('studio-point-seconds').fill('0.79167')
  await page.getByTestId('studio-locate').click()
  await expect(page.getByTestId('studio-readiness')).toHaveAttribute('data-reason', 'POINT_OUT_OF_FRAME')
  await expect(page.getByTestId('studio-mapping-error')).toContainText('超出可判定帧区间')
  await expect(page.getByTestId('studio-request-point')).toHaveCount(0)
}

export async function verifyRotatedSource(page: Page, timeout: number): Promise<void> {
  await expect(page.getByTestId('studio-readiness')).toHaveAttribute('data-state', 'locatable', {
    timeout,
  })
  await expect(page.getByTestId('studio-probe-detail')).toContainText('1080×1920')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('旋转 90°')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('首 PTS 0')
  await expect(page.getByTestId('studio-display-meta')).toContainText('展示尺寸 1080×1920')
  await expect(page.getByTestId('studio-display-meta')).toContainText('截图 720×1280')
  await expect(page.getByTestId('studio-point-seconds')).toHaveValue('0')
}

export async function verifyNonzeroSource(page: Page): Promise<void> {
  await expect(page.getByTestId('studio-probe-detail')).toContainText('首 PTS 225000')
  await expect(page.getByTestId('studio-probe-detail')).toContainText('旋转 0°')
  await expect(page.getByTestId('studio-display-meta')).toContainText('展示尺寸 1920×1080')
  await expect(page.getByTestId('studio-display-meta')).toContainText('截图 1280×720')
  await expect(page.getByTestId('studio-source-version')).toContainText('输出视频')
  await expectOffsetFirstFrame(page)
}

export async function assertHistoryRows(
  page: Page,
  rotated: { jobId: string; versionId: string },
  nonzero: { jobId: string; versionId: string },
): Promise<void> {
  const rotatedHistory = page.locator(`[data-testid="studio-history-item"][data-job-id="${rotated.jobId}"]`)
  const nonzeroHistory = page.locator(`[data-testid="studio-history-item"][data-job-id="${nonzero.jobId}"]`)
  await expect(rotatedHistory).toBeVisible({ timeout: 10_000 })
  await expect(nonzeroHistory).toBeVisible({ timeout: 10_000 })
  await expect(rotatedHistory).toHaveAttribute('data-status', 'succeeded')
  await expect(rotatedHistory).toHaveAttribute('data-version-id', rotated.versionId)
  await expect(rotatedHistory).toHaveAttribute('data-file-name', 'rotated-90.mp4')
  await expect(rotatedHistory).toHaveAttribute('data-request-pts', '12498')
  await expect(rotatedHistory).toHaveAttribute('data-attachment-count', '1')
  await expect(nonzeroHistory).toHaveAttribute('data-status', 'succeeded')
  await expect(nonzeroHistory).toHaveAttribute('data-version-id', nonzero.versionId)
  await expect(nonzeroHistory).toHaveAttribute('data-file-name', 'nonzero-start.mp4')
  await expect(nonzeroHistory).toHaveAttribute('data-request-pts', '237501')
  await expect(nonzeroHistory).toHaveAttribute('data-attachment-count', '1')
}

export async function verifyFrameOutput(
  page: Page,
  versionId: string,
  marker: string,
  mode: 'rotated' | 'nonzero',
): Promise<string> {
  const rotated = mode === 'rotated'
  const width = rotated ? 720 : 1280
  const height = rotated ? 1280 : 720
  const verification = page.getByTestId('studio-output-verification')
  await expect(verification).toHaveAttribute('data-verified', 'true')
  await expect(verification).toHaveAttribute('data-format', 'jpeg')
  await expect(verification).toHaveAttribute('data-width', String(width))
  await expect(verification).toHaveAttribute('data-height', String(height))
  await expect(verification).toHaveAttribute('data-saved-seconds', '0.042')
  await expect(verification).toHaveAttribute('data-marker', marker)
  await expect(verification).toHaveAttribute('data-actual-pts', rotated ? '0' : '237500')
  await assertPreviewColor(page, { width, height, color: rotated ? 'red' : 'green' })
  await expect(page.getByTestId('studio-job-panel')).toHaveAttribute('data-version-id', versionId)
  const outputVersionId = await page
    .getByTestId('studio-preview-meta')
    .getAttribute('data-output-object-version')
  assert.ok(outputVersionId)
  return outputVersionId
}

export async function attachRotated(page: Page, versionId: string): Promise<string> {
  await locate(page, '0.04166', { frameIndex: 0, pts: 12_498, actualPts: 0 })
  await expect(page.getByTestId('studio-request-point')).toContainText('保存 0.042 秒')
  const marker = `[cy-frame seq=1 seconds=0.042 version=${versionId}]`
  await attachCurrent(page, {
    sequence: 1,
    seconds: '0.042',
    label: '0.04s · rotated-90.mp4',
    marker,
    width: 720,
    height: 1280,
    color: 'red',
  })
  return marker
}

export async function attachNonzero(page: Page, versionId: string): Promise<string> {
  // 用户拖动播放器后，尚未核对的新画面不可沿用上一帧的证明。
  await page.getByTestId('studio-player').evaluate((element: HTMLVideoElement) => {
    element.currentTime = element.duration - 0.1
  })
  await expect(page.getByTestId('studio-browser-proof')).toHaveAttribute('data-ok', 'pending')
  await expect(page.getByTestId('studio-attach-current')).toBeDisabled()
  await rejectOffsetOutsideVideo(page)
  await locate(page, '0.04167', { frameIndex: 1, pts: 237_501, actualPts: 237_500 })
  await expect(page.getByTestId('studio-frame-mapping')).toContainText('[237500, 250000)')
  const marker = `[cy-frame seq=1 seconds=0.042 version=${versionId}]`
  await attachCurrent(page, {
    sequence: 1,
    seconds: '0.042',
    label: '0.04s · nonzero-start.mp4',
    marker,
    width: 1280,
    height: 720,
    color: 'green',
  })
  return marker
}

export async function submitFirstFrame(
  page: Page,
  nonzero: { jobId: string; versionId: string },
): Promise<string> {
  await locate(page, '0.000', { frameIndex: 0, pts: 225_000, actualPts: 225_000 })
  await attachCurrent(page, {
    sequence: 1,
    seconds: '0.000',
    label: '0.00s · nonzero-start.mp4',
    marker: `[cy-frame seq=1 seconds=0.000 version=${nonzero.versionId}]`,
    width: 1280,
    height: 720,
    color: 'red',
  })
  const failedJobId = await waitForJobTerminal(page, nonzero.jobId, 'failed')
  return failedJobId
}

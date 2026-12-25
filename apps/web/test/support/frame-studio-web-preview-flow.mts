import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { studioScreenshot, type FrameStudioWebServices } from './frame-studio-web-services.mts'
import { assertRed, imagePixel } from './frame-studio-web-fixtures.mts'
import { waitUntilIso } from './frame-studio-web-flow-checks.mts'

export async function expireAndRefreshPreview(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
  jobRed: string,
): Promise<void> {
  const previewMeta = page.getByTestId('studio-preview-meta')
  const firstTokenPrefix = await previewMeta.getAttribute('data-token-tail')
  const firstExpiresAt = await previewMeta.getAttribute('data-expires-at')
  assert.ok(firstExpiresAt)
  await waitUntilIso(firstExpiresAt)
  await page.getByTestId('studio-preview-reload').click()
  await expect(page.getByTestId('studio-preview-error')).toHaveAttribute('data-code', 'PREVIEW_LINK_EXPIRED')
  await expect(page.getByTestId('studio-preview-error')).toHaveAttribute('data-status', '410')
  await expect(page.getByTestId('studio-preview-image')).toHaveCount(0)
  await studioScreenshot(page, '05-preview-expired.png')

  const executionsBeforeRefresh = services.platform.executions.size
  await page.getByTestId('studio-preview-refresh').click()
  await expect(page.getByTestId('studio-preview-meta')).toHaveAttribute('data-status', '200')
  await expect(page.getByTestId('studio-preview-error')).toHaveCount(0)
  await expect(page.getByTestId('studio-preview-meta')).toHaveAttribute('data-reexecuted', 'false')
  await expect(page.getByTestId('studio-preview-image')).toBeVisible()
  const refreshedMeta = page.getByTestId('studio-preview-meta')
  const secondTokenPrefix = await refreshedMeta.getAttribute('data-token-tail')
  assert.notEqual(secondTokenPrefix, firstTokenPrefix)
  const refreshedExpiresAt = await refreshedMeta.getAttribute('data-expires-at')
  assert.ok(refreshedExpiresAt && Date.parse(refreshedExpiresAt) > Date.parse(firstExpiresAt))
  assertRed(await imagePixel(page.getByTestId('studio-preview-image')))
  assert.equal(services.platform.executions.size, executionsBeforeRefresh, '刷新预览链接不得重新执行')
  const eventsResponse = await services.api(
    `${services.jobApiPath(projectId)}/${encodeURIComponent(jobRed)}/events`,
    { cookie: services.account.cookie },
  )
  assert.equal(eventsResponse.status, 200, eventsResponse.text)
  const events = eventsResponse.body.events as { type: string; payload: Record<string, unknown> }[]
  assert.equal(events.filter((event) => event.type === 'frame.preview_link_issued').length, 1)
  const refreshedEvents = events.filter((event) => event.type === 'frame.preview_link_refreshed')
  assert.equal(refreshedEvents.length, 1)
  assert.equal(refreshedEvents[0]?.payload.reexecuted, false)
}

export async function revokePreviewAndVerify(
  page: Page,
  services: FrameStudioWebServices,
  projectId: string,
  jobRed: string,
): Promise<void> {
  await page.getByTestId('studio-preview-revoke').click()
  await expect(page.getByTestId('studio-preview-revoked')).toBeVisible()
  await expect(page.getByTestId('studio-preview-image')).toHaveCount(0)
  await page.getByTestId('studio-preview-reload').click()
  await expect(page.getByTestId('studio-preview-error')).toHaveAttribute('data-code', 'PREVIEW_LINK_REVOKED')
  await expect(page.getByTestId('studio-preview-error')).toHaveAttribute('data-status', '410')
  await page.getByTestId('studio-preview-issue').click()
  await expect(page.getByTestId('studio-error')).toHaveAttribute('data-code', 'PREVIEW_LINK_REVOKED')
  await expect(page.getByTestId('studio-error')).toHaveAttribute('data-status', '410')
  await page.getByTestId('studio-preview-refresh').click()
  await expect(page.getByTestId('studio-preview-error')).toHaveAttribute('data-code', 'PREVIEW_LINK_REVOKED')
  await expect(page.getByTestId('studio-preview-error')).toHaveAttribute('data-status', '410')
  const revokeEvents = await services.api(
    `${services.jobApiPath(projectId)}/${encodeURIComponent(jobRed)}/events`,
    { cookie: services.account.cookie },
  )
  const revokedEventRows = (revokeEvents.body.events as { type: string }[]).filter(
    (event) => event.type === 'frame.preview_revoked',
  )
  assert.equal(revokedEventRows.length, 1)
  await studioScreenshot(page, '06-preview-revoked-410.png')
}

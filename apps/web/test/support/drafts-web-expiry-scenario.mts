import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  createDraftViaUi,
  draftScreenshot,
  expectDraftNotice,
  loginAndOpenDrafts,
  readGrantRequestCount,
} from './drafts-web-flow.mts'
import type { DraftWebContext } from './drafts-web-fixtures.mts'
import { permissionEmails } from './permissions-web-fixtures.mts'

const TTL_WAIT_MS = 12_500

async function assertPaused(
  page: Page,
  services: DraftWebContext['services'],
  expectedRequests: number,
): Promise<void> {
  const detail = page.getByTestId('draft-detail')
  await expect(detail).toHaveAttribute('data-authorization-state', 'expired')
  await expect(detail).toHaveAttribute('data-publishable', 'false')
  await expect(page.getByTestId('draft-auth-state')).toHaveAttribute('data-state', 'expired')
  await expect(page.getByTestId('draft-playback-pause')).toBeVisible()
  await expect(page.getByTestId('draft-download-pause')).toBeVisible()
  await expect(page.getByTestId('draft-expired-note')).toBeVisible()
  await expect(page.getByTestId('draft-ref-play')).toBeDisabled()
  await expect(page.getByTestId('draft-ref-download')).toBeDisabled()
  await expect(page.getByTestId('draft-publish')).toBeDisabled()
  await expect(page.getByTestId('draft-render')).toBeDisabled()
  await expect(page.getByTestId('draft-reauthorize')).toBeEnabled()
  assert.equal(readGrantRequestCount(services), expectedRequests, '授权过期不得申请短时授权')
}

async function requestGrants(page: Page, services: DraftWebContext['services']): Promise<void> {
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-authorization-state', 'active')
  await expect(page.getByTestId('draft-playback-pause')).toHaveCount(0)
  await expect(page.getByTestId('draft-download-pause')).toHaveCount(0)
  const before = readGrantRequestCount(services)
  await page.getByTestId('draft-ref-play').click()
  await expectDraftNotice(page, 'success', '短时预览授权')
  const result = page.getByTestId('draft-grant-result')
  await expect(result).toHaveAttribute('data-kind', 'playback')
  await expect(result).toHaveAttribute('data-purpose', 'preview')
  assert.ok(await result.getAttribute('data-grant-url'))
  await page.getByTestId('draft-ref-download').click()
  await expectDraftNotice(page, 'success', '短时下载授权')
  await expect(result).toHaveAttribute('data-kind', 'download')
  await expect(result).toHaveAttribute('data-purpose', 'transfer')
  assert.equal(readGrantRequestCount(services), before + 2)
}

export async function verifyAuthorizationExpiry(page: Page, context: DraftWebContext): Promise<void> {
  const { services, drafts } = context
  await loginAndOpenDrafts(page, services, permissionEmails.cy, drafts.workspaceId, drafts.mainProjectId)
  const before = readGrantRequestCount(services)
  await createDraftViaUi(page, {
    title: '授权过期草稿',
    text: '授权到期后暂停播放与下载',
    assetIds: [drafts.assets.active.assetId],
  })
  await expect(page.getByTestId('draft-ref-play')).toBeEnabled()
  await expect(page.getByTestId('draft-ref-download')).toBeEnabled()
  await page.waitForTimeout(TTL_WAIT_MS)
  await page.getByTestId('draft-refresh').click()
  await assertPaused(page, services, before)
  await draftScreenshot(page, 'authorization-paused.png')
  await page.getByTestId('draft-reauthorize').click()
  await expectDraftNotice(page, 'success', '已重新授权')
  await requestGrants(page, services)
  await draftScreenshot(page, 'authorization-grants.png')
}

import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import {
  createDraftViaUi,
  draftRefByState,
  draftScreenshot,
  expectDraftNotice,
  loginAndOpenDrafts,
  saveVersionViaUi,
} from './drafts-web-flow.mts'
import type { DraftWebContext } from './drafts-web-fixtures.mts'
import { permissionEmails } from './permissions-web-fixtures.mts'

async function assertNeedsReselect(page: Page): Promise<void> {
  const detail = page.getByTestId('draft-detail')
  await expect(detail).toHaveAttribute('data-reselect-count', '1')
  await expect(detail).toHaveAttribute('data-publishable', 'false')
  await expect(detail).toHaveAttribute('data-renderable', 'false')
  await expect(page.getByTestId('draft-reselect-note')).toBeVisible()
  await expect(page.getByTestId('draft-publish')).toBeDisabled()
  await expect(page.getByTestId('draft-render')).toBeDisabled()
  await expect(page.getByTestId('draft-render-request')).toHaveCount(0)
  const ref = draftRefByState(page, 'needs_reselect')
  await expect(ref).toHaveCount(1)
  await expect(ref.getByTestId('draft-ref-state')).toContainText('需重新选择')
  await expect(ref.getByTestId('draft-ref-publishable')).toHaveText('否')
  await expect(ref.getByTestId('draft-ref-message')).toContainText('重新选择')
}

async function assertRecoveredWithReplacement(page: Page, replacementAssetId: string): Promise<void> {
  const detail = page.getByTestId('draft-detail')
  await expect(detail).toHaveAttribute('data-current-version', '2')
  await expect(detail).toHaveAttribute('data-reselect-count', '0')
  await expect(detail).toHaveAttribute('data-publishable', 'true')
  await expect(draftRefByState(page, 'active')).toHaveCount(1)
  await expect(draftRefByState(page, 'needs_reselect')).toHaveCount(0)
  const replacement = page.locator(`[data-testid="draft-ref"][data-asset-id="${replacementAssetId}"]`)
  await expect(replacement).toHaveAttribute('data-state', 'active')
  await expect(page.getByTestId('draft-version')).toHaveCount(2)
  const current = page.locator('[data-testid="draft-version"][data-version="2"]')
  await expect(current).toHaveAttribute('data-current', 'true')
  await expect(current.getByTestId('draft-version-text')).toContainText('第二版替换素材')
  const first = page.locator('[data-testid="draft-version"][data-version="1"]')
  await expect(first).toHaveAttribute('data-current', 'false')
  await expect(first.getByTestId('draft-version-text')).toContainText('第一版待删除素材')
}

export async function verifyReselectRecovery(page: Page, context: DraftWebContext): Promise<void> {
  const { services, drafts } = context
  await loginAndOpenDrafts(page, services, permissionEmails.cy, drafts.workspaceId, drafts.mainProjectId)
  await createDraftViaUi(page, {
    title: '待删除草稿',
    text: '第一版待删除素材',
    assetIds: [drafts.assets.pendingDelete.assetId],
  })
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-renderable', 'true')
  assert.equal(services.assets.markPendingDelete(drafts.assets.pendingDelete.versionId), true)
  await page.getByTestId('draft-render').click()
  await expectDraftNotice(page, 'error', '素材正在删除或已不可用')
  await assertNeedsReselect(page)
  await draftScreenshot(page, 'reselect-required.png')
  await saveVersionViaUi(page, {
    title: '重新选择草稿',
    text: '第二版替换素材',
    assetIds: [drafts.assets.replacement.assetId],
    expectedVersion: 2,
  })
  await assertRecoveredWithReplacement(page, drafts.assets.replacement.assetId)
  await page.getByTestId('draft-publish').click()
  await expectDraftNotice(page, 'success', '已发布为版本 2')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-status', 'published')
  await page.getByTestId('draft-render').click()
  await expectDraftNotice(page, 'success', '渲染请求')
  const request = page.getByTestId('draft-render-request')
  await expect(request).toHaveCount(1)
  await expect(request).toHaveAttribute('data-version', '2')
  await draftScreenshot(page, 'reselect-recovered.png')
}

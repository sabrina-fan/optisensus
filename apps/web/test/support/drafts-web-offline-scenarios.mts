import assert from 'node:assert/strict'
import { expect, type Page } from '@playwright/test'
import { createPendingDraftViaApi } from './drafts-web-api.mts'
import {
  createDraftViaUi,
  draftItem,
  draftRefByState,
  draftScreenshot,
  expectDraftNotice,
  holdEventCount,
  loginAndOpenDrafts,
  openDraftItem,
  saveVersionViaUi,
  selectDraftProject,
} from './drafts-web-flow.mts'
import type { DraftWebContext } from './drafts-web-fixtures.mts'
import { permissionEmails } from './permissions-web-fixtures.mts'

async function assertOfflineActiveDraft(page: Page, draftId: string): Promise<void> {
  const detail = page.getByTestId('draft-detail')
  await expect(detail).toHaveAttribute('data-draft-id', draftId)
  await expect(detail).toHaveAttribute('data-status', 'draft')
  await expect(detail).toHaveAttribute('data-authorization-state', 'active')
  await expect(detail).toHaveAttribute('data-pending-count', '0')
  await expect(detail).toHaveAttribute('data-publishable', 'true')
  await expect(detail).toHaveAttribute('data-renderable', 'true')
  await expect(draftItem(page, draftId)).toHaveAttribute('data-pending-count', '0')
}

async function assertVersionHistory(page: Page, expectedCurrent: number): Promise<void> {
  const versions = page.getByTestId('draft-version')
  await expect(versions).toHaveCount(2)
  const current = page.locator(`[data-testid="draft-version"][data-version="${expectedCurrent}"]`)
  await expect(current).toHaveAttribute('data-current', 'true')
  await expect(current.getByTestId('draft-version-text')).toContainText('第二版文字')
  const first = page.locator('[data-testid="draft-version"][data-version="1"]')
  await expect(first).toHaveAttribute('data-current', 'false')
  await expect(first.getByTestId('draft-version-text')).toContainText('第一版文字')
}

export async function verifyOfflineHistoryAndPublish(page: Page, context: DraftWebContext): Promise<void> {
  const { services, drafts } = context
  await loginAndOpenDrafts(page, services, permissionEmails.cy, drafts.workspaceId, drafts.mainProjectId)
  const requestsBefore = services.assets.requests.length
  const draftId = await createDraftViaUi(page, {
    title: '离线保存草稿',
    text: '第一版文字',
    assetIds: [drafts.assets.active.assetId],
  })
  assert.equal(services.assets.requests.length, requestsBefore, '已持有引用离线保存不应调用中台')
  await assertOfflineActiveDraft(page, draftId)
  const beforeVersion = services.assets.requests.length
  await saveVersionViaUi(page, {
    title: '离线保存草稿·第二版',
    text: '第二版文字',
    assetIds: [drafts.assets.active.assetId],
    expectedVersion: 2,
  })
  assert.equal(services.assets.requests.length, beforeVersion, '离线保存新版本不应调用中台')
  await assertVersionHistory(page, 2)
  await draftScreenshot(page, 'offline-saved-versions.png')
  await page.getByTestId('draft-publish').click()
  await expectDraftNotice(page, 'success', '已发布为版本 2')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-status', 'published')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-published-version', '2')
  await page.getByTestId('draft-render').click()
  await expectDraftNotice(page, 'success', '渲染请求')
  const request = page.getByTestId('draft-render-request')
  await expect(request).toHaveCount(1)
  await expect(request).toHaveAttribute('data-version', '2')
  await draftScreenshot(page, 'offline-published-render.png')
}

async function assertPendingDetail(page: Page): Promise<void> {
  const detail = page.getByTestId('draft-detail')
  await expect(detail).toHaveAttribute('data-pending-count', '1')
  await expect(detail).toHaveAttribute('data-publishable', 'false')
  await expect(detail).toHaveAttribute('data-renderable', 'false')
  await expect(page.getByTestId('draft-publish')).toBeDisabled()
  await expect(page.getByTestId('draft-render')).toBeDisabled()
  await expect(page.getByTestId('draft-pending-note')).toBeVisible()
  const ref = draftRefByState(page, 'pending_hold')
  await expect(ref).toHaveCount(1)
  await expect(ref.getByTestId('draft-ref-state')).toContainText('待确认')
  await expect(ref.getByTestId('draft-ref-publishable')).toHaveText('否')
  await expect(ref.getByTestId('draft-ref-message')).toContainText('待确认')
  await expect(page.getByTestId('draft-render-request')).toHaveCount(0)
}

async function reconcileIdempotently(page: Page, context: DraftWebContext): Promise<void> {
  const { services, drafts } = context
  const before = holdEventCount(services)
  await page.getByTestId('draft-reconcile').click()
  await expectDraftNotice(page, 'success', '已补登 1 条引用')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-pending-count', '0')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-authorization-state', 'active')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-references-confirmed', 'true')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-publishable', 'true')
  await expect(draftRefByState(page, 'active')).toHaveCount(1)
  assert.equal(holdEventCount(services), before + 1, '首次恢复仅补登一次')
  const holdsAfterFirst = services.assets.activeHolds(drafts.assets.active.versionId).length
  await page.getByTestId('draft-reconcile').click()
  await expectDraftNotice(page, 'success', '没有待补登引用，未重复登记')
  assert.equal(holdEventCount(services), before + 1, '重复恢复不得重复登记')
  assert.equal(
    services.assets.activeHolds(drafts.assets.active.versionId).length,
    holdsAfterFirst,
    '重复恢复不得新增持有',
  )
}

export async function verifyPendingReconcile(page: Page, context: DraftWebContext): Promise<void> {
  const { services, data, drafts } = context
  const target = {
    workspaceId: drafts.workspaceId,
    workbench: drafts.workbench,
    projectId: drafts.pendingProjectId,
  }
  // 待确认草稿创建后即开始计算授权期，先完成登录并打开工作台。
  await loginAndOpenDrafts(page, services, permissionEmails.cy, drafts.workspaceId, drafts.mainProjectId)
  const pending = await createPendingDraftViaApi(services, data.accounts.cy.cookie, target, {
    assetId: drafts.assets.active.assetId,
    title: '离线待确认草稿',
    text: '第一版文字',
  })
  await selectDraftProject(page, drafts.pendingProjectId)
  await expect(draftItem(page, pending.draftId)).toBeVisible()
  await openDraftItem(page, pending.draftId)
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-authorization-state', 'active')
  await assertPendingDetail(page)
  await draftScreenshot(page, 'offline-pending.png')
  const beforeSave = services.assets.requests.length
  await saveVersionViaUi(page, {
    title: '离线待确认草稿·第二版',
    text: '第二版文字',
    assetIds: [drafts.assets.active.assetId],
    expectedVersion: 2,
  })
  assert.equal(services.assets.requests.length, beforeSave, '复用待确认引用保存版本不应重复登记')
  await expect(draftRefByState(page, 'pending_hold')).toHaveCount(1)
  await expect(page.getByTestId('draft-version')).toHaveCount(2)
  await expect(
    page.locator('[data-testid="draft-version"][data-version="1"]').getByTestId('draft-version-text'),
  ).toContainText('第一版文字')
  await reconcileIdempotently(page, context)
  await draftScreenshot(page, 'reconcile-idempotent.png')
  await page.getByTestId('draft-publish').click()
  await expectDraftNotice(page, 'success', '已发布为版本 2')
  await expect(page.getByTestId('draft-detail')).toHaveAttribute('data-status', 'published')
  await page.getByTestId('draft-render').click()
  await expectDraftNotice(page, 'success', '渲染请求')
  const request = page.getByTestId('draft-render-request')
  await expect(request).toHaveCount(1)
  await expect(request).toHaveAttribute('data-version', '2')
  await draftScreenshot(page, 'reconciled-published-render.png')
}

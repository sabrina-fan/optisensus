import './support/cy-task-removal-browser.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { createLayoutFlow, openEditApprovals } from './support/cy-006-edit-approval-layout-flow.mts'
import {
  startEditApprovalWebServices,
  type EditApprovalWebServices,
} from './support/cy-006-edit-approval-web-services.mts'
import {
  openHistoryAndVerifySearch,
  pauseAfterApprovalAndResume,
  pauseBeforeApprovalAndResume,
  verifyAccessAndReferences,
  verifyDeleteCancelAndConfirm,
  verifyDeletedRecycleBinAndRejection,
  verifyRestoreDigestAndRevokedLink,
} from './support/cy-008-pause-history-flow.mts'

async function runCy008Flow(page: Page, services: EditApprovalWebServices, blocked: string[]): Promise<void> {
  await openEditApprovals(page, services)
  await createLayoutFlow(page, services)
  await pauseBeforeApprovalAndResume(page, services)
  await pauseAfterApprovalAndResume(page, services)
  await openHistoryAndVerifySearch(page, services)
  const { oldPreviewUrl } = await verifyAccessAndReferences(page, services)
  await verifyDeleteCancelAndConfirm(page, services, oldPreviewUrl)
  await verifyDeletedRecycleBinAndRejection(page)
  await verifyRestoreDigestAndRevokedLink(page, services, oldPreviewUrl)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('edit-error')).toHaveCount(0)
  await expect(page.getByTestId('history-error')).toHaveCount(0)
  await expect(page.getByTestId('history-entry')).toHaveCount(2)
}

test(
  'CY-008 暂停续作、版本历史与回收：审批前后恢复、幂等摘要、版本查找、链接失效、删除取消与恢复摘要',
  { timeout: 540000 },
  async () => {
    const services = await startEditApprovalWebServices()
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } })
      const page = await context.newPage()
      const blocked: string[] = []
      const localOrigins = [new URL(services.platform.url).origin, new URL(services.apiBase).origin]
      await blockExternal(page, new URL(services.webBase).origin, blocked, localOrigins)
      try {
        await runCy008Flow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)

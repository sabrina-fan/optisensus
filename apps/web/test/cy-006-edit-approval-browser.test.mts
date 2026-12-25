import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, expect, type Browser, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  confirmScreenshotsAndSample,
  confirmSampleFinal,
  createLayoutFlow,
  openEditApprovals,
  rechooseUntilExhausted,
  reviseAndReject,
  revokeAndRelock,
} from './support/cy-006-edit-approval-layout-flow.mts'
import {
  startEditApprovalWebServices,
  type EditApprovalWebServices,
} from './support/cy-006-edit-approval-web-services.mts'

async function runEditApprovalFlow(
  page: Page,
  services: EditApprovalWebServices,
  blocked: string[],
): Promise<void> {
  await openEditApprovals(page, services)
  await createLayoutFlow(page, services)
  await rechooseUntilExhausted(page)
  await confirmScreenshotsAndSample(page)
  const old = await confirmSampleFinal(page, services)
  await revokeAndRelock(page, services, old)
  await reviseAndReject(page, services)
  assert.deepEqual(blocked, [])
  await expect(page.getByTestId('edit-error')).toHaveCount(0)
  await expect(page.getByTestId('edit-load-error')).toHaveCount(0)
  await expect(page.getByTestId('edit-approvals-loading')).toHaveCount(0)
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-stage', 'final')
}

test(
  'CY-006 截图与样片审批：分步确认、换三套、撤销、换版与退回后的失效和重新确认',
  { timeout: 420000 },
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
        await runEditApprovalFlow(page, services, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)

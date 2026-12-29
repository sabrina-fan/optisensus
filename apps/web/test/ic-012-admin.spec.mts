import { expect, test } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import {
  ADMIN_UPDATED_NAME,
  adminWebScreenshot,
  assertAdminModels,
  assertOwnerSections,
  openAdminFromOverview,
  openAdminSection,
  seedAdminFixtures,
  switchAdminWorkbench,
  updateSettingsViaUi,
  verifyAuditViaApi,
  verifyMemberDenied,
} from './support/ic-012-admin-flow.mts'
import { assertNoSecretLeak, loginAs, recordTraffic } from './support/sh-004-models-web-flow.mts'
import { injectHiddenFields } from './support/sh-004-models-web-owner-scenarios.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'

let services: ModelWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startModelWebServices()
  await seedAdminFixtures(services)
})

test.afterAll(async () => {
  await services?.close()
})

test('工作台管理员从总览进入管理后台查看各区块并更新设置留下审计', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await loginAs(page, services)
  injectHiddenFields(services)
  await openAdminFromOverview(page, services)
  await assertOwnerSections(page, services)
  await adminWebScreenshot(page, '01-admin-console-owner.png')

  await switchAdminWorkbench(page, 'cy')
  await assertAdminModels(page, 'cy')
  await openAdminSection(page, 'skills')
  await expect(page.getByTestId('admin-prompt-skip')).toBeVisible()
  await adminWebScreenshot(page, '02-admin-console-cy.png')
  await switchAdminWorkbench(page, 'ic')
  await assertAdminModels(page, 'ic')

  await updateSettingsViaUi(page, services, ADMIN_UPDATED_NAME)
  await verifyAuditViaApi(services, ADMIN_UPDATED_NAME)
  await adminWebScreenshot(page, '03-admin-console-settings-saved.png')

  await traffic.flush()
  const pageText = `${await page.locator('body').innerText()}\n${await page.content()}`
  expect(pageText).not.toContain(services.namespaces.ic)
  expect(pageText).not.toContain(services.namespaces.cy)
  expect(pageText).not.toContain('ownerNamespace')
  for (const response of traffic.responses) {
    const path = new URL(response.url).pathname
    expect(path).not.toMatch(/\/models\/credentials(?:\/|$)/u)
    if (path.includes('/models/'))
      expect(response.body).not.toMatch(/"credentialAlias"|"credentials"|"fingerprint"/u)
  }
  const adminResponses = traffic.responses.filter((response) =>
    new URL(response.url).pathname.includes('/admin/'),
  )
  expect(adminResponses.length).toBeGreaterThan(0)
  for (const response of adminResponses) {
    expect(response.body).not.toContain('ownerNamespace')
    expect(response.body).not.toContain(services.namespaces.ic)
    expect(response.body).not.toContain('passwordHash')
    expect(response.body).not.toContain('"password"')
    expect(response.body).not.toContain('session_token')
    expect(response.body).not.toContain('secret')
  }
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
})

test('普通成员不可见管理入口且直调管理接口被拒绝', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const traffic = recordTraffic(page)
  await verifyMemberDenied(page, services)
  await adminWebScreenshot(page, '04-admin-console-member-denied.png')
  await assertNoSecretLeak(page, traffic, services)
  expect(blocked).toEqual([])
  await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workspace-admin-link')).toHaveCount(0)
})

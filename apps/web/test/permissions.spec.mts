import { expect, test, type Page } from '@playwright/test'
import type { WebFlowContext } from './support/identity-flow.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { verifyFourIdentityWebAccess } from './support/permissions-web-access-flow.mts'
import { checkCreationNavigation, checkMultiWorkspace } from './support/permissions-web-creation.mts'
import { verifyInvitationLifecycleWeb } from './support/permissions-web-lifecycle-flow.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

let services: WebServices
let data: WebPermissionData

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
})

test.afterAll(async () => {
  await services?.close()
})

function contextFor(page: Page): WebFlowContext {
  return {
    page,
    apiBase: services.apiBase,
    webBase: services.webBase,
    identityUrl: services.identityUrl,
    apiOutput: services.apiOutput,
    ...(services.platformOutput ? { platformOutput: services.platformOutput } : {}),
    localPlatform: services.localPlatform,
    observations: services.observations,
    blocked: services.blocked,
  }
}

test('四类身份仅见已开通工作台与所属项目，直达未授权与伪造项目被拒', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyFourIdentityWebAccess(contextFor(page), data)
})

for (const bench of ['ic', 'cy', 'jm'] as const) {
  test(bench + ' 从总览进入已授权创作页，未开通工作台不得直达', async ({ page }) => {
    await blockExternal(page, services.webBase, services.blocked)
    await checkCreationNavigation(contextFor(page), data, bench)
  })
}

test('多工作台账号在移动端切换创作工具时隔离项目和权限', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await checkMultiWorkspace(contextFor(page), data)
  expect(services.blocked).toEqual([])
})

test('PL-001 邀请已分配身份、变更角色与开通范围并撤权后刷新验证实际访问', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await verifyInvitationLifecycleWeb(contextFor(page), data)
})

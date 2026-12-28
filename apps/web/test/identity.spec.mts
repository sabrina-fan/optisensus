import { expect, test } from '@playwright/test'
import { seedWorkspaceMembership } from '../../../infrastructure/database/support/workspace-fixtures.mts'
import {
  changePasswordAndRelogin,
  completeAndReuseReset,
  createAssignedAccount,
  loginFirstTimeAndVerifyGate,
  loginWithResetPassword,
  signOutAndRequestReset,
  verifyLogsAndBrowserBoundary,
  verifyUnapprovedAndExpiredReset,
  verifyWorkbenchProbe,
  type WebFlowContext,
} from './support/identity-flow.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal, verifyPlatformTokenBoundary } from './support/identity-web-support.mts'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'

let services: WebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

test('中台只接受业务后端短时 EdDSA JWT，拒绝 Cookie、过期、错受众与错签名', async () => {
  await verifyPlatformTokenBoundary(services.platformUrl)
})

test('网页完成管理员分配账号登录、首次改密、普通用户首页与审核后一次性短时重置', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  const ctx: WebFlowContext = {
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
  await createAssignedAccount(ctx)
  await loginFirstTimeAndVerifyGate(ctx)
  await changePasswordAndRelogin(ctx)
  await signOutAndRequestReset(ctx)
  const first = await verifyUnapprovedAndExpiredReset(ctx)
  const second = await completeAndReuseReset(ctx, first.requestId)
  await loginWithResetPassword(ctx)
  await verifyLogsAndBrowserBoundary(ctx, {
    firstToken: first.token,
    secondToken: second.token,
    secondLink: second.link,
  })
})

test('平台管理员首页连接诊断验证中台短时 EdDSA JWT', async ({ browser }) => {
  const session = await ensurePlatformAdminSession(services.apiBase)
  await seedWorkspaceMembership(services.identityUrl, {
    id: 'membership-diagnostic-platform-admin',
    workspaceId: 'workspace-web',
    userId: session.userId,
    grants: {
      'entitlement-web-ic': 'admin',
      'entitlement-web-cy': 'admin',
      'entitlement-web-jm': 'admin',
    },
  })
  const context = await browser.newContext()
  try {
    const [name, ...rest] = session.cookie.split('=')
    await context.addCookies([{ name: name!, value: rest.join('='), url: services.webBase }])
    const page = await context.newPage()
    await blockExternal(page, services.webBase, services.blocked)
    await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
    const ctx: WebFlowContext = {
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
    await verifyWorkbenchProbe(ctx)
    expect(services.blocked).toEqual([])
  } finally {
    await context.close()
  }
})

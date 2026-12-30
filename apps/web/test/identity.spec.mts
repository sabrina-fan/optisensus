import { verifyMismatch, verifyToggle } from './support/password-fields.mts'
import { createSessionAccount, permissionApiRequest } from './support/permissions-web-api.mts'
import { expect, test } from '@playwright/test'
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

test('平台管理员首页连接诊断验证中台短时 EdDSA JWT', async ({ browser }, info) => {
  const session = await ensurePlatformAdminSession(services.apiBase)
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
    await expect(page.getByTestId('workspace-empty')).toContainText('使用连接诊断无需加入空间')
    await expect(page.getByTestId('workbench-link')).toHaveCount(0)
    await verifyWorkbenchProbe(ctx)
    await expect(page.getByTestId('probe-status')).toContainText(/诊断耗时 \d+ 毫秒/u)
    const dialog = page.getByRole('dialog', { name: '连接诊断' })
    await dialog.getByRole('button', { name: '关闭' }).click()
    await expect(dialog).toBeHidden()
    const member = await createSessionAccount(services.apiBase, 'switch@example.test', '合成切号成员')
    const [key, ...value] = member.cookie.split('=')
    await context.clearCookies()
    await context.addCookies([{ name: key!, value: value.join('='), url: services.webBase }])
    const issued = services.observations.length
    const denied = page.waitForResponse(
      (r) => r.url() === services.webBase + '/api/workbench/admin/platform-probe',
    )
    await page.getByTestId('probe-button').click()
    expect((await denied).status()).toBe(403)
    await expect(page.getByTestId('probe-error')).toContainText('没有平台管理权限')
    await expect(page.getByTestId('probe-jti')).toHaveCount(0)
    if (services.localPlatform) expect(services.observations).toHaveLength(issued)
    await dialog.screenshot({ path: info.outputPath('switch-denied.png') })
    await page.reload()
    await expect(page.getByTestId('workspace-empty')).toBeVisible()
    await expect(page.getByTestId('probe-button')).toHaveCount(0)
    expect(services.blocked).toEqual([])
  } finally {
    await context.close()
  }
})

test('平台管理员在权限页拒绝或批准重置，链接只呈现一次，普通账号不能审核', async ({ page }, info) => {
  const { apiBase, webBase, blocked } = services
  await blockExternal(page, webBase, blocked)
  const email = 'reset-review@example.test'
  const member = await createSessionAccount(apiBase, email, '合成重置申请人')
  const apply = async () => {
    const response = await permissionApiRequest(apiBase, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
    })
    expect(response.status).toBe(202)
  }
  const list = '/v1/admin/password-reset-requests'
  await apply()
  expect((await permissionApiRequest(apiBase, list, { cookie: member.cookie })).status).toBe(403)
  const session = await ensurePlatformAdminSession(apiBase)
  const [name, ...rest] = session.cookie.split('=')
  await page.context().addCookies([{ name: name!, value: rest.join('='), url: webBase }])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(webBase + '/admin/roles')
  const panel = page.getByRole('region', { name: '密码重置审核' })
  const target = panel.getByRole('group', { name: email + ' 的重置申请' })
  await expect(panel).toContainText(email)
  await panel.screenshot({ path: info.outputPath('pending.png') })
  page.on('dialog', (dialog) => void dialog.accept())
  await target.getByRole('button', { name: '拒绝' }).click()
  await expect(panel).toContainText('已拒绝')
  await expect(panel.getByLabel('一次性重置链接')).toHaveCount(0)
  await apply()
  await page.reload()
  await target.getByRole('button', { name: '批准' }).click()
  const link = await panel.getByLabel('一次性重置链接').inputValue()
  expect(new URL(link).origin).toBe(webBase)
  expect(new URL(link).pathname).toBe('/reset-password')
  expect(page.url()).not.toContain('token=')
  await page.reload()
  await expect(panel).toBeVisible()
  await expect(panel).not.toContainText(email)
  await expect(panel.getByLabel('一次性重置链接')).toHaveCount(0)
  await page.context().clearCookies()
  await page.goto(link)
  await page.getByTestId('reset-new-password').fill('Changed-Reset-Example-2026!')
  await page.getByTestId('reset-new-password-confirm').fill('Changed-Reset-Example-2026!')
  await page.getByTestId('reset-password-submit').click()
  await expect(page.getByTestId('reset-password-success')).toBeVisible()
  const denied = await permissionApiRequest(apiBase, '/v1/admin/password-reset-requests', {
    cookie: member.cookie,
  })
  expect([401, 403]).toContain(denied.status)
})

test('管理员创建账号与登录使用独立密码开关，确认不匹配时不能提交', async ({ page }) => {
  const { webBase, apiBase } = services
  await blockExternal(page, webBase, services.blocked)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(webBase + '/login', { waitUntil: 'networkidle' })
  const password = 'Synthetic-Account-2026!'
  await page.getByTestId('login-password').fill(password)
  await verifyToggle(page, 'login-password', '密码', 'current-password')
  await expect(page.getByLabel('确认密码', { exact: true })).toHaveCount(0)
  const admin = await ensurePlatformAdminSession(apiBase)
  const [name, ...rest] = admin.cookie.split('=')
  await page.context().addCookies([{ name: name!, value: rest.join('='), url: webBase }])
  await page.goto(webBase + '/admin/roles')
  await page.getByText('账号与平台管理员', { exact: true }).click()
  await page.getByLabel('姓名', { exact: true }).fill('密码确认样例')
  await page.getByLabel('邮箱', { exact: true }).fill('password-pair@example.test')
  const submit = page.getByRole('button', { name: '创建账号', exact: true })
  let writes = 0
  page.on('request', (r) => {
    if (r.method() === 'POST') writes++
  })
  await page.getByTestId('account-password').fill(password)
  await verifyToggle(page, 'account-password', '初始密码', 'new-password')
  await verifyMismatch(page, 'account-password', password, submit)
  expect(writes).toBe(0)
  await submit.click()
  await expect(page.getByText('更改已保存。', { exact: true })).toBeVisible()
  expect(writes).toBe(1)
})

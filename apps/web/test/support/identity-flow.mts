import { verifyToggle, verifyMismatch } from './password-fields.mts'
import { expect, type Page } from '@playwright/test'
import {
  adminToken,
  changedPassword,
  email,
  expiredAttemptPassword,
  identity,
  initialPassword,
  privatePem,
  resetPassword,
  sessionSecret,
  type ProbeObservation,
} from './identity-fixtures.mts'
import { adminRequest, assertNoSecretText, listPendingRequests, screenshot } from './identity-web-support.mts'
import { seedWorkspaceMembership } from '../../../../infrastructure/database/support/workspace-fixtures.mts'

export type WebFlowContext = {
  page: Page
  apiBase: string
  webBase: string
  identityUrl: string
  apiOutput: () => string
  platformOutput?: () => string
  localPlatform: boolean
  observations: ProbeObservation[]
  blocked: string[]
}

export type ResetEvidence = {
  firstToken: string
  secondToken: string
  secondLink: string
}

export async function createAssignedAccount(ctx: WebFlowContext): Promise<void> {
  const { page, webBase } = ctx
  const createUser = await adminRequest(ctx.apiBase, 'POST', '/v1/admin/users', {
    email,
    name: '合成所有者',
    password: initialPassword,
  })
  expect(createUser.status).toBe(201)
  const createdUser = createUser.body.user as { id: string; mustChangePassword: boolean }
  expect(createdUser.mustChangePassword).toBe(true)
  expect(JSON.stringify(createUser.body)).not.toContain(initialPassword)
  await seedWorkspaceMembership(ctx.identityUrl, {
    id: 'membership-web-test-owner',
    workspaceId: 'workspace-web',
    userId: createdUser.id,
    grants: {
      'entitlement-web-ic': 'admin',
      'entitlement-web-cy': 'admin',
      'entitlement-web-jm': 'admin',
    },
  })

  const publicSignUp = await fetch(`${webBase}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'public@example.test', password: 'public-Base003-2026!' }),
  })
  expect(publicSignUp.status).toBe(403)
  expect(await publicSignUp.json()).toEqual({
    code: 'SIGN_UP_DISABLED',
    message: '公开注册已关闭，请联系管理员分配账号',
  })

  await page.goto(`${webBase}/register`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('register-closed')).toContainText('公开注册已关闭')
  await expect(page.locator('input')).toHaveCount(0)
  await screenshot(page, '01-register-closed.png')
}

export async function loginFirstTimeAndVerifyGate(ctx: WebFlowContext): Promise<void> {
  const { page, webBase } = ctx
  await page.goto(`${webBase}/login`, { waitUntil: 'networkidle' })
  await screenshot(page, '02-login.png')
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(initialPassword)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/change-password$/u)
  await expect(page.getByTestId('change-password-email')).toHaveText(email)
  const cookies = await page.context().cookies(webBase)
  const sessionCookie = cookies.find((cookie) => cookie.name === 'better-auth.session_token')
  expect(sessionCookie, '登录后应写入 Better Auth 会话 Cookie').toBeTruthy()
  expect(sessionCookie?.httpOnly).toBe(true)
  expect(sessionCookie?.sameSite).toBe('Lax')
  expect(decodeURIComponent(sessionCookie?.value ?? '')).toContain('.')
  await screenshot(page, '03-change-password-required.png')

  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page).toHaveURL(/\/change-password$/u)
  const blockedWorkbench = await page.evaluate(async () => {
    const response = await fetch('/api/workbench')
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  })
  expect(blockedWorkbench.status).toBe(403)
  expect(blockedWorkbench.body.code).toBe('PASSWORD_CHANGE_REQUIRED')
}

export async function changePasswordAndRelogin(ctx: WebFlowContext): Promise<void> {
  const { page, webBase } = ctx
  await page.getByTestId('change-current-password').fill('wrong-Base003-2026!')
  await verifyToggle(page, 'change-current-password', '当前密码', 'current-password')
  await page.getByTestId('change-new-password').fill(changedPassword)
  await verifyToggle(page, 'change-new-password', '新密码', 'new-password')
  await verifyMismatch(
    page,
    'change-new-password',
    changedPassword,
    page.getByTestId('change-password-submit'),
  )
  await page.getByTestId('change-password-submit').click()
  await expect(page.getByTestId('change-password-error')).toBeVisible()
  await page.getByTestId('change-current-password').fill(initialPassword)
  await page.getByTestId('change-new-password').fill(changedPassword)
  await page.getByTestId('change-password-submit').click()
  await expect(page.getByTestId('change-password-success')).toContainText('密码已更新')
  const cookiesAfterChange = await page.context().cookies(webBase)
  expect(cookiesAfterChange.filter((cookie) => cookie.name === 'better-auth.session_token')).toEqual([])
  await screenshot(page, '04-change-password-success.png')

  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page).toHaveURL(/\/login$/u)

  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(initialPassword)
  await page.getByTestId('login-submit').click()
  await expect(page.getByTestId('login-error')).toBeVisible()
  await expect(page).toHaveURL(/\/login$/u)

  await page.getByTestId('login-password').fill(changedPassword)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await expect(page.getByTestId('workbench-user')).toContainText(email)
  await expect(page.getByTestId('workbench-link')).toHaveCount(3)
  await expect(page.getByTestId('probe-button')).toHaveCount(0)
  await screenshot(page, '05-workbench.png')
}

async function verifyScriptsHaveNoSecrets(ctx: WebFlowContext): Promise<void> {
  const { page, webBase } = ctx
  const scriptUrls = await page
    .locator('script[src]')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLScriptElement).src))
  for (const scriptUrl of scriptUrls) {
    expect(new URL(scriptUrl).origin).toBe(webBase)
    const scriptText = await (await page.request.get(scriptUrl)).text()
    await assertNoSecretText(scriptText)
    expect(scriptText).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\./u)
  }
}

export async function verifyWorkbenchProbe(ctx: WebFlowContext): Promise<void> {
  const { page } = ctx
  const issued = ctx.observations.length
  const probeResponsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/workbench/admin/platform-probe') && response.request().method() === 'GET',
  )
  await page.getByTestId('probe-button').click()
  const probeResponse = await probeResponsePromise
  const probeText = await probeResponse.text()
  expect(probeResponse.status()).toBe(200)
  expect(probeText).not.toContain('PRIVATE KEY')
  expect(probeText).not.toContain(privatePem.trim().split('\n')[1] ?? 'undefined-pem-line')
  expect(probeText).not.toContain('eyJ')
  expect(probeText).not.toMatch(/"token"/u)
  await expect(page.getByTestId('probe-status')).toHaveAttribute('data-state', 'ok')
  await expect(page.getByTestId('probe-service')).toHaveText('platform-api')
  await expect(page.getByTestId('probe-issuer')).toHaveText(identity.issuer)
  await expect(page.getByTestId('probe-audience')).toHaveText(identity.audience)
  await expect(page.getByTestId('probe-client-id')).toHaveText(identity.clientId)
  await expect(page.getByTestId('probe-tenant-id')).toHaveText(identity.tenantId)
  await expect(page.getByTestId('probe-owner-namespace')).toHaveText(identity.ownerNamespace)
  await expect(page.getByTestId('probe-scope')).toHaveText(identity.scope)
  await expect(page.getByTestId('probe-jti')).not.toBeEmpty()
  if (ctx.localPlatform) {
    expect(ctx.observations.length).toBeGreaterThan(0)
    expect(ctx.observations).toHaveLength(issued + 1)
    expect(ctx.observations.at(-1)?.traceId).toMatch(/^[0-9a-f-]{36}$/iu)
  }
  await screenshot(page, '06-workbench-probe.png')
  await assertNoSecretText(await page.content())
  await verifyScriptsHaveNoSecrets(ctx)
}

export async function signOutAndRequestReset(ctx: WebFlowContext): Promise<void> {
  const { page, webBase } = ctx
  await page.getByTestId('sign-out-button').click()
  await expect(page).toHaveURL(/\/login$/u)
  await page.goto(`${webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page).toHaveURL(/\/login$/u)

  await page.goto(`${webBase}/forgot-password`, { waitUntil: 'networkidle' })
  await page.getByTestId('forgot-email').fill(email)
  await page.getByTestId('forgot-submit').click()
  await expect(page.getByTestId('forgot-status')).toContainText('等待管理员审核')
  expect(await page.content()).not.toContain('reset-password?token=')
  await screenshot(page, '07-forgot-password.png')
}

export type FirstResetEvidence = {
  requestId: string
  token: string
}

export async function verifyUnapprovedAndExpiredReset(ctx: WebFlowContext): Promise<FirstResetEvidence> {
  const { page, webBase } = ctx
  const pendingBeforeApprove = await listPendingRequests(ctx.apiBase)
  const firstRequestId = pendingBeforeApprove[0]!.id
  await page.goto(`${webBase}/reset-password?token=${encodeURIComponent(firstRequestId)}`, {
    waitUntil: 'networkidle',
  })
  await page.getByTestId('reset-new-password').fill(expiredAttemptPassword)
  await verifyToggle(page, 'reset-new-password', '新密码', 'new-password')
  await verifyMismatch(
    page,
    'reset-new-password',
    expiredAttemptPassword,
    page.getByTestId('reset-password-submit'),
  )
  await page.getByTestId('reset-password-submit').click()
  await expect(page.getByTestId('reset-password-error')).toBeVisible()
  await expect(page.getByTestId('reset-password-success')).toHaveCount(0)

  const approvedFirst = await adminRequest(
    ctx.apiBase,
    'POST',
    `/v1/admin/password-reset-requests/${encodeURIComponent(firstRequestId)}/approve`,
  )
  expect(approvedFirst.status).toBe(200)
  const firstLink = approvedFirst.body.resetLink
  expect(typeof firstLink).toBe('string')
  expect(firstLink).toMatch(new RegExp(`^${webBase}/reset-password\\?token=`, 'u'))
  const firstToken = new URL(String(firstLink)).searchParams.get('token')
  expect(firstToken).toBeTruthy()
  await new Promise((resolveWait) => setTimeout(resolveWait, 2600))
  await page.goto(String(firstLink), { waitUntil: 'networkidle' })
  await page.getByTestId('reset-new-password').fill(expiredAttemptPassword)
  await page.getByTestId('reset-new-password-confirm').fill(expiredAttemptPassword)
  await page.getByTestId('reset-password-submit').click()
  await expect(page.getByTestId('reset-password-error')).toBeVisible()
  await expect(page.getByTestId('reset-password-success')).toHaveCount(0)
  await screenshot(page, '08-reset-expired.png')
  return { requestId: firstRequestId, token: String(firstToken) }
}

export type SecondResetEvidence = {
  token: string
  link: string
}

export async function completeAndReuseReset(
  ctx: WebFlowContext,
  firstRequestId: string,
): Promise<SecondResetEvidence> {
  const { page, webBase } = ctx
  await page.goto(`${webBase}/forgot-password`, { waitUntil: 'networkidle' })
  await page.getByTestId('forgot-email').fill(email)
  await page.getByTestId('forgot-submit').click()
  await expect(page.getByTestId('forgot-status')).toBeVisible()
  const pendingAfterRequest = (await listPendingRequests(ctx.apiBase)).filter(
    (request) => request.id !== firstRequestId,
  )
  expect(pendingAfterRequest.length).toBe(1)
  const secondRequestId = pendingAfterRequest[0]!.id
  const approvedSecond = await adminRequest(
    ctx.apiBase,
    'POST',
    `/v1/admin/password-reset-requests/${encodeURIComponent(secondRequestId)}/approve`,
  )
  expect(approvedSecond.status).toBe(200)
  const secondLink = String(approvedSecond.body.resetLink)
  const secondToken = new URL(secondLink).searchParams.get('token')
  expect(secondToken).toBeTruthy()
  await page.goto(secondLink, { waitUntil: 'networkidle' })
  await page.getByTestId('reset-new-password').fill(resetPassword)
  await page.getByTestId('reset-new-password-confirm').fill(resetPassword)
  await page.getByTestId('reset-password-submit').click()
  await expect(page.getByTestId('reset-password-success')).toContainText('密码已重置')
  await screenshot(page, '09-reset-success.png')

  await page.goto(secondLink, { waitUntil: 'networkidle' })
  await page.getByTestId('reset-new-password').fill('replay-Base003-2026!')
  await page.getByTestId('reset-new-password-confirm').fill('replay-Base003-2026!')
  await page.getByTestId('reset-password-submit').click()
  await expect(page.getByTestId('reset-password-error')).toBeVisible()
  await expect(page.getByTestId('reset-password-success')).toHaveCount(0)
  await screenshot(page, '10-reset-reused.png')
  return { token: String(secondToken), link: secondLink }
}

export async function loginWithResetPassword(ctx: WebFlowContext): Promise<void> {
  const { page, webBase } = ctx
  await page.goto(`${webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(changedPassword)
  await page.getByTestId('login-submit').click()
  await expect(page.getByTestId('login-error')).toBeVisible()
  await page.getByTestId('login-password').fill(resetPassword)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await expect(page.getByTestId('workbench-user')).toContainText(email)
  await screenshot(page, '11-workbench-after-reset.png')
}

function verifyPlatformLogs(
  platformLogs: string,
  evidence: { firstToken: string; secondToken: string },
): void {
  for (const forbidden of [
    evidence.firstToken,
    evidence.secondToken,
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
  ]) {
    expect(platformLogs, '中台日志不得包含私钥或业务重置令牌').not.toContain(forbidden)
  }
  expect(platformLogs).not.toContain('PRIVATE KEY')
  expect(platformLogs).not.toContain('Bearer ')
  expect(platformLogs).not.toContain('better-auth.session_token')
}

export async function verifyLogsAndBrowserBoundary(
  ctx: WebFlowContext,
  evidence: ResetEvidence,
): Promise<void> {
  const apiLogs = ctx.apiOutput()
  const forbiddenLogs = [
    initialPassword,
    changedPassword,
    expiredAttemptPassword,
    resetPassword,
    privatePem.trim().split('\n')[1] ?? 'undefined-pem-line',
    adminToken,
    sessionSecret,
    evidence.firstToken,
    evidence.secondToken,
    evidence.secondLink,
  ]
  for (const forbidden of forbiddenLogs) {
    expect(apiLogs, '服务日志不得包含口令、密钥或重置链接').not.toContain(forbidden)
  }
  expect(apiLogs).not.toContain('PRIVATE KEY')
  if (ctx.platformOutput) {
    verifyPlatformLogs(ctx.platformOutput(), evidence)
  }
  expect(ctx.blocked, `浏览器只允许访问 ${ctx.webBase}`).toEqual([])
}

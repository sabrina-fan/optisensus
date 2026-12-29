import assert from 'node:assert/strict'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { assertDeniedPage, loginBrowserAccount } from './support/permissions-web-browser.mts'
import {
  permissionEmails,
  permissionPasswords,
  permissionProjectNames,
  permissionWorkspaceNames,
} from './support/permissions-web-fixtures.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'
import { UI001_VIEWPORTS } from './support/ui-001-catalog.mts'
import { assertPageHealthy } from './support/ui-001-layout-audit.mts'
import {
  auditUi001ViewportsAndThemes,
  loginUi001FirstTime,
  resetUi001Viewport,
  runUi001NavigationScenario,
  runUi001ServiceScenario,
} from './support/ui-001-behavior.mts'

let services: WebServices
let data: WebPermissionData
let navAccount: SessionAccount
let navWorkspaceId: string
let unavailable: { base: string; stop: () => Promise<void> } | undefined

const firstLoginEmail = 'ui-first-login@example.test'
const navEmail = 'ui-nav-owner@example.test'
const navWorkspaceName = '导航测试空间'
const navProjectName = '导航测试项目'
const allPermissionTexts = [
  ...Object.values(permissionWorkspaceNames),
  ...Object.values(permissionProjectNames),
]

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  const created = await permissionApiRequest(services.apiBase, '/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: {
      email: firstLoginEmail,
      name: '合成首次登录用户',
      password: permissionPasswords.initial,
    },
  })
  assert.equal(created.status, 201)
  navAccount = await createSessionAccount(services.apiBase, navEmail, '合成导航用户')
  navWorkspaceId = await createWorkspace(services.apiBase, navEmail, navWorkspaceName)
  await grantEntitlement(services.apiBase, navAccount.cookie, navWorkspaceId, 'ic')
  await grantEntitlement(services.apiBase, navAccount.cookie, navWorkspaceId, 'cy')
  await createProject(services.apiBase, navAccount.cookie, navWorkspaceId, 'ic', navProjectName)
  const started = await startOnFreePort({
    args: [webEntry],
    cwd: webDir,
    env: (port) => ({
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      OPTISENSUS_WEB_HOST: '127.0.0.1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: 'http://127.0.0.1:1',
      OPTISENSUS_PUBLIC_WEB_URL: `http://127.0.0.1:${port}`,
    }),
    health: (port) => `http://127.0.0.1:${port}/api/health`,
    label: 'Web 不可用场景',
  })
  unavailable = {
    base: `http://127.0.0.1:${started.port}`,
    stop: () => started.running.stop(),
  }
})

test.afterAll(async () => {
  await unavailable?.stop().catch(() => undefined)
  await services?.close()
  if (services) expect(services.blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('UI-001 主题跟随系统、切换持久化、刷新不闪与跨页面共用入口', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system')
  await expect(page.getByRole('button', { name: '主题：跟随系统' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Optisensus 创作平台 首页/u })).toBeVisible()

  await page.getByTestId('theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'light')
  await expect(page.getByRole('button', { name: '主题：浅色' })).toBeVisible()
  assert.equal(await page.evaluate(() => localStorage.getItem('optisensus.theme')), 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'light')
  // UI-002 确认稿 598d2f2a 的浅色与深色背景，独立于被测页面的 CSS 变量。
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor),
    'rgb(244, 238, 228)',
  )

  await page.getByTestId('theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'dark')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor),
    'rgb(25, 21, 17)',
  )

  await page.getByTestId('login-email').fill(permissionEmails.multi)
  await page.getByTestId('login-password').fill(permissionPasswords.changed)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await expect(page.getByTestId('workbench-user')).toContainText(permissionEmails.multi)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('button', { name: '主题：深色' })).toBeVisible()
  await expect(page.getByTestId('theme-toggle')).toHaveCount(1)

  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await nav.getByRole('link', { name: /^CY 工作台/u }).click()
  await expect(page).toHaveURL(/\/workbench\/cy\?workspaceId=/u)
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByTestId('theme-toggle')).toHaveCount(1)

  await page.getByTestId('theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('UI-001 响应式审计：登录、会话过期、注册关闭与首次改密', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await resetUi001Viewport(page)
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('login-page')).toBeVisible()
  await auditUi001ViewportsAndThemes(page, '登录页')

  await resetUi001Viewport(page)
  await page.goto(`${services.webBase}/login?reason=session-expired`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('session-expired-notice')).toContainText('会话已过期')
  await auditUi001ViewportsAndThemes(page, '登录页会话过期')

  await resetUi001Viewport(page)
  await page.goto(`${services.webBase}/register`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('register-closed')).toBeVisible()
  await auditUi001ViewportsAndThemes(page, '注册关闭页')

  await resetUi001Viewport(page)
  await loginUi001FirstTime(page, services.webBase, firstLoginEmail, permissionPasswords.initial)
  await expect(page.getByTestId('change-password-page')).toContainText(
    '首次登录必须修改初始密码后才能进入工作台',
  )
  await auditUi001ViewportsAndThemes(page, '首次改密页')
})

test('UI-001 登录表单保持必填、减少动效并在异步提交期间禁用和防重', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  let requests = 0
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/auth/sign-in/email', async (route) => {
    requests += 1
    await gate
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ message: '邮箱或密码错误' }),
    })
  })
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
    await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
    const email = page.getByTestId('login-email')
    const password = page.getByTestId('login-password')
    const submit = page.getByTestId('login-submit')
    await expect(email).toHaveAttribute('required', '')
    await expect(password).toHaveAttribute('required', '')
    await email.fill('duplicate-submit@example.test')
    await password.fill('synthetic-password')
    await submit.evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expect(submit).toBeDisabled()
    await expect(submit).toHaveAttribute('aria-busy', 'true')
    await expect(submit).toHaveText('正在登录…')
    await expect.poll(() => requests).toBe(1)
    await expect(submit).toHaveCSS('transition-duration', '0s')
    release()
    await expect(page.getByTestId('login-error')).toHaveRole('alert')
    await expect(page.getByTestId('login-error')).toHaveText('邮箱或密码错误')
    await expect(submit).toBeEnabled()
    await expect(submit).toHaveText('登录')
    expect(requests).toBe(1)
  } finally {
    release()
  }
})

async function expectKeyboardFocus(control: Locator) {
  await expect(control).toBeFocused()
  await expect(control).not.toHaveCSS('outline-style', 'none')
  await expect(control).not.toHaveCSS('outline-width', '0px')
}

async function auditCreationLinks(page: Page) {
  const row = page.getByTestId('detail-project-item')
  const more = row.locator('details')
  const summary = more.locator('summary')
  const names = ['工程剪辑', '历史与回收', '参考片研究', '原片配稿', '原稿校对', '代码动画']
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const { width, height } of Object.values(UI001_VIEWPORTS)) {
      await page.setViewportSize({ width, height })
      await expect(more.getByRole('link')).toHaveCount(0)
      await row.getByRole('link', { name: '创作工作流' }).press('Tab')
      await expectKeyboardFocus(summary)
      await expect(summary).toHaveText('更多创作')
      await page.keyboard.press('Enter')
      try {
        await expect(more.getByRole('link')).toHaveCount(names.length)
        await more.evaluate((node) => node.scrollIntoView({ block: 'center' }))
        await expect(summary).toBeInViewport({ ratio: 1 })
        await page.screenshot({ path: test.info().outputPath(`creation-${theme}-${width}.png`) })
        await assertPageHealthy(page, `更多创作 / ${theme} / ${width}px`, theme)
        for (const name of names) {
          const link = more.getByRole('link', { name, exact: true })
          await page.keyboard.press('Tab')
          await expectKeyboardFocus(link)
          await expect(link).toBeInViewport({ ratio: 1 })
          await link.click({ trial: true })
        }
      } finally {
        await summary.press('Enter')
        await expect(more.getByRole('link')).toHaveCount(0)
        await page.evaluate(() => window.scrollTo(0, 0))
      }
    }
  }
}

test('UI-001 响应式审计：工作区总览、详情、空状态、无权限与空项目', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)

  await resetUi001Viewport(page)
  await loginBrowserAccount(page, services.webBase, permissionEmails.multi)
  await expect(page.getByTestId('workbench-page')).toBeVisible()
  await auditUi001ViewportsAndThemes(page, '多工作台总览')

  await resetUi001Viewport(page)
  await page.goto(
    `${services.webBase}/workbench/cy?workspaceId=${encodeURIComponent(data.workspaces.multi)}`,
    { waitUntil: 'networkidle' },
  )
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  const projectName = page.getByTestId('detail-project-item').first().locator('span').first()
  await expect(projectName).toHaveText(permissionProjectNames.multiCy)
  expect(await projectName.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(60)
  await auditUi001ViewportsAndThemes(page, '工作台详情')
  await auditCreationLinks(page)

  await resetUi001Viewport(page)
  await loginBrowserAccount(page, services.webBase, permissionEmails.ic)
  await page.goto(`${services.webBase}/workbench/cy`, { waitUntil: 'networkidle' })
  await assertDeniedPage(page, allPermissionTexts)
  await expect(page.getByRole('navigation', { name: '工作台切换与导航' })).toHaveCount(0)
  await auditUi001ViewportsAndThemes(page, '无权限页')

  await resetUi001Viewport(page)
  await loginBrowserAccount(page, services.webBase, permissionEmails.invitee)
  await expect(page.getByTestId('workspace-empty')).toBeVisible()
  await auditUi001ViewportsAndThemes(page, '空工作区总览')

  await resetUi001Viewport(page)
  await loginBrowserAccount(page, services.webBase, navEmail)
  await page.goto(`${services.webBase}/workbench/cy?workspaceId=${encodeURIComponent(navWorkspaceId)}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('detail-project-empty')).toBeVisible()
  await auditUi001ViewportsAndThemes(page, '空项目详情')
})

test('UI-001 响应式审计：工作台错误页不泄露对象且三视口可用', async ({ page }) => {
  assert.ok(unavailable, '不可用 Web 服务尚未启动')
  const blocked: string[] = []
  await blockExternal(page, unavailable.base, blocked)
  await page.context().addCookies([
    {
      name: 'better-auth.session_token',
      value: 'synthetic-invalid-session',
      url: unavailable.base,
    },
  ])
  await page.goto(`${unavailable.base}/workbench`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-unavailable')).toContainText('工作台暂不可用')
  const body = await page.locator('body').innerText()
  for (const text of allPermissionTexts) expect(body).not.toContain(text)
  await expect(page.getByRole('navigation', { name: '工作台切换与导航' })).toHaveCount(0)
  await auditUi001ViewportsAndThemes(page, '工作台不可用错误页')
  expect(blocked).toEqual([])
})

test('UI-001 响应式审计：公共状态预览覆盖 1440/768/390 与浅深主题', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  const kinds = [
    'loading',
    'empty',
    'error',
    'forbidden',
    'session-expired',
    'offline-recovery',
    'in-progress',
  ] as const
  for (const kind of kinds) {
    await resetUi001Viewport(page)
    await page.goto(`${services.webBase}/ui-states?state=${kind}`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId(`state-${kind}`)).toBeVisible()
    await auditUi001ViewportsAndThemes(page, `公共状态 ${kind}`)
  }
})

test('UI-001 按权限导航、直达未授权不泄露与移动端键盘菜单', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await runUi001NavigationScenario(page, {
    webBase: services.webBase,
    apiBase: services.apiBase,
    data,
    navigation: {
      email: navEmail,
      workspaceId: navWorkspaceId,
      workspaceName: navWorkspaceName,
      projectName: navProjectName,
      account: navAccount,
    },
    allPermissionTexts,
  })
})

test('UI-001 服务检查加载、不可用、重试恢复、离线恢复、会话过期与任务语义', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await runUi001ServiceScenario(page, services.webBase)
  expect(blocked).toEqual([])
})

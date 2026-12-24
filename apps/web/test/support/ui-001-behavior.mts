import { expect, type Page } from '@playwright/test'
import { grantEntitlement, revokeEntitlement, type SessionAccount } from './permissions-web-api.mts'
import { assertDeniedPage, loginBrowserAccount } from './permissions-web-browser.mts'
import { permissionEmails } from './permissions-web-fixtures.mts'
import type { WebPermissionData } from './permissions-web-setup.mts'
import {
  UI001_READY_REPLY,
  UI001_READY_TRACE,
  UI001_UNAVAILABLE_REPLY,
  type StatusReply,
} from './ui-001-status.mts'
import { UI001_VIEWPORTS, type BaselineTheme } from './ui-001-catalog.mts'
import { assertPageHealthy } from './ui-001-layout-audit.mts'

export type Ui001NavigationFixture = {
  email: string
  workspaceId: string
  workspaceName: string
  projectName: string
  account: SessionAccount
}

export type Ui001BehaviorContext = {
  webBase: string
  apiBase: string
  data: WebPermissionData
  navigation: Ui001NavigationFixture
  allPermissionTexts: readonly string[]
}

export async function resetUi001Viewport(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1180, height: 760 })
  await page.emulateMedia({ colorScheme: 'light' })
}

export async function auditUi001ViewportsAndThemes(page: Page, label: string): Promise<void> {
  for (const theme of ['light', 'dark'] as const satisfies readonly BaselineTheme[]) {
    await page.emulateMedia({ colorScheme: theme })
    for (const viewport of Object.values(UI001_VIEWPORTS)) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.waitForFunction((expected) => document.documentElement.dataset.theme === expected, theme)
      await assertPageHealthy(page, `${label} / ${theme} / ${viewport.width}px`, theme)
    }
  }
}

export async function loginUi001FirstTime(
  page: Page,
  webBase: string,
  email: string,
  password: string,
): Promise<void> {
  await page.context().clearCookies()
  await page.goto(`${webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/change-password$/u)
  await expect(page.getByTestId('change-password-email')).toContainText(email)
}

async function checkAuthorizedNavigation(page: Page, context: Ui001BehaviorContext): Promise<void> {
  await resetUi001Viewport(page)
  await loginBrowserAccount(page, context.webBase, permissionEmails.ic)
  const icNav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await expect(icNav).toBeVisible()
  await expect(icNav.locator('a[data-nav-workbench]')).toHaveCount(1)
  await expect(icNav.locator('a[data-nav-workbench]')).toContainText('IC 工作台')
  await expect(icNav.getByRole('link', { name: '工作空间总览' })).toHaveAttribute('aria-current', 'page')
  await expect(icNav.getByRole('link', { name: /CY|JM/u })).toHaveCount(0)

  await page.goto(
    `${context.webBase}/workbench/cy?workspaceId=${encodeURIComponent(context.data.workspaces.ic)}`,
    { waitUntil: 'networkidle' },
  )
  await assertDeniedPage(page, context.allPermissionTexts)
  await expect(page.getByRole('navigation', { name: '工作台切换与导航' })).toHaveCount(0)

  await resetUi001Viewport(page)
  await loginBrowserAccount(page, context.webBase, permissionEmails.multi)
  const multiNav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await expect(multiNav.locator('a[data-nav-workbench]')).toHaveCount(3)
  for (const label of ['IC 工作台', 'CY 工作台', 'JM 工作台']) {
    await expect(multiNav.getByRole('link', { name: new RegExp(`^${label}`, 'u') })).toBeVisible()
  }
  await multiNav.getByRole('link', { name: /^CY 工作台/u }).click()
  await expect(page).toHaveURL(
    new RegExp(`/workbench/cy\\?workspaceId=${encodeURIComponent(context.data.workspaces.multi)}$`, 'u'),
  )
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  const detailNav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await expect(detailNav.getByRole('link', { name: /^CY 工作台/u })).toHaveAttribute('aria-current', 'page')
  await expect(detailNav.getByRole('link', { name: /^IC 工作台/u })).not.toHaveAttribute(
    'aria-current',
    'page',
  )
  await detailNav.getByRole('link', { name: '工作空间总览' }).click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await expect(
    page.getByRole('navigation', { name: '工作台切换与导航' }).getByRole('link', { name: '工作空间总览' }),
  ).toHaveAttribute('aria-current', 'page')
}

async function checkDynamicEntitlements(page: Page, context: Ui001BehaviorContext): Promise<void> {
  const { navigation } = context
  await resetUi001Viewport(page)
  await loginBrowserAccount(page, context.webBase, navigation.email)
  const fixtureNav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await expect(fixtureNav.locator('a[data-nav-workbench]')).toHaveCount(2)
  await page.goto(
    `${context.webBase}/workbench/jm?workspaceId=${encodeURIComponent(navigation.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  await assertDeniedPage(page, [navigation.workspaceName, navigation.projectName])
  await grantEntitlement(context.apiBase, navigation.account.cookie, navigation.workspaceId, 'jm')
  await page.goto(`${context.webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(
    page.getByRole('navigation', { name: '工作台切换与导航' }).locator('a[data-nav-workbench]'),
  ).toHaveCount(3)
  await page
    .getByRole('navigation', { name: '工作台切换与导航' })
    .getByRole('link', { name: /^JM 工作台/u })
    .click()
  await expect(page).toHaveURL(
    new RegExp(`/workbench/jm\\?workspaceId=${encodeURIComponent(navigation.workspaceId)}$`, 'u'),
  )
  await expect(page.getByTestId('detail-project-empty')).toBeVisible()
  await revokeEntitlement(context.apiBase, navigation.account.cookie, navigation.workspaceId, 'jm')
  await page.goto(`${context.webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(
    page.getByRole('navigation', { name: '工作台切换与导航' }).locator('a[data-nav-workbench]'),
  ).toHaveCount(2)
  await page.goto(
    `${context.webBase}/workbench/jm?workspaceId=${encodeURIComponent(navigation.workspaceId)}`,
    { waitUntil: 'networkidle' },
  )
  await assertDeniedPage(page, [navigation.workspaceName, navigation.projectName])
}

async function checkMobileNavigationKeyboard(page: Page, context: Ui001BehaviorContext): Promise<void> {
  await resetUi001Viewport(page)
  await loginBrowserAccount(page, context.webBase, permissionEmails.multi)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${context.webBase}/workbench`, { waitUntil: 'networkidle' })
  const toggle = page.getByTestId('nav-toggle')
  const mobileNav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await expect(toggle).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(mobileNav).toBeHidden()
  await page.evaluate(() => {
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
    window.scrollTo(0, 0)
  })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(toggle).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(mobileNav).toBeVisible()
  await expect(mobileNav.getByRole('link', { name: '工作空间总览' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toBeFocused()
  await expect(mobileNav).toBeHidden()
  await toggle.click()
  await expect(mobileNav).toBeVisible()
  await mobileNav.getByRole('link', { name: /^CY 工作台/u }).click()
  await expect(page).toHaveURL(
    new RegExp(`/workbench/cy\\?workspaceId=${encodeURIComponent(context.data.workspaces.multi)}$`, 'u'),
  )
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
}

export async function runUi001NavigationScenario(page: Page, context: Ui001BehaviorContext): Promise<void> {
  await checkAuthorizedNavigation(page, context)
  await checkDynamicEntitlements(page, context)
  await checkMobileNavigationKeyboard(page, context)
}

type StatusMock = {
  useReady: () => void
  useUnavailable: () => void
  blockNext: () => void
  release: () => void
}

async function mockStatusRoute(page: Page): Promise<StatusMock> {
  let reply: StatusReply = UI001_READY_REPLY
  let gate: Promise<void> | undefined
  let releaseGate: (() => void) | undefined
  await page.route('**/api/status', async (route) => {
    if (gate) await gate
    await route.fulfill(reply)
  })
  return {
    useReady: () => {
      reply = UI001_READY_REPLY
    },
    useUnavailable: () => {
      reply = UI001_UNAVAILABLE_REPLY
    },
    blockNext: () => {
      gate = new Promise<void>((resolve) => {
        releaseGate = resolve
      })
    },
    release: () => {
      releaseGate?.()
      gate = undefined
    },
  }
}

async function checkServiceLoadingAndReady(page: Page, webBase: string, mock: StatusMock): Promise<void> {
  mock.blockNext()
  await page.goto(`${webBase}/`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'loading')
  await expect(page.getByTestId('retry-button')).toBeDisabled()
  await expect(page.locator('.status-spinner')).toBeVisible()
  await auditUi001ViewportsAndThemes(page, '服务检查加载中')
  mock.release()
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('retry-button')).toBeEnabled()
  await expect(page.getByTestId('trace-id')).toHaveText(UI001_READY_TRACE)
  await expect(page.getByTestId('error-code')).toHaveCount(0)
  await auditUi001ViewportsAndThemes(page, '服务检查就绪')
}

async function checkUnavailableAndRecovery(page: Page, mock: StatusMock): Promise<void> {
  await resetUi001Viewport(page)
  mock.useUnavailable()
  await page.getByTestId('retry-button').click()
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'unavailable', {
    timeout: 15000,
  })
  await expect(page.getByTestId('service-status')).toHaveText('中台服务不可用')
  await expect(page.getByTestId('service-message')).toHaveText('中台服务不可用，请稍后重试')
  await expect(page.getByTestId('error-code')).toHaveText('PLATFORM_UNAVAILABLE')
  await expect(page.getByTestId('retry-button')).toBeEnabled()
  await auditUi001ViewportsAndThemes(page, '服务检查不可用')

  await resetUi001Viewport(page)
  mock.useReady()
  await page.getByTestId('retry-button').click()
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'ready', {
    timeout: 15000,
  })
  await expect(page.getByTestId('service-message')).toHaveText('中台就绪，执行进程可用。')
  await expect(page.getByTestId('trace-id')).toHaveText(UI001_READY_TRACE)
  await expect(page.getByTestId('retry-button')).toBeEnabled()
}

async function checkOfflineRecoveryAndSessionNotice(page: Page, webBase: string): Promise<void> {
  await resetUi001Viewport(page)
  await page.context().setOffline(true)
  const banner = page.getByTestId('offline-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toHaveAttribute('data-state', 'offline')
  await expect(banner).toContainText('网络已断开')
  await page.context().setOffline(false)
  await expect(banner).toHaveAttribute('data-state', 'restored')
  await expect(banner).toContainText('网络已恢复')
  await page.getByTestId('offline-banner-dismiss').click()
  await expect(banner).toHaveCount(0)
  await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'ready')

  await page.goto(`${webBase}/login?reason=session-expired`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('session-expired-notice')).toBeVisible()
  await expect(page.getByRole('heading', { name: '会话已过期', level: 2 })).toBeVisible()
  await expect(page.getByTestId('login-email')).toBeVisible()
}

async function checkUiStateSemantics(page: Page, webBase: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${webBase}/ui-states?state=loading`, { waitUntil: 'networkidle' })
  const loadingState = page.getByTestId('state-loading')
  await expect(loadingState).toBeVisible()
  await expect(loadingState).toHaveAttribute('role', 'status')
  await expect(loadingState).toHaveAttribute('aria-busy', 'true')
  const animationName = await page
    .getByTestId('state-spinner')
    .evaluate((element) => getComputedStyle(element).animationName)
  expect(animationName).toBe('none')

  await page.goto(`${webBase}/ui-states?state=error`, { waitUntil: 'networkidle' })
  const errorState = page.getByTestId('state-error')
  await expect(errorState).toHaveAttribute('role', 'alert')
  await expect(errorState).toContainText('加载失败')
  await page.goto(`${webBase}/ui-states?state=in-progress`, { waitUntil: 'networkidle' })
  const progress = page.getByRole('progressbar', { name: '任务进度' })
  await expect(progress).toHaveAttribute('aria-valuenow', '2')
  await expect(progress).toHaveAttribute('aria-valuemax', '5')
  await expect(page.getByTestId('state-in-progress')).toHaveAttribute('role', 'status')
  await page.goto(`${webBase}/ui-states?state=offline-recovery`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('state-offline-recovery')).toHaveAttribute('role', 'status')
  await expect(page.getByRole('link', { name: '重新加载' })).toBeVisible()
}

export async function runUi001ServiceScenario(page: Page, webBase: string): Promise<void> {
  const mock = await mockStatusRoute(page)
  await checkServiceLoadingAndReady(page, webBase, mock)
  await checkUnavailableAndRecovery(page, mock)
  await checkOfflineRecoveryAndSessionNotice(page, webBase)
  await checkUiStateSemantics(page, webBase)
}

import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'

const evidenceDir = resolve(root, '.cache/shell-session-1229')
const accountName = '终端账号身份核对超长姓名用于验证标题栏布局与完整展示'
const accountEmail = 'long.account.identity.for.shell.verification.20261229@example.test'

let services: WebServices
let owner: SessionAccount
let other: SessionAccount

test.use({ actionTimeout: 10000, reducedMotion: 'reduce', serviceWorkers: 'block' })

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true })
  services = await startWebServices()
  owner = await createSessionAccount(services.apiBase, accountEmail, accountName)
  other = await createSessionAccount(
    services.apiBase,
    'shell-identity-switch-account@example.test',
    '切换后的当前账号',
  )
})

test.afterAll(async () => {
  await services?.close()
})

test.beforeEach(async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
})

test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

function watchSessionRequests(page: Page) {
  let count = 0
  const listener = (request: { url(): string; method(): string }) => {
    const url = new URL(request.url())
    if (url.origin === services.webBase && url.pathname === '/api/workbench' && request.method() === 'GET') {
      count += 1
    }
  }
  page.on('request', listener)
  return {
    count: () => count,
    stop: () => page.off('request', listener),
  }
}

async function seedOwner() {
  const suffix = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
  const workspaceId = await createWorkspace(services.apiBase, owner.email, '壳层身份' + suffix)
  await grantEntitlement(services.apiBase, owner.cookie, workspaceId, 'jm')
  const project = await createProject(
    services.apiBase,
    owner.cookie,
    workspaceId,
    'jm',
    '身份核对项目' + suffix,
  )
  return { workspaceId, projectId: project.id }
}

function ownerLabel() {
  return `当前登录账号：${accountName}，${accountEmail}`
}

async function expectIdentity(page: Page, label = ownerLabel()) {
  const chip = page.locator('.os-user')
  await expect(chip).toHaveCount(1)
  await expect(chip).toBeVisible()
  await expect(chip).toHaveAttribute('aria-label', label)
  await expect(chip).toHaveAttribute('role', 'button')
  await expect(chip).toHaveAttribute('tabindex', '0')
  await expect(chip).not.toHaveAttribute('title', /.+/u)
}

async function openIdentity(page: Page) {
  const chip = page.locator('.os-user')
  await chip.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByTestId('workbench-account-details')
  await expect(dialog).toBeVisible()
  await expect(chip).toHaveAttribute('aria-expanded', 'true')
  return dialog
}

async function topbarGeometry(page: Page) {
  return page.evaluate(() => {
    const chip = document.querySelector<HTMLElement>('.os-user')
    const topbar = document.querySelector<HTMLElement>('.os-topbar')
    if (!chip || !topbar) return { missing: true }
    const chipRect = chip.getBoundingClientRect()
    const topbarRect = topbar.getBoundingClientRect()
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>(
        'a.os-brand, .os-topbar [data-testid="nav-toggle"], .os-nav a, .os-nav select, .os-nav button, .os-theme-toggle, [data-testid="sign-out-button"]',
      ),
    )
    const visible = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return false
      if (getComputedStyle(element).display === 'none') return false
      const dialog = element.closest('dialog')
      if (dialog && !dialog.open) return false
      return true
    }
    const overlaps = controls
      .filter(visible)
      .filter((element) => {
        const rect = element.getBoundingClientRect()
        return (
          rect.left < chipRect.right - 0.5 &&
          rect.right > chipRect.left + 0.5 &&
          rect.top < chipRect.bottom - 0.5 &&
          rect.bottom > chipRect.top + 0.5
        )
      })
      .map((element) => element.getAttribute('data-testid') || element.className || element.textContent || '')
    return {
      missing: false,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      topbarOverflow: topbar.scrollWidth - topbar.clientWidth,
      chipInsideViewport: chipRect.left >= 0 && chipRect.right <= window.innerWidth,
      chipInsideTopbar: chipRect.top >= topbarRect.top - 0.5 && chipRect.bottom <= topbarRect.bottom + 0.5,
      overlaps,
    }
  })
}

async function popoverGeometry(page: Page) {
  return page.evaluate(() => {
    const topbar = document.querySelector<HTMLElement>('.os-topbar')
    const popover = document.querySelector<HTMLElement>('[data-testid="workbench-account-details"]')
    if (!topbar || !popover) return { missing: true }
    const topbarRect = topbar.getBoundingClientRect()
    const popoverRect = popover.getBoundingClientRect()
    return {
      missing: false,
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      belowTopbar: popoverRect.top >= topbarRect.bottom - 0.5,
      insideViewport:
        popoverRect.left >= 0 &&
        popoverRect.right <= window.innerWidth &&
        popoverRect.bottom <= window.innerHeight,
    }
  })
}

async function focusChipByKeyboard(page: Page) {
  for (let index = 0; index < 60; index += 1) {
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => document.activeElement?.classList.contains('os-user') === true)
    if (focused) return
  }
  throw new Error('键盘 Tab 路径未到达账号身份')
}

type ResponsiveRoute = { name: string; path: string; marker: string }

async function auditResponsiveState(
  page: Page,
  route: ResponsiveRoute,
  width: 390 | 820 | 1440,
  colorScheme: 'light' | 'dark',
) {
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
  await expectIdentity(page)
  await expect.poll(async () => (await topbarGeometry(page)).pageOverflow).toBe(0)
  expect(await topbarGeometry(page)).toMatchObject({
    missing: false,
    topbarOverflow: 0,
    chipInsideViewport: true,
    chipInsideTopbar: true,
    overlaps: [],
  })
  const dialog = await openIdentity(page)
  await expect(page.getByTestId('workbench-account-name')).toHaveText(accountName)
  await expect(page.getByTestId('workbench-account-email')).toHaveText(accountEmail)
  await expect.poll(async () => (await popoverGeometry(page)).pageOverflow).toBe(0)
  expect(await popoverGeometry(page)).toMatchObject({
    missing: false,
    belowTopbar: true,
    insideViewport: true,
  })
  await page.screenshot({
    path: resolve(evidenceDir, `final-${route.name}-${width}-${colorScheme}.png`),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.locator('.os-user').focus()
  await expect(page.locator('.os-user')).toHaveAttribute('aria-expanded', 'false')
}

async function auditResponsiveRoute(page: Page, route: ResponsiveRoute) {
  await page.goto(services.webBase + route.path, { waitUntil: 'networkidle' })
  await expect(page.getByTestId(route.marker)).toBeVisible()
  await expectIdentity(page)
  await expect(page.getByText(/Failed to execute/u)).toHaveCount(0)
  for (const width of [390, 820, 1440] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await auditResponsiveState(page, route, width, colorScheme)
    }
  }
}

test('正式工作台共享顶栏显示同一账号，且不增加每页初始会话请求', async ({ page }) => {
  const { workspaceId, projectId } = await seedOwner()
  await login(page, services.webBase, owner.cookie)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

  const routes: { name: string; path: string; marker: string; initial?: number }[] = [
    { name: 'overview', path: '/workbench', marker: 'workbench-page', initial: 0 },
    {
      name: 'narration',
      path: `/workbench/jm/projects/${projectId}/narration?workspaceId=${workspaceId}`,
      marker: 'narration-page',
      initial: 2,
    },
    {
      name: 'admin',
      path: `/workbench/admin?workspaceId=${workspaceId}&workbench=jm`,
      marker: 'admin-console-page',
      initial: 0,
    },
    {
      name: 'settings',
      path: `/workbench/settings/models?workspaceId=${workspaceId}&workbench=jm`,
      marker: 'model-settings-page',
      initial: 0,
    },
    {
      name: 'detail',
      path: `/workbench/jm?workspaceId=${workspaceId}`,
      marker: 'workbench-detail',
    },
  ]
  const metrics: Record<string, { initial: number; focus: number; chipCount: number }> = {}

  for (const route of routes) {
    const requests = watchSessionRequests(page)
    await page.goto(services.webBase + route.path, { waitUntil: 'networkidle' })
    await expect(page.getByTestId(route.marker)).toBeVisible()
    await expectIdentity(page)
    await expect(page.getByText(/Failed to execute/u)).toHaveCount(0)
    const initial = requests.count()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.poll(() => requests.count(), { timeout: 5000 }).toBeGreaterThan(initial)
    await expect(page.getByText(/Failed to execute/u)).toHaveCount(0)
    const focus = requests.count() - initial
    requests.stop()
    const chipCount = await page.locator('.os-user').count()
    metrics[route.name] = { initial, focus, chipCount }
    if (route.initial !== undefined) expect(initial).toBeLessThanOrEqual(route.initial)
  }

  await writeFile(
    resolve(evidenceDir, 'after-fix-requests.json'),
    JSON.stringify({ routes: metrics }, null, 2),
  )
  expect(metrics.admin?.focus).toBe(1)
  expect(metrics.settings?.focus).toBe(1)
  expect(metrics.overview?.focus).toBe(1)
  expect(metrics.narration?.focus).toBe(1)
})

test('长姓名和邮箱在 390/820/1440 与双主题下不遮挡顶栏并可完整核对', async ({ page }) => {
  const { workspaceId, projectId } = await seedOwner()
  await login(page, services.webBase, owner.cookie)
  const routes: ResponsiveRoute[] = [
    { name: 'overview', path: '/workbench', marker: 'workbench-page' },
    {
      name: 'narration',
      path: `/workbench/jm/projects/${projectId}/narration?workspaceId=${workspaceId}`,
      marker: 'narration-page',
    },
    {
      name: 'admin',
      path: `/workbench/admin?workspaceId=${workspaceId}&workbench=jm`,
      marker: 'admin-console-page',
    },
    {
      name: 'settings',
      path: `/workbench/settings/models?workspaceId=${workspaceId}&workbench=jm`,
      marker: 'model-settings-page',
    },
  ]

  for (const route of routes) await auditResponsiveRoute(page, route)
})

test('键盘可从顶栏进入完整账号详情，Escape 与离开后关闭，并可继续到主题和退出', async ({ page }) => {
  const { workspaceId } = await seedOwner()
  await login(page, services.webBase, owner.cookie)
  const path = `/workbench/admin?workspaceId=${workspaceId}&workbench=jm`

  for (const [width, colorScheme] of [
    [390, 'dark'],
    [820, 'light'],
    [1440, 'dark'],
  ] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.goto(services.webBase + path, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('admin-console-page')).toBeVisible()
    await expectIdentity(page)

    await focusChipByKeyboard(page)
    const chip = page.locator('.os-user')
    await expect(chip).toBeFocused()
    await page.keyboard.press('Enter')
    const dialog = page.getByTestId('workbench-account-details')
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('workbench-account-name')).toHaveText(accountName)
    await expect(page.getByTestId('workbench-account-email')).toHaveText(accountEmail)
    await page.screenshot({
      path: resolve(evidenceDir, `keyboard-${width}-${colorScheme}.png`),
      animations: 'disabled',
    })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(chip).toBeFocused()
    await expect(chip).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Space')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('theme-toggle')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('sign-out-button')).toBeFocused()
  }
})

test('切号、会话失效与撤权后清除旧账号身份', async ({ page }) => {
  await seedOwner()
  await login(page, services.webBase, owner.cookie)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto(services.webBase + '/workbench', { waitUntil: 'networkidle' })
  await expectIdentity(page)

  await page.context().clearCookies()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.os-user')).toHaveCount(0)
  await expect(page.getByTestId('workbench-account-details')).toHaveCount(0)
  await page.screenshot({
    path: resolve(evidenceDir, 'session-invalid-no-identity.png'),
    animations: 'disabled',
  })

  await login(page, services.webBase, other.cookie)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expectIdentity(page, '当前登录账号：切换后的当前账号，shell-identity-switch-account@example.test')
  await expect(page.locator('.os-user')).not.toContainText(accountName)
  const dialog = await openIdentity(page)
  await expect(page.getByTestId('workbench-account-name')).toHaveText('切换后的当前账号')
  await expect(page.getByTestId('workbench-account-email')).toHaveText(
    'shell-identity-switch-account@example.test',
  )
  await page.screenshot({
    path: resolve(evidenceDir, 'switched-account-identity.png'),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  const revoked = await seedOwner()
  await page.context().clearCookies()
  await login(page, services.webBase, owner.cookie)
  await page.goto(services.webBase + `/workbench/jm?workspaceId=${revoked.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  await expectIdentity(page)
  await revokeEntitlement(services.apiBase, owner.cookie, revoked.workspaceId, 'jm')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByTestId('workbench-access-denied')).toBeVisible({ timeout: 5000 })
  await expect(page.locator('.os-user')).toHaveCount(0)
  await expect(page.getByTestId('workbench-account-details')).toHaveCount(0)
  await page.screenshot({
    path: resolve(evidenceDir, 'revoked-access-no-identity.png'),
    animations: 'disabled',
  })
})

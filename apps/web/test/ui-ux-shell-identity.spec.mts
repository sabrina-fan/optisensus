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
const otherName = '切换后的当前账号'
const otherEmail = 'shell-identity-switch-account@example.test'
const ownerLabel = `当前登录账号：${accountName}，${accountEmail}`
const otherLabel = `当前登录账号：${otherName}，${otherEmail}`

let services: WebServices
let owner: SessionAccount
let other: SessionAccount

test.use({ actionTimeout: 10000, reducedMotion: 'reduce', serviceWorkers: 'block' })

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true })
  services = await startWebServices()
  owner = await createSessionAccount(services.apiBase, accountEmail, accountName)
  other = await createSessionAccount(services.apiBase, otherEmail, otherName)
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

async function capture(page: Page, name: string) {
  await page.screenshot({ path: resolve(evidenceDir, name), animations: 'disabled' })
}

function watchSessionRequests(page: Page) {
  let count = 0
  const listener = (request: { url(): string; method(): string }) => {
    const url = new URL(request.url())
    if (url.origin === services.webBase && url.pathname === '/api/workbench' && request.method() === 'GET')
      count += 1
  }
  page.on('request', listener)
  return { count: () => count, stop: () => page.off('request', listener) }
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

async function expectIdentity(page: Page, label = ownerLabel) {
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
      if (rect.width === 0 || rect.height === 0 || getComputedStyle(element).display === 'none') return false
      return element.closest('dialog')?.open !== false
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
    if (await page.evaluate(() => document.activeElement?.classList.contains('os-user'))) return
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
  await expect
    .poll(() => topbarGeometry(page))
    .toMatchObject({
      missing: false,
      pageOverflow: 0,
      topbarOverflow: 0,
      chipInsideViewport: true,
      chipInsideTopbar: true,
      overlaps: [],
    })
  const dialog = await openIdentity(page)
  await expect(page.getByTestId('workbench-account-name')).toHaveText(accountName)
  await expect(page.getByTestId('workbench-account-email')).toHaveText(accountEmail)
  await expect
    .poll(() => popoverGeometry(page))
    .toMatchObject({
      missing: false,
      pageOverflow: 0,
      belowTopbar: true,
      insideViewport: true,
    })
  await capture(page, `final-${route.name}-${width}-${colorScheme}.png`)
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

function formalRoutes(workspaceId: string, projectId: string): ResponsiveRoute[] {
  const query = `workspaceId=${workspaceId}&workbench=jm`
  const narration = `/workbench/jm/projects/${projectId}/narration?${query}`
  return [
    { name: 'overview', path: '/workbench', marker: 'workbench-page' },
    { name: 'narration', path: narration, marker: 'narration-page' },
    { name: 'admin', path: `/workbench/admin?${query}`, marker: 'admin-console-page' },
    { name: 'settings', path: `/workbench/settings/models?${query}`, marker: 'model-settings-page' },
  ]
}

type RaceResponse = { id: string; status: number; body: unknown }
type RaceBridge = {
  queue: (items: RaceResponse[]) => void
  release: (id: string) => void
  parsed: () => string
}
type RaceWindow = Window & { __sessionRace?: RaceBridge }

async function installSessionRace(page: Page) {
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window)
    const queue: RaceResponse[] = []
    const releases = new Map<string, () => void>()
    let parsed = ''
    window.fetch = (input, init) => {
      const raw = input instanceof Request ? input.url : String(input)
      const url = new URL(raw, window.location.origin)
      if (queue.length === 0 || url.origin !== window.location.origin || url.pathname !== '/api/workbench')
        return nativeFetch(input, init)
      const item = queue.shift()!
      const body = new Promise<unknown>((resolve) => releases.set(item.id, () => resolve(item.body)))
      const view: Response = {
        ok: item.status >= 200 && item.status < 300,
        status: item.status,
        clone: () => view,
        json: () =>
          body.then((value) => {
            parsed = item.id
            return value
          }),
      } as unknown as Response
      return Promise.resolve(view)
    }
    ;(window as unknown as RaceWindow).__sessionRace = {
      queue: (items) => queue.push(...items),
      release: (id) => {
        releases.get(id)?.()
        releases.delete(id)
      },
      parsed: () => parsed,
    }
  })
}

async function queueRace(page: Page, items: RaceResponse[]) {
  await page.evaluate((pending) => (window as unknown as RaceWindow).__sessionRace?.queue(pending), items)
}

async function startRaceFetch(page: Page) {
  return page.evaluate(async () => (await window.fetch('/api/workbench')).status)
}

async function releaseRace(page: Page, id: string) {
  await page.evaluate((target) => (window as unknown as RaceWindow).__sessionRace?.release(target), id)
  await expect
    .poll(() => page.evaluate(() => (window as unknown as RaceWindow).__sessionRace?.parsed()))
    .toBe(id)
}

test('正式工作台共享顶栏显示同一账号，且不增加每页初始会话请求', async ({ page }) => {
  const { workspaceId, projectId } = await seedOwner()
  await login(page, services.webBase, owner.cookie)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

  const routes: ResponsiveRoute[] = [
    ...formalRoutes(workspaceId, projectId),
    { name: 'detail', path: `/workbench/jm?workspaceId=${workspaceId}`, marker: 'workbench-detail' },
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
    if (route.name !== 'detail') expect(initial).toBeLessThanOrEqual(route.name === 'narration' ? 2 : 0)
  }

  await writeFile(
    resolve(evidenceDir, 'after-fix-requests.json'),
    JSON.stringify({ routes: metrics }, null, 2),
  )
  for (const route of ['overview', 'admin', 'settings', 'narration']) expect(metrics[route]?.focus).toBe(1)
})

test('长姓名和邮箱在 390/820/1440 与双主题下不遮挡顶栏并可完整核对', async ({ page }) => {
  const { workspaceId, projectId } = await seedOwner()
  await login(page, services.webBase, owner.cookie)
  for (const route of formalRoutes(workspaceId, projectId)) await auditResponsiveRoute(page, route)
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
    await capture(page, `keyboard-${width}-${colorScheme}.png`)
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
  await capture(page, 'session-invalid-no-identity.png')

  await login(page, services.webBase, other.cookie)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expectIdentity(page, otherLabel)
  await expect(page.locator('.os-user')).not.toContainText(accountName)
  const dialog = await openIdentity(page)
  await expect(page.getByTestId('workbench-account-name')).toHaveText(otherName)
  await expect(page.getByTestId('workbench-account-email')).toHaveText(otherEmail)
  await capture(page, 'switched-account-identity.png')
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
  await capture(page, 'revoked-access-no-identity.png')
})

test('迟到会话响应不得覆盖较新的切号或失效结果', async ({ page }) => {
  await installSessionRace(page)
  await login(page, services.webBase, owner.cookie)
  await page.goto(services.webBase + '/workbench', { waitUntil: 'networkidle' })
  await expectIdentity(page)
  const ownerBody = { status: 'ok', user: { id: owner.userId, name: accountName, email: accountEmail } }
  const otherBody = { status: 'ok', user: { id: other.userId, name: otherName, email: otherEmail } }

  await queueRace(page, [
    { id: 'slow-owner', status: 200, body: ownerBody },
    { id: 'fast-other', status: 200, body: otherBody },
  ])
  await startRaceFetch(page)
  expect(await startRaceFetch(page)).toBe(200)
  await releaseRace(page, 'fast-other')
  await expectIdentity(page, otherLabel)
  await releaseRace(page, 'slow-owner')
  await expectIdentity(page, otherLabel)

  await queueRace(page, [
    { id: 'slow-other', status: 200, body: otherBody },
    { id: 'fast-expired', status: 401, body: {} },
  ])
  await startRaceFetch(page)
  expect(await startRaceFetch(page)).toBe(401)
  await expect(page.locator('.os-user')).toHaveCount(0)
  await releaseRace(page, 'slow-other')
  await expect(page.locator('.os-user')).toHaveCount(0)
})

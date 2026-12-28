import assert from 'node:assert/strict'
import { expect, test, type Page } from '@playwright/test'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { permissionEmails, permissionPasswords } from './support/permissions-web-fixtures.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'
import { UI001_READY_REPLY, UI001_UNAVAILABLE_REPLY, type StatusReply } from './support/ui-001-status.mts'
import {
  captureUi001Baseline,
  prepareBaselineView,
  prepareUi001BaselineRun,
  type VisualScenario,
} from './support/ui-001-visual.mts'
import { UI001_VIEWPORTS, type BaselineTheme, type BaselineViewportName } from './support/ui-001-catalog.mts'

type Combo = { viewport: BaselineViewportName; theme: BaselineTheme }

const FULL: readonly Combo[] = [
  { viewport: 'desktop', theme: 'light' },
  { viewport: 'desktop', theme: 'dark' },
  { viewport: 'narrow', theme: 'light' },
  { viewport: 'narrow', theme: 'dark' },
]
const DUAL: readonly Combo[] = [
  { viewport: 'desktop', theme: 'light' },
  { viewport: 'narrow', theme: 'dark' },
]
const TABLET: readonly Combo[] = [
  { viewport: 'tablet', theme: 'light' },
  { viewport: 'tablet', theme: 'dark' },
]

let services: WebServices
let data: WebPermissionData
let unavailable: { base: string; stop: () => Promise<void> } | undefined

const firstLoginEmail = 'ui-visual-first-login@example.test'

function scenario(page: string, pageLabel: string, state: string, combo: Combo): VisualScenario {
  return {
    scenarioId: `${page}-${state}-${combo.theme}-${combo.viewport}`,
    page,
    pageLabel,
    state,
    theme: combo.theme,
    viewport: UI001_VIEWPORTS[combo.viewport],
  }
}

async function readyOverview(page: Page) {
  await expect(page.getByTestId('workbench-page')).toBeVisible()
  await expect(page.getByText('暂无画布', { exact: true })).toBeVisible()
  const projects = page.getByTestId('project-list')
  await expect(projects).toHaveCount(3)
  for (const list of await projects.all()) {
    await list.scrollIntoViewIfNeeded()
    await expect(list.getByText('暂无成品图', { exact: true })).toBeVisible()
    await expect(list.locator('time')).toHaveText('2026-12-24')
  }
  await page.evaluate(() => window.scrollTo(0, 0))
}

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  const ids = Object.values(data.projects).map(({ id }) => id)
  assert.equal(await services.setProjectDates(ids, new Date('2026-12-24T00:00:00Z')), 6)
  const created = await permissionApiRequest(services.apiBase, '/v1/admin/users', {
    method: 'POST',
    admin: true,
    body: {
      email: firstLoginEmail,
      name: '合成视觉首次登录用户',
      password: permissionPasswords.initial,
    },
  })
  assert.equal(created.status, 201)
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
    label: 'Web 视觉不可用场景',
  })
  unavailable = {
    base: `http://127.0.0.1:${started.port}`,
    stop: () => started.running.stop(),
  }
  await prepareUi001BaselineRun()
})

test.afterAll(async () => {
  await unavailable?.stop().catch(() => undefined)
  await services?.close()
  if (services) expect(services.blocked, '浏览器只应访问本机 Web 服务').toEqual([])
})

test('UI-001 视觉基线：登录、会话过期与首次改密', async ({ page }, testInfo) => {
  await blockExternal(page, services.webBase, services.blocked)
  for (const combo of FULL) {
    const current = scenario('login', '登录页', 'default', combo)
    await prepareBaselineView(page, current)
    await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('login-page')).toBeVisible()
    await captureUi001Baseline(page, testInfo, current)
  }
  for (const combo of DUAL) {
    const current = scenario('login', '登录页', 'session-expired', combo)
    await prepareBaselineView(page, current)
    await page.goto(`${services.webBase}/login?reason=session-expired`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('session-expired-notice')).toBeVisible()
    await captureUi001Baseline(page, testInfo, current)
  }
  const first = scenario('change-password', '首次改密页', 'first-login', DUAL[0]!)
  await prepareBaselineView(page, first)
  await page.context().clearCookies()
  await page.goto(`${services.webBase}/login`, { waitUntil: 'networkidle' })
  await page.getByTestId('login-email').fill(firstLoginEmail)
  await page.getByTestId('login-password').fill(permissionPasswords.initial)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/change-password$/u)
  await expect(page.getByTestId('change-password-page')).toBeVisible()
  // 跳转后路由播报区会晚于改密表单挂载，等它进入可访问树再取快照。
  await expect(page.getByRole('alert')).toBeAttached()
  await captureUi001Baseline(page, testInfo, first)
  for (const combo of DUAL.slice(1)) {
    const current = scenario('change-password', '首次改密页', 'first-login', combo)
    await prepareBaselineView(page, current)
    await page.goto(`${services.webBase}/change-password`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('change-password-page')).toBeVisible()
    await captureUi001Baseline(page, testInfo, current)
  }
})

test('UI-001 视觉基线：工作区总览、工作台详情、空状态与无权限', async ({ page }, testInfo) => {
  await blockExternal(page, services.webBase, services.blocked)
  const overviewCombos = [...FULL, ...TABLET]
  const firstOverview = scenario('overview', '工作区总览', 'multi', overviewCombos[0]!)
  await prepareBaselineView(page, firstOverview)
  await loginBrowserAccount(page, services.webBase, permissionEmails.multi)
  await readyOverview(page)
  await captureUi001Baseline(page, testInfo, firstOverview)
  for (const combo of overviewCombos.slice(1)) {
    const current = scenario('overview', '工作区总览', 'multi', combo)
    await prepareBaselineView(page, current)
    await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
    await readyOverview(page)
    await captureUi001Baseline(page, testInfo, current)
  }
  const detailCombos = [...FULL, ...TABLET]
  for (const combo of detailCombos) {
    const current = scenario('detail', '工作台详情', 'multi', combo)
    await prepareBaselineView(page, current)
    await page.goto(
      `${services.webBase}/workbench/cy?workspaceId=${encodeURIComponent(data.workspaces.multi)}`,
      { waitUntil: 'networkidle' },
    )
    await expect(page.getByTestId('workbench-detail')).toBeVisible()
    await expect(page.getByTestId('delivery-panel')).toHaveCount(0)
    await captureUi001Baseline(page, testInfo, current)
  }
  for (const [index, combo] of FULL.entries()) {
    const current = scenario('overview', '工作区总览', 'empty', combo)
    await prepareBaselineView(page, current)
    if (index === 0) {
      await loginBrowserAccount(page, services.webBase, permissionEmails.invitee)
    } else {
      await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
    }
    await expect(page.getByTestId('workspace-empty')).toBeVisible()
    await captureUi001Baseline(page, testInfo, current)
  }
  for (const [index, combo] of FULL.entries()) {
    const current = scenario('workbench-detail', '工作台详情无权限页', 'forbidden', combo)
    await prepareBaselineView(page, current)
    if (index === 0) {
      await loginBrowserAccount(page, services.webBase, permissionEmails.ic)
    }
    await page.goto(`${services.webBase}/workbench/cy`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('workbench-denied')).toBeVisible()
    await captureUi001Baseline(page, testInfo, current)
  }
})

test('UI-001 从 CY 工作台进入项目剪辑后可以设置交付日期', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await loginBrowserAccount(page, services.webBase, permissionEmails.multi)
  const workspace = encodeURIComponent(data.workspaces.multi)
  const project = encodeURIComponent(data.projects.multiCy.id)
  for (const combo of [...FULL, ...TABLET]) {
    await prepareBaselineView(page, scenario('detail', '工作台详情', 'multi', combo))
    await page.goto(`${services.webBase}/workbench/cy?workspaceId=${workspace}`, { waitUntil: 'networkidle' })
    const studio = page.getByRole('region', { name: 'CY 创作工作台' })
    await studio.getByRole('link', { name: '进入剪辑' }).click()
    await expect(page).toHaveURL(
      `${services.webBase}/workbench/cy/projects/${project}/editor?workspaceId=${workspace}`,
    )
    const delivery = page.getByTestId('editor-delivery-section')
    await delivery.getByText('作品交付归档', { exact: true }).click()
    const dateInput = delivery.getByTestId('delivery-date-input')
    await dateInput.fill('2026-12-24')
    await expect(dateInput).toHaveValue('2026-12-24')
  }
})

test('UI-001 视觉基线：工作台不可用错误页', async ({ page }, testInfo) => {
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
  for (const combo of DUAL) {
    const current = scenario('workbench-error', '工作台不可用错误页', 'unavailable', combo)
    await prepareBaselineView(page, current)
    await page.goto(`${unavailable.base}/workbench`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('workbench-unavailable')).toBeVisible()
    await captureUi001Baseline(page, testInfo, current)
  }
  expect(blocked).toEqual([])
})

test('UI-001 视觉基线：服务检查加载中', async ({ browser }, testInfo) => {
  const blocked: string[] = []
  for (const combo of DUAL) {
    const current = scenario('service-check', '服务检查页', 'loading', combo)
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      await blockExternal(page, services.webBase, blocked)
      await context.addInitScript(() => {
        const original = window.fetch.bind(window)
        window.fetch = (
          input: Parameters<typeof window.fetch>[0],
          init?: Parameters<typeof window.fetch>[1],
        ): Promise<Response> => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
          if (url.includes('/api/status')) return new Promise<Response>(() => {})
          return original(input, init)
        }
      })
      await prepareBaselineView(page, current)
      await page.goto(`${services.webBase}/`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'loading')
      await captureUi001Baseline(page, testInfo, current)
    } finally {
      await context.close()
    }
  }
  expect(blocked).toEqual([])
})

test('UI-001 视觉基线：服务检查就绪、不可用与重试恢复', async ({ page }, testInfo) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  let reply: StatusReply = UI001_READY_REPLY
  await page.route('**/api/status', async (route) => {
    await route.fulfill(reply)
  })

  for (const combo of DUAL) {
    const current = scenario('service-check', '服务检查页', 'ready', combo)
    reply = UI001_READY_REPLY
    await prepareBaselineView(page, current)
    await page.goto(`${services.webBase}/`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'ready')
    await captureUi001Baseline(page, testInfo, current)
  }
  for (const combo of FULL) {
    const current = scenario('service-check', '服务检查页', 'unavailable', combo)
    reply = UI001_UNAVAILABLE_REPLY
    await prepareBaselineView(page, current)
    await page.goto(`${services.webBase}/`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'unavailable')
    await captureUi001Baseline(page, testInfo, current)
  }
  for (const combo of DUAL) {
    const current = scenario('service-check', '服务检查页', 'recovered', combo)
    reply = UI001_UNAVAILABLE_REPLY
    await prepareBaselineView(page, current)
    await page.goto(`${services.webBase}/`, { waitUntil: 'networkidle' })
    await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'unavailable')
    reply = UI001_READY_REPLY
    await page.getByTestId('retry-button').click()
    await expect(page.getByTestId('service-status')).toHaveAttribute('data-state', 'ready')
    await captureUi001Baseline(page, testInfo, current)
  }
  expect(blocked).toEqual([])
})

test('UI-001 视觉基线：公共状态加载、离线恢复与任务进行中', async ({ page }, testInfo) => {
  await blockExternal(page, services.webBase, services.blocked)
  for (const kind of ['loading', 'offline-recovery', 'in-progress'] as const) {
    for (const combo of DUAL) {
      const current = scenario('ui-states', '公共状态预览', kind, combo)
      await prepareBaselineView(page, current)
      await page.goto(`${services.webBase}/ui-states?state=${kind}`, { waitUntil: 'networkidle' })
      await expect(page.getByTestId(`state-${kind}`)).toBeVisible()
      await captureUi001Baseline(page, testInfo, current)
    }
  }
})

test('UI-001 视觉基线：离线提示与恢复提示', async ({ page }, testInfo) => {
  await blockExternal(page, services.webBase, services.blocked)
  const first = scenario('workbench-offline', '工作区总览', 'offline', DUAL[0]!)
  await prepareBaselineView(page, first)
  await loginBrowserAccount(page, services.webBase, permissionEmails.multi)
  for (const [index, combo] of DUAL.entries()) {
    const offlineScenario = scenario('workbench-offline', '工作区总览', 'offline', combo)
    const restoredScenario = scenario('workbench-restored', '工作区总览', 'restored', combo)
    await prepareBaselineView(page, offlineScenario)
    if (index > 0) {
      await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
    }
    await readyOverview(page)
    await expect(page.getByTestId('offline-banner')).toHaveCount(0)
    await page.context().setOffline(true)
    await expect(page.getByTestId('offline-banner')).toHaveAttribute('data-state', 'offline')
    await captureUi001Baseline(page, testInfo, offlineScenario)
    await page.context().setOffline(false)
    await expect(page.getByTestId('offline-banner')).toHaveAttribute('data-state', 'restored')
    await captureUi001Baseline(page, testInfo, restoredScenario)
  }
})

test('CY 交付表单在交互就绪前不接受会被覆盖的输入', async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await loginBrowserAccount(page, services.webBase, permissionEmails.multi)
  const workspace = encodeURIComponent(data.workspaces.multi)
  const project = encodeURIComponent(data.projects.multiCy.id)
  let resume: () => void
  const scripts = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await scripts
    await route.fallback()
  })
  const delivery = page.getByTestId('editor-delivery-section')
  const date = delivery.getByTestId('delivery-date-input')
  try {
    await page.goto(`${services.webBase}/workbench/cy/projects/${project}/editor?workspaceId=${workspace}`, {
      waitUntil: 'commit',
    })
    await delivery.getByText('作品交付归档', { exact: true }).click()
    await expect(date).toBeDisabled()
    await expect(delivery.getByTestId('delivery-key-input')).toBeDisabled()
    await expect(delivery.getByTestId('delivery-file-input')).toBeDisabled()
  } finally {
    resume!()
  }
  await date.fill('2026-12-24')
  await expect(date).toHaveValue('2026-12-24')
})

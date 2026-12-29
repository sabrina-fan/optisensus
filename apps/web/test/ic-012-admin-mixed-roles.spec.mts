import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { seedAdminFixtures } from './support/ic-012-admin-flow.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  permissionApiRequest,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'

const SHOT_DIR = process.env.UI_UX_GAP01_DIR ?? resolve(root, '.cache/ui-ux-all/gap01-after')
const MIXED_EMAIL = 'ic-012-mixed@example.test'
const MIXED_NAME = '合成混合角色'

let services: ModelWebServices
let mixedUserId = ''

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startModelWebServices()
  await seedAdminFixtures(services)
})

test.afterAll(async () => {
  await services?.close()
})

type RoleOpening = { workbench: string; entitlementId: string }

async function openings(): Promise<RoleOpening[]> {
  const listed = await permissionApiRequest(
    services.apiBase,
    `/v1/workspaces/${services.workspaceId}/roles`,
    { admin: true },
  )
  expect(listed.status).toBe(200)
  return listed.body.workbenches as RoleOpening[]
}

async function assignRole(workbench: string, role: 'admin' | 'viewer' | null): Promise<void> {
  const opening = (await openings()).find((item) => item.workbench === workbench)
  expect(opening).toBeTruthy()
  const assigned = await permissionApiRequest(
    services.apiBase,
    `/v1/workspaces/${services.workspaceId}/roles/assign`,
    {
      method: 'POST',
      admin: true,
      body: { workbench, entitlementId: opening!.entitlementId, userId: mixedUserId, role },
    },
  )
  expect(assigned.status, assigned.text).toBe(200)
}

async function shot(page: Page, name: string): Promise<void> {
  await mkdir(SHOT_DIR, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: resolve(SHOT_DIR, name), fullPage: true })
}

function workspaceCard(page: Page) {
  return page.locator(`[data-testid="workspace-item"][data-workspace-id="${services.workspaceId}"]`)
}

async function setupMixedAccount(): Promise<{ cookie: string; userId: string }> {
  const mixed = await createSessionAccount(services.apiBase, MIXED_EMAIL, MIXED_NAME)
  mixedUserId = mixed.userId
  const invite = await inviteMember(
    services.apiBase,
    services.ownerCookie,
    services.workspaceId,
    mixed.email,
    'viewer',
  )
  await acceptInvitation(services.apiBase, mixed.cookie, invite)
  await assignRole('cy', 'admin')
  return { cookie: mixed.cookie, userId: mixed.userId }
}

async function waitAdminSections(page: Page): Promise<void> {
  await expect(page.getByTestId('admin-section-nav')).toBeVisible()
  await expect(page.getByTestId('admin-workspace-sections')).toBeVisible()
  await expect(page.getByTestId('admin-workbench-sections')).toBeVisible()
  await expect(page.getByTestId('admin-workspace-sections')).toContainText('空间级')
  await expect(page.getByTestId('admin-workbench-sections')).toContainText('工作台级 · CY 工作台')
  await expect(page.getByTestId('admin-section-tab-users')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('admin-users-loading')).toHaveCount(0)
  await expect(page.getByTestId('admin-user-row')).toHaveCount(3)
  for (const section of ['settings', 'models', 'skills', 'usage', 'logs']) {
    await expect(page.getByTestId(`admin-section-panel-${section}`)).toHaveCount(0)
  }
}

async function assertLazySectionsAndLogsReturn(page: Page, paths: readonly string[]): Promise<void> {
  const workspacePaths = paths.filter((path) => path.includes(`/workspaces/${services.workspaceId}/`))
  expect(workspacePaths.filter((path) => path.endsWith('/admin/users'))).toHaveLength(1)
  for (const forbidden of [
    '/admin/settings',
    '/observability/records',
    '/usage/summary',
    '/extensions',
    '/models/capabilities',
    '/prompts',
  ]) {
    expect(
      workspacePaths.filter((path) => path.includes(forbidden)),
      `未查看分区不应提前读取 ${forbidden}`,
    ).toEqual([])
  }
  await page.getByTestId('admin-section-tab-logs').click()
  await expect(page.getByTestId('admin-section-panel-logs')).toBeVisible()
  await expect(page.getByTestId('admin-logs-loading')).toHaveCount(0)
  await expect(page.getByTestId('admin-log-row').first()).toBeVisible()
  await expect(page.getByTestId('admin-section-panel-users')).toBeHidden()
  expect(paths.filter((path) => path.includes('/observability/records')).length).toBe(1)
  await page.getByTestId('admin-section-tab-users').click()
  await expect(page.getByTestId('admin-users-section')).toBeVisible()
  await expect(page.getByTestId('admin-section-panel-logs')).toBeHidden()
  expect(paths.filter((path) => path.endsWith('/admin/users'))).toHaveLength(1)
}

async function assertConsoleScope(page: Page): Promise<void> {
  const consolePage = page.getByTestId('admin-console-page')
  await expect(consolePage).toBeVisible()
  await expect(consolePage).toHaveAttribute('data-workbench', 'cy')
  await expect(consolePage).toHaveAttribute('data-role', 'admin')
  await expect(page.getByTestId('admin-console-panel')).toHaveAttribute('data-workbench', 'cy')
  await expect(page.getByTestId('admin-workbench')).toHaveText('cy')
  await expect(page.getByTestId('admin-role')).toHaveAttribute('data-role', 'admin')
  await expect(page.getByTestId('admin-space-scope')).toHaveAttribute('data-role', 'admin')
  await expect(page.getByTestId('admin-permission')).toHaveAttribute('data-workbench', 'cy')
  await expect(page.getByTestId('admin-permission')).toHaveAttribute('data-can-manage', 'true')
  await waitAdminSections(page)
  const switcher = page.getByTestId('admin-workbench-switcher')
  await expect(switcher).toBeVisible()
  await expect(switcher.locator('[data-testid="admin-workbench-link"]')).toHaveCount(1)
  const cyLink = switcher.locator('[data-testid="admin-workbench-link"][data-workbench="cy"]')
  await expect(cyLink).toHaveAttribute('data-role', 'admin')
  await expect(cyLink).toHaveAttribute('aria-current', 'page')
  await expect(cyLink).toContainText('工作台管理员')
  await expect(switcher.locator('[data-testid="admin-workbench-link"][data-workbench="ic"]')).toHaveCount(0)
  await expect(page.getByTestId('admin-model-settings-link')).toHaveAttribute(
    'href',
    `/workbench/settings/models?workspaceId=${services.workspaceId}&workbench=cy`,
  )
}

async function assertWorkbenchDenied(page: Page): Promise<void> {
  await page.goto(`${services.webBase}/workbench/admin?workspaceId=${services.workspaceId}&workbench=ic`, {
    waitUntil: 'networkidle',
  })
  const denied = page.getByTestId('admin-workbench-denied')
  await expect(denied).toBeVisible()
  await expect(page.getByTestId('admin-console-page')).toHaveCount(0)
  const deniedText = await denied.innerText()
  expect(deniedText).toContain('当前工作台不可管理')
  expect(deniedText).toContain('只读用户')
  expect(deniedText).toContain('IC 工作台')
  const managedLink = denied.getByTestId('admin-managed-link-cy')
  await expect(managedLink).toHaveAttribute(
    'href',
    `/workbench/admin?workspaceId=${services.workspaceId}&workbench=cy`,
  )
  await expect(denied.getByTestId('admin-managed-link-ic')).toHaveCount(0)
  await expect(denied.getByTestId('back-to-overview')).toBeVisible()
  await shot(page, '03-mixed-workbench-denied.png')
  await managedLink.click()
  await expect(page.getByTestId('admin-console-page')).toHaveAttribute('data-workbench', 'cy')
}

async function assertAdminApisForbidden(cookie: string): Promise<void> {
  const base = `/v1/workbench/workspaces/${services.workspaceId}/admin`
  for (const path of [`${base}/users`, `${base}/settings`]) {
    const response = await permissionApiRequest(services.apiBase, path, { cookie })
    expect(response.status).toBe(403)
    expect(response.body.code).toBe('ROLE_FORBIDDEN')
  }
  const update = await permissionApiRequest(services.apiBase, `${base}/settings`, {
    method: 'PUT',
    cookie,
    body: { name: '越权改名' },
  })
  expect(update.status).toBe(403)
  expect(update.body.code).toBe('ROLE_FORBIDDEN')
}

test('混合角色只展示可管理工作台，直达只读台给角色出口，撤权后入口和接口同时关闭', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const mixed = await setupMixedAccount()
  const before = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/users`,
    { cookie: mixed.cookie },
  )
  expect(before.status, before.text).toBe(200)

  await loginBrowserAccount(page, services.webBase, MIXED_EMAIL)
  const card = workspaceCard(page)
  await expect(card).toBeVisible()
  await expect(card.getByTestId('workspace-admin-link')).toHaveAttribute(
    'href',
    `/workbench/admin?workspaceId=${services.workspaceId}`,
  )
  await shot(page, '01-mixed-overview.png')
  const paths: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/workbench/')) paths.push(path)
  })
  await card.getByTestId('workspace-admin-link').click()
  await assertConsoleScope(page)
  await assertLazySectionsAndLogsReturn(page, paths)
  await page.getByTestId('admin-section-tab-settings').click()
  await expect(page.getByTestId('admin-settings-loading')).toHaveCount(0)
  await expect(page.getByTestId('admin-settings-workbench-row')).toHaveCount(2)
  const usersTab = page.getByTestId('admin-section-tab-users')
  await usersTab.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('admin-section-tab-settings')).toBeFocused()
  await expect(page.getByTestId('admin-section-panel-settings')).toBeVisible()
  await page.keyboard.press('Home')
  await expect(usersTab).toBeFocused()
  await expect(page.getByTestId('admin-users-section')).toBeVisible()
  await shot(page, '02-mixed-admin-cy.png')

  await assertWorkbenchDenied(page)
  await assignRole('cy', null)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('admin-console-denied')).toBeVisible()
  await expect(page.getByTestId('admin-console-page')).toHaveCount(0)
  await shot(page, '04-mixed-revoked-denied.png')
  await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(card).toBeVisible()
  await expect(card.getByTestId('workspace-admin-link')).toHaveCount(0)
  await expect(card.locator('[data-testid="workbench-link"][data-workbench="cy"]')).toHaveCount(0)
  await expect(card.locator('[data-testid="workbench-link"][data-workbench="ic"]')).toHaveCount(1)
  await assertAdminApisForbidden(mixed.cookie)
  expect(blocked).toEqual([])
})

test('平台管理员没有工作台管理员角色时不获得管理入口或管理接口', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const platform = await permissionApiRequest(services.apiBase, '/v1/workbench/workbenches', {
    cookie: services.adminCookie,
  })
  expect(platform.status).toBe(200)
  expect(platform.body.workspaces).toEqual([])

  const split = services.adminCookie.indexOf('=')
  await page.context().addCookies([
    {
      name: services.adminCookie.slice(0, split),
      value: services.adminCookie.slice(split + 1),
      url: services.webBase,
    },
  ])
  await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workspace-admin-link')).toHaveCount(0)
  await page.goto(`${services.webBase}/workbench/admin?workspaceId=${services.workspaceId}`, {
    waitUntil: 'networkidle',
  })
  await expect(page.getByTestId('admin-console-denied')).toBeVisible()
  await expect(page.getByTestId('admin-console-page')).toHaveCount(0)

  const rejected = await permissionApiRequest(
    services.apiBase,
    `/v1/workbench/workspaces/${services.workspaceId}/admin/users`,
    { cookie: services.adminCookie },
  )
  expect(rejected.status).toBe(403)
  expect(rejected.body.code).toBe('WORKSPACE_FORBIDDEN')
  expect(blocked).toEqual([])
})

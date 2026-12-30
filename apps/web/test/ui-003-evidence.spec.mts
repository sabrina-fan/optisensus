import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { seedWorkspaceMembership } from '../../../infrastructure/database/support/workspace-fixtures.mts'
import { expect, test, type Page } from '@playwright/test'
import { root } from './support/identity-fixtures.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  listProjects,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount, submitBrowserLogin } from './support/permissions-web-browser.mts'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

test.describe.configure({ mode: 'serial' })

const evidenceDir = resolve(root, '.scratch/delivery/evidence/ui-003')
let services: WebServices
let data: WebPermissionData

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true })
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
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

async function shot(page: Page, name: string) {
  await page.screenshot({
    path: resolve(evidenceDir, name),
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  })
}

async function viewportShot(page: Page, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({
    path: resolve(evidenceDir, name),
    fullPage: false,
    animations: 'disabled',
    caret: 'hide',
  })
}

async function expectNormalCreationText(page: Page) {
  const content = await page.locator('body').innerText()
  for (const forbidden of [
    'platform-probe',
    '测试服务身份探针',
    '受保护入口',
    'ownerNamespace',
    'tenantId',
    'clientId',
  ]) {
    expect(content, `普通创作页不得显示 ${forbidden}`).not.toContain(forbidden)
  }
}

async function expectNoHorizontalOverflow(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
}

async function expectCoversSettled(page: Page) {
  const projects = page.locator('[data-resume-project]')
  for (let index = 0; index < (await projects.count()); index++) {
    await projects.nth(index).scrollIntoViewIfNeeded()
  }
  await expect(page.getByText('加载预览')).toHaveCount(0)
  await page.evaluate(() => window.scrollTo(0, 0))
}

function trackProbeRequests(page: Page) {
  let probes = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/platform-probe')) probes++
  })
  return () => probes
}

type SingleSession = { space: string; landing: string; cookie: string }

async function prepareSingleSession(page: Page, apiBase: string, webBase: string): Promise<SingleSession> {
  const owner = data.accounts.invitee
  const space = await createWorkspace(apiBase, owner.email, '声音工作室')
  await grantEntitlement(apiBase, owner.cookie, space, 'jm')
  const user = await createSessionAccount(apiBase, 'ui003-single@example.test', '合成单台用户')
  const invitation = await inviteMember(apiBase, owner.cookie, space, user.email, 'member')
  await acceptInvitation(apiBase, user.cookie, invitation)
  await submitBrowserLogin(page, webBase, user.email)
  return { space, landing: webBase + '/workbench/jm?workspaceId=' + space, cookie: user.cookie }
}

async function expectSingleEmptyLanding(page: Page, session: SingleSession, probes: () => number) {
  await expect(page).toHaveURL(session.landing)
  await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-workspace-id', session.space)
  await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-workbench', 'jm')
  await expect(page.getByTestId('detail-workbench')).toHaveText('即梦工作台')
  await expect(page.getByTestId('detail-project-empty')).toBeVisible()
  expect(probes()).toBe(0)
  await expectNormalCreationText(page)
  await expectNoHorizontalOverflow(page, 390)
  await shot(page, '01-single-empty-light-390.png')
  const menu = page.getByTestId('nav-toggle')
  await menu.focus()
  await page.keyboard.press('Enter')
  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await expect(nav.locator('a[data-nav-workbench]')).toHaveCount(1)
  await expect(nav).toContainText('即梦工作台')
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
}

async function createSingleProject(
  page: Page,
  apiBase: string,
  webBase: string,
  session: SingleSession,
  probes: () => number,
): Promise<string> {
  await page.getByRole('button', { name: '新建项目' }).click()
  await page.getByLabel('项目名称').fill('海岸的声音')
  await expect(page.getByRole('dialog')).toBeVisible()
  await shot(page, '02-single-create-dialog-light-390.png')
  await page.getByRole('button', { name: '创建并打开' }).click()
  await expect(page.getByTestId('narration-project-name')).toHaveText('海岸的声音')
  await expect(page.getByTestId('narration-loading')).toHaveCount(0)
  await expect(page.getByTestId('narration-load-error')).toHaveCount(0)
  const { projects } = await listProjects(apiBase, session.cookie, session.space, 'jm')
  expect(projects).toHaveLength(1)
  const project = projects[0]!
  const detail = webBase + '/workbench/jm/projects/' + project.id + '/narration?workspaceId=' + session.space
  await expect(page).toHaveURL(detail)
  await expect(page.getByTestId('narration-workspace-name')).toHaveText('声音工作室')
  expect(probes()).toBe(0)
  await expectNormalCreationText(page)
  return project.id
}

async function verifySingleReturn(
  page: Page,
  session: SingleSession,
  projectId: string,
  probes: () => number,
) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await expectNoHorizontalOverflow(page, 1440)
  await shot(page, '03-single-created-light-1440.png')
  await page.reload()
  await expect(page.getByTestId('narration-project-name')).toHaveText('海岸的声音')
  await expect(page.getByTestId('narration-workspace-name')).toHaveText('声音工作室')
  await page.goBack()
  await expect(page).toHaveURL(session.landing)
  await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-workspace-id', session.space)
  const resume = page.getByTestId('jm-start-project')
  await expect(resume).toHaveAttribute(
    'href',
    '/workbench/jm/projects/' + projectId + '/narration?workspaceId=' + session.space,
  )
  await expect(resume).toContainText('打开制作台')
  expect(probes()).toBe(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, '04-single-return-light-390.png')
}

async function verifyMultiEntries(page: Page, webBase: string, probes: () => number) {
  await loginBrowserAccount(page, webBase, data.accounts.multi.email)
  expect(probes()).toBe(0)
  await expect(page.getByTestId('workbench-link')).toHaveCount(3)
  for (const name of ['无限画布', 'CY·Studio', '即梦工作台']) {
    await expect(page.getByTestId('workbench-page').getByText(name, { exact: true })).toBeVisible()
  }
  await expect(page.getByTestId('probe-button')).toHaveCount(0)
  await expect(page.getByTestId('workbench-entry')).toHaveCount(0)
  await expect(page.getByTestId('probe-service')).toHaveCount(0)
  await expectNormalCreationText(page)
  await expectCoversSettled(page)
  const visible = await page.locator('body').innerText()
  for (const id of [
    data.workspaces.multi,
    data.projects.multiIc.id,
    data.projects.multiCy.id,
    data.projects.multiJm.id,
  ]) {
    expect(visible).not.toContain(id)
  }
}

async function captureMultiResponsiveOverview(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await expectNoHorizontalOverflow(page, 1440)
  await shot(page, '05-multi-overview-light-1440.png')
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expectNoHorizontalOverflow(page, 768)
  await shot(page, '06-multi-overview-dark-768.png')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expectNoHorizontalOverflow(page, 390)
  await shot(page, '07-multi-overview-light-390.png')
  const menu = page.getByTestId('nav-toggle')
  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await menu.focus()
  await page.keyboard.press('Enter')
  await expect(nav.getByRole('link').first()).toBeFocused()
  for (const name of ['工作空间总览', '无限画布', 'CY·Studio', '即梦工作台']) {
    await expect(nav.getByRole('link', { name: new RegExp(name, 'u') }).first()).toBeVisible()
  }
  await shot(page, '08-mobile-nav-light-390.png')
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
}

async function verifyConnectionDiagnostics(page: Page, probes: () => number) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const admin = await ensurePlatformAdminSession(services.apiBase)
  await page.context().clearCookies()
  const [name, ...rest] = admin.cookie.split('=')
  await page.context().addCookies([{ name: name!, value: rest.join('='), url: services.webBase }])
  await page.goto(`${services.webBase}/workbench`, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-page')).toBeVisible()
  const probeButton = page.getByTestId('probe-button')
  await expect(probeButton).toBeVisible()
  expect(probes()).toBe(0)
  await probeButton.click()
  await expect(page.getByTestId('probe-status')).toHaveAttribute('data-state', 'ok')
  await expect(page.getByTestId('workbench-entry')).toBeVisible()
  await expect(page.getByTestId('probe-service')).toHaveText('platform-api')
  await page.keyboard.press('Escape')
  await expect(probeButton).toBeFocused()
  expect(probes()).toBe(1)
  await seedWorkspaceMembership(services.identityUrl, {
    id: 'membership-ui003-evidence',
    workspaceId: 'workspace-web',
    userId: admin.userId,
    grants: {
      'entitlement-web-ic': 'admin',
      'entitlement-web-cy': 'admin',
      'entitlement-web-jm': 'admin',
    },
  })
  await probeButton.click()
  await expect(page.getByTestId('probe-status')).toHaveAttribute('data-state', 'ok')
  await expect(page.getByTestId('probe-service')).toHaveText('platform-api')
  await expect(page.getByTestId('workbench-entry')).toBeVisible()
  await shot(page, '09-connection-diagnostics-light-1440.png')
  await page.keyboard.press('Escape')
  await expect(probeButton).toBeFocused()
  await expect(page.getByTestId('probe-service')).toHaveCount(0)
  expect(probes()).toBe(2)
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('probe-button')).toBeVisible()
  expect(probes()).toBe(2)
}

test('UI-003 实页证据：单台空空间、真实创建、刷新返回与继续', async ({ page }) => {
  const { apiBase, webBase } = services
  const probes = trackProbeRequests(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const session = await prepareSingleSession(page, apiBase, webBase)
  await expectSingleEmptyLanding(page, session, probes)
  const projectId = await createSingleProject(page, apiBase, webBase, session, probes)
  await verifySingleReturn(page, session, projectId, probes)
})

test('UI-003 实页证据：多台中文入口、双主题三视口与平台管理员按需连接诊断', async ({ page }) => {
  const { webBase } = services
  const probes = trackProbeRequests(page)
  await verifyMultiEntries(page, webBase, probes)
  await captureMultiResponsiveOverview(page)
  await verifyConnectionDiagnostics(page, probes)
})

test('UI-003 实页证据：旧链接、只读、未授权、撤权与诊断隔离', async ({ page }) => {
  const { apiBase, webBase } = services
  const owner = data.accounts.invitee
  const space = await createWorkspace(apiBase, owner.email, '只读验收空间')
  await grantEntitlement(apiBase, owner.cookie, space, 'cy')
  const project = await createProject(apiBase, owner.cookie, space, 'cy', '海岸剪辑验收')
  const viewer = data.accounts.jm
  const invitation = await inviteMember(apiBase, owner.cookie, space, viewer.email, 'viewer')
  await acceptInvitation(apiBase, viewer.cookie, invitation)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await loginBrowserAccount(page, webBase, data.accounts.cy.email)
  await page.goto(webBase + '/workbench/cy', { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-workspace-id', data.workspaces.cy)

  await submitBrowserLogin(page, webBase, viewer.email)
  await expect(page).toHaveURL(webBase + '/workbench')
  const readOnlyUrl = webBase + '/workbench/cy?workspaceId=' + space
  await page.goto(readOnlyUrl, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('detail-permission')).toHaveText('只读')
  await expect(page.getByTestId('detail-project-item')).toContainText(project.name)
  await expect(page.getByRole('button', { name: '新建项目' })).toHaveCount(0)
  await expect(page.getByTestId('workspace-admin-link')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '查看工程' })).toBeVisible()
  await expectNormalCreationText(page)
  await shot(page, '10-readonly-detail-light-1440.png')

  await revokeEntitlement(apiBase, owner.cookie, space, 'cy')
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-denied')).toBeVisible()
  const denied = await page.locator('body').innerText()
  for (const forbidden of [project.name, '只读验收空间']) expect(denied).not.toContain(forbidden)
  await page.setViewportSize({ width: 390, height: 844 })
  await expectNoHorizontalOverflow(page, 390)
  await shot(page, '11-revoked-denied-light-390.png')

  await submitBrowserLogin(page, webBase, data.accounts.ic.email)
  await expect(page).toHaveURL(webBase + '/workbench')
  await page.goto(readOnlyUrl, { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-denied')).toBeVisible()
  await expect(page.getByText(project.name)).toHaveCount(0)
})

test('UI-003 实页证据：即梦正式页公共面板键盘调宽与折叠保留', async ({ page }) => {
  const { webBase } = services
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await loginBrowserAccount(page, webBase, data.accounts.multi.email)
  await page.goto(
    webBase +
      '/workbench/jm/projects/' +
      data.projects.multiJm.id +
      '/narration?workspaceId=' +
      data.workspaces.multi,
    { waitUntil: 'networkidle' },
  )
  await expect(page.getByTestId('narration-workspace-name')).toBeVisible()
  const grip = page.getByRole('separator', { name: '调整任务侧栏宽度' })
  await expect(grip).toHaveAttribute('aria-valuenow', '252')
  await grip.focus()
  await page.keyboard.press('ArrowRight')
  await expect(grip).toHaveAttribute('aria-valuenow', '262')
  await expectNoHorizontalOverflow(page, 1440)
  await viewportShot(page, '12-formal-panel-resized-dark-1440.png')
  await page.getByRole('button', { name: '折叠任务侧栏' }).click()
  await expect(page.getByTestId('narration-task-panel')).toBeHidden()
  await viewportShot(page, '13-formal-panel-collapsed-dark-1440.png')
  await page.getByRole('button', { name: '展开任务侧栏' }).click()
  await expect(grip).toHaveAttribute('aria-valuenow', '262')
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(grip).toBeHidden()
  await expectNoHorizontalOverflow(page, 768)
  await viewportShot(page, '14-formal-panel-restored-dark-768.png')
})

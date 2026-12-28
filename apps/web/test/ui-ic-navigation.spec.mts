import { expect, test, type Page } from '@playwright/test'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  permissionApiRequest,
  type SessionAccount,
} from './support/permissions-web-api.mts'

let services: WebServices
let owner: SessionAccount
let single: SessionAccount
let studio: string
let solo: string
let editing: string
let target: string

test.beforeAll(async () => {
  services = await startWebServices()
  const api = services.apiBase
  owner = await createSessionAccount(api, 'ic-shell@example.test', '创作成员')
  single = await createSessionAccount(api, 'ic-solo@example.test', '画布成员')
  studio = await createWorkspace(api, owner.email, '海岸创作空间')
  editing = await createWorkspace(api, owner.email, '独立剪辑空间')
  solo = await createWorkspace(api, single.email, '单画布空间')
  for (const kind of ['ic', 'cy', 'jm']) await grantEntitlement(api, owner.cookie, studio, kind)
  await grantEntitlement(api, owner.cookie, editing, 'cy')
  await grantEntitlement(api, single.cookie, solo, 'ic')
  await createProject(api, owner.cookie, editing, 'cy', '不应下发的剪辑项目')
  const created = await permissionApiRequest(
    api,
    '/v1/workbench/workspaces/' + studio + '/workbenches/ic/canvases',
    { method: 'POST', cookie: owner.cookie, body: { name: '海岸分镜' } },
  )
  expect(created.status).toBe(201)
  target = (created.body.canvas as { id: string }).id
})
test.afterAll(async () => {
  if (!services) return
  await services.close()
  for (const base of [services.webBase, services.apiBase, services.platformUrl]) {
    await expect(fetch(base + '/health', { signal: AbortSignal.timeout(1500) })).rejects.toThrow()
  }
})
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error
  })
  await blockExternal(page, services.webBase, services.blocked)
})
test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

function direct() {
  return services.webBase + '/ic-001/canvas?workspaceId=' + studio + '&canvasId=' + target
}
function navigation(page: Page) {
  return page.getByRole('navigation', { name: '工作台切换与导航' })
}
test('UI-004 画布直达展示授权三工作台，切换导航空间不串项目', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, owner.email)
  const response = await page.goto(direct())
  await expect(page.getByTestId('board')).toBeVisible()
  expect(await response?.text()).not.toContain('不应下发的剪辑项目')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: test.info().outputPath('desktop.png') })
  const nav = navigation(page)
  await expect(nav).toBeVisible()
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
  const chooser = nav.getByLabel('切换工作空间导航')
  await expect(chooser).toHaveValue(studio)
  await expect(nav.getByRole('link')).toHaveCount(4)
  await expect(nav.getByRole('link', { name: /无限画布/ })).toHaveAttribute('aria-current', 'page')
  for (const kind of ['ic', 'cy', 'jm']) {
    await expect(nav.locator('a[href="/workbench/' + kind + '?workspaceId=' + studio + '"]')).toBeVisible()
  }
  await chooser.selectOption(editing)
  await expect(nav.getByRole('link')).toHaveCount(2)
  await expect(nav.locator('[aria-current]')).toHaveCount(0)
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
  await nav.getByRole('link', { name: /CY/ }).click()
  await expect(page).toHaveURL(services.webBase + '/workbench/cy?workspaceId=' + editing)
  await page.goBack()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
})

test('UI-004 单 IC 库可返回总览和退出，匿名及其他空间不可直达', async ({ page }) => {
  const library = services.webBase + '/ic-001/canvas'
  await page.goto(library)
  await expect(page).toHaveURL(services.webBase + '/login')
  await loginBrowserAccount(page, services.webBase, single.email)
  await page.goto(direct())
  await expect(page.getByTestId('canvas-archive-denied')).toBeVisible()
  await expect(navigation(page)).toHaveCount(0)
  await page.goto(library)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  const nav = navigation(page)
  await expect(nav.getByRole('link')).toHaveCount(2)
  await expect(nav.getByRole('link', { name: /无限画布/ })).toHaveAttribute(
    'href',
    '/workbench/ic?workspaceId=' + solo,
  )
  await nav.getByRole('link', { name: '工作空间总览' }).click()
  await expect(page).toHaveURL(services.webBase + '/workbench')
  const loaded = page.waitForResponse('**/api/ic/canvas/' + solo + '/canvases', { timeout: 10000 })
  await page.goBack()
  expect((await loaded).status()).toBe(200)
  const signedOut = page.waitForResponse('**/api/auth/sign-out', { timeout: 10000 })
  await page.getByRole('button', { name: '退出登录' }).click()
  expect((await signedOut).ok()).toBe(true)
  await expect(page).toHaveURL(services.webBase + '/login')
  await page.goto(library)
  await expect(page).toHaveURL(services.webBase + '/login')
})

test('UI-004 390px 菜单键盘关闭恢复焦点，宽窄往返后可重新导航', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, owner.email)
  const mobile = { width: 390, height: 844 }
  await page.setViewportSize(mobile)
  await page.goto(direct())
  await expect(page.getByTestId('board')).toBeVisible()
  const toggle = page.getByRole('button', { name: '菜单', exact: true })
  await expect(toggle).toBeVisible()
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await toggle.press('Enter')
  const overview = navigation(page).getByRole('link', { name: '工作空间总览' })
  await expect(overview).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(overview).toBeFocused()
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect(toggle).toBeHidden()
  await expect(page.getByTestId('nav-toggle')).toHaveAttribute('aria-expanded', 'false')
  await page.setViewportSize(mobile)
  await expect(navigation(page)).toBeHidden()
  await toggle.click()
  await expect(overview).toBeFocused()
  await page.screenshot({ path: test.info().outputPath('mobile.png'), animations: 'disabled' })
  await overview.press('Enter')
  await expect(page).toHaveURL(services.webBase + '/workbench')
})

test('UI-004 取消切换和取消退出均保留未保存节点及登录状态', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, owner.email)
  await page.goto(direct())
  const logout = page.getByRole('button', { name: '退出登录' })
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/auth/sign-out')) requests.push(r.method())
  })
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  const node = page.getByTestId('board-node')
  await expect(node).toHaveCount(1)
  await expect(page.getByText(/有未保存的修改/)).toBeVisible()
  const dialogs: string[] = []
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.type())
    await dialog.dismiss()
  })
  await navigation(page)
    .getByRole('link', { name: /即梦/ })
    .click({ noWaitAfter: true })
  await expect.poll(() => dialogs.slice()).toEqual(['beforeunload'])
  await logout.press('Enter')
  await expect.poll(() => dialogs.slice()).toEqual(['beforeunload', 'confirm'])
  expect(requests).toEqual([])
  await expect(page).toHaveURL(direct())
  await expect(node).toHaveCount(1)
  await page.getByRole('button', { name: '保存画布', exact: true }).click()
  await expect(page.getByTestId('canvas-action-status')).toHaveAttribute('data-state', 'success')
  await page.reload()
  await expect(node).toHaveCount(1)
})

test('UI-004 退出请求失败后保留本画布，能再次退出', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, single.email)
  const loaded = page.waitForResponse('**/api/ic/canvas/' + solo + '/canvases', { timeout: 10000 })
  await page.goto(services.webBase + '/ic-001/canvas?workspaceId=' + solo)
  expect((await loaded).status()).toBe(200)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  await page.route('**/api/auth/sign-out', (route) => route.fulfill({ status: 503 }), { times: 1 })
  const logout = page.getByRole('button', { name: '退出登录' })
  await logout.click()
  await expect(page.getByRole('alert').filter({ hasText: '退出登录失败' })).toBeVisible()
  await expect(page.getByTestId('canvas-archive-workbench')).toHaveAttribute('data-workspace-id', solo)
  await logout.click()
  await expect(page).toHaveURL(services.webBase + '/login')
})

test('UI-004 正式入口从画布内打开助手，不将创作者引向验收页', async ({ page }, info) => {
  await loginBrowserAccount(page, services.webBase, owner.email)
  await page.goto(services.webBase + '/workbench/ic?workspaceId=' + studio)
  await page.getByText('工作空间与设置', { exact: true }).click()
  await expect(page.locator('a[href*="/ic-010/assistant-lab"]')).toHaveCount(0)
  await page.getByRole('link', { name: '打开画布项目', exact: true }).click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
  await page.getByRole('button', { name: '画布助手', exact: true }).click()
  await expect(page.getByTestId('assistant-run-panel')).toBeVisible()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
  await page.screenshot({ path: info.outputPath('assistant-board.png'), animations: 'disabled' })
})

test('IC-010 验收直链说明保存位置与费用，提供当前空间的正式画布入口', async ({ page }, info) => {
  await loginBrowserAccount(page, services.webBase, owner.email)
  await page.goto(services.webBase + '/ic-010/assistant-lab?workspaceId=' + studio)
  await expect(page.getByText(/新建的画布会保存到所选工作空间.*可能产生费用/)).toBeVisible()
  await expect(page.getByTestId('canvas-name')).toHaveText('海岸分镜')
  await expect(page.getByTestId('assistant-lab-footer')).not.toContainText('本机模拟')
  await expect(page.getByText(/本页不调用.*真实外网/)).toHaveCount(0)
  await expect(page.getByText(/这里列出所选工作空间的画布/)).toBeVisible()
  await expect(page.locator('a[href^="/ic-001/canvas"]')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('assistant-lab.png'), animations: 'disabled' })
  await page.getByRole('link', { name: '进入画布项目', exact: true }).click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
})

import { mkdir } from 'node:fs/promises'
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
  updateMemberRole,
  type SessionAccount,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'

const evidenceDir = resolve(
  root,
  process.env.WORKBENCH_ACCESS_EVIDENCE ?? '.cache/jm-shell-access/final-evidence',
)

let services: WebServices
let owner: SessionAccount
let other: SessionAccount

test.use({ actionTimeout: 8000, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' })

test.beforeAll(async () => {
  await mkdir(evidenceDir, { recursive: true })
  services = await startWebServices()
  owner = await createSessionAccount(services.apiBase, 'shell-access-owner@example.test', '壳层所有者')
  other = await createSessionAccount(services.apiBase, 'shell-access-other@example.test', '另一账号')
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

async function seedSpace(workbench: 'jm' | 'ic' | 'cy', label: string) {
  const workspaceId = await createWorkspace(services.apiBase, owner.email, label + '工作室')
  await grantEntitlement(services.apiBase, owner.cookie, workspaceId, workbench)
  const project = await createProject(
    services.apiBase,
    owner.cookie,
    workspaceId,
    workbench,
    label + '旧项目',
  )
  return { workspaceId, project }
}

function detailUrl(workbench: 'jm' | 'ic' | 'cy', workspaceId: string, projectId = 'missing-project') {
  return (
    services.webBase +
    '/workbench/' +
    workbench +
    '?workspaceId=' +
    encodeURIComponent(workspaceId) +
    '&projectId=' +
    encodeURIComponent(projectId)
  )
}

async function openDetail(page: Page, workbench: 'jm' | 'ic' | 'cy', workspaceId: string) {
  await login(page, services.webBase, owner.cookie)
  await page.goto(detailUrl(workbench, workspaceId), { waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
}

function trackNetwork(page: Page) {
  const writes: string[] = []
  const responses: { pathname: string; status: number }[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.origin !== services.webBase || !url.pathname.startsWith('/api/')) return
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      writes.push(request.method() + ' ' + url.pathname)
    }
  })
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (url.origin !== services.webBase || !url.pathname.startsWith('/api/')) return
    responses.push({
      pathname: url.pathname,
      status: response.status(),
    })
  })
  return { writes, responses }
}

async function assertNoStaleDetail(page: Page, projectName: string) {
  await expect(page.getByTestId('workbench-detail')).toHaveCount(0)
  await expect(page.getByTestId('detail-project-item')).toHaveCount(0)
  await expect(page.getByTestId('detail-project-permission')).toHaveCount(0)
  await expect(page.getByTestId('detail-permission')).toHaveCount(0)
  await expect(page.getByText(projectName, { exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /项目管理|最近项目|图片工作流项目/u })).toHaveCount(0)
  await expect(page.getByText('可读写', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '返回总览', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /新建项目|新建图片工作流|新建画布/u })).toHaveCount(0)
}

async function assertPrimaryFocus(page: Page) {
  const primary = page.getByTestId('workbench-access-primary')
  await expect(primary).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('workbench-access-overview')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(primary).toBeFocused()
  return primary
}

async function captureMatrix(page: Page, name: string) {
  const primary = page.getByTestId('workbench-access-primary')
  for (const width of [390, 820, 1440] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await expect(primary).toBeFocused()
      await expect(primary).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId('workbench-access-overview')).toBeInViewport({ ratio: 1 })
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
        .toBe(0)
      await primary.click({ trial: true })
      await page.screenshot({
        path: resolve(evidenceDir, name + '-' + width + '-' + colorScheme + '.png'),
        animations: 'disabled',
      })
    }
  }
}

test('运行期撤权后卸载首次 SSR 的项目管理与旧写入口', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('jm', '运行期撤权')
  await openDetail(page, 'jm', workspaceId)
  await expect(page.getByRole('heading', { name: /项目管理/u })).toBeVisible()
  await expect(page.getByTestId('detail-project-item')).toContainText(project.name)
  await expect(page.getByTestId('detail-permission')).toHaveText('可读写')
  const create = page.getByRole('button', { name: '新建项目' })
  await expect(create).toBeEnabled()

  await revokeEntitlement(services.apiBase, owner.cookie, workspaceId, 'jm')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByTestId('workbench-access-denied')).toBeVisible({ timeout: 3000 })
  await expect(page.getByRole('heading', { name: '无权访问该工作台' })).toBeVisible()
  await assertNoStaleDetail(page, project.name)
  const primary = await assertPrimaryFocus(page)
  await expect(primary).toHaveText('重新检查权限')
  await captureMatrix(page, 'denied')

  await primary.click()
  await expect(page.getByTestId('workbench-denied')).toBeVisible()
  await assertNoStaleDetail(page, project.name)
  expect(network.writes).toEqual([])
})

test('撤权后直接提交创建项目被写前校验拦截，不发出 POST', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('jm', '写前拦截')
  await openDetail(page, 'jm', workspaceId)
  const create = page.getByRole('button', { name: '新建项目' })
  await expect(create).toBeEnabled()

  await revokeEntitlement(services.apiBase, owner.cookie, workspaceId, 'jm')
  await create.click()
  await page.getByLabel('项目名称').fill('越权创建项目')
  await page.getByRole('button', { name: '创建并打开' }).click()

  await expect(page.getByTestId('workbench-access-denied')).toBeVisible({ timeout: 3000 })
  await assertNoStaleDetail(page, project.name)
  await expect(page.getByText('越权创建项目', { exact: true })).toHaveCount(0)
  expect(network.writes).toEqual([])
})

test('运行期切号后卸载旧账号项目，并拦截写前校验', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('jm', '切号隔离')
  await openDetail(page, 'jm', workspaceId)
  const create = page.getByRole('button', { name: '新建项目' })
  await expect(create).toBeEnabled()

  await page.context().clearCookies()
  await login(page, services.webBase, other.cookie)
  await create.click()
  await page.getByLabel('项目名称').fill('切号写入')
  await page.getByRole('button', { name: '创建并打开' }).click()

  await expect(page.getByTestId('workbench-access-changed')).toBeVisible({ timeout: 3000 })
  await expect(page.getByRole('heading', { name: '登录账号已切换' })).toBeVisible()
  await assertNoStaleDetail(page, project.name)
  const primary = await assertPrimaryFocus(page)
  await expect(primary).toHaveText('按当前账号重新加载')
  await captureMatrix(page, 'changed')
  expect(network.writes).toEqual([])
})

test('会话 401 后卸载旧项目并提供登录出口', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('jm', '登录失效')
  await openDetail(page, 'jm', workspaceId)

  await page.context().clearCookies()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByTestId('workbench-access-expired')).toBeVisible({ timeout: 3000 })
  await expect(page.getByRole('heading', { name: '登录已失效' })).toBeVisible()
  await assertNoStaleDetail(page, project.name)
  const primary = await assertPrimaryFocus(page)
  await expect(primary).toHaveAttribute('href', '/login')
  await captureMatrix(page, 'expired')
  expect(network.writes).toEqual([])
})

test('同账号权限降级后卸载旧权限标签，重载后只读且无写入口', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('jm', '权限降级')
  await openDetail(page, 'jm', workspaceId)
  await expect(page.getByTestId('detail-permission')).toHaveText('可读写')
  await expect(page.getByRole('button', { name: '新建项目' })).toBeEnabled()

  await updateMemberRole(services.apiBase, owner.cookie, workspaceId, owner.userId, 'viewer')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByTestId('workbench-access-permissions')).toBeVisible({ timeout: 3000 })
  await expect(page.getByRole('heading', { name: '工作台权限已变更' })).toBeVisible()
  await assertNoStaleDetail(page, project.name)
  const primary = await assertPrimaryFocus(page)
  await expect(primary).toHaveText('重新加载工作台')
  await captureMatrix(page, 'permissions')

  await primary.click()
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  await expect(page.getByTestId('detail-permission')).toHaveText('只读')
  await expect(page.getByTestId('detail-project-item')).toContainText(project.name)
  await expect(page.getByTestId('detail-project-permission')).toHaveText('只读')
  await expect(page.getByRole('button', { name: '新建项目' })).toHaveCount(0)
  await expect(page.getByTestId('detail-jm-narration-link')).toHaveAttribute('aria-label', /只读查看/u)
  expect(network.writes).toEqual([])
})

test('IC 共享详情页收到接口 403 后立即卸载项目与写入口', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('ic', '接口拒绝')
  const canvasesPath = '/api/ic/canvas/' + encodeURIComponent(workspaceId) + '/canvases'
  await login(page, services.webBase, owner.cookie)
  await page.route(
    (url) => url.pathname === canvasesPath,
    (route) => route.fulfill({ status: 403, json: { code: 'WORKBENCH_FORBIDDEN' } }),
  )
  await page.goto(detailUrl('ic', workspaceId), { waitUntil: 'domcontentloaded' })

  await expect(page.getByTestId('workbench-access-denied')).toBeVisible({ timeout: 3000 })
  await assertNoStaleDetail(page, project.name)
  await assertPrimaryFocus(page)
  await expect
    .poll(() => network.responses.some((row) => row.pathname === canvasesPath && row.status === 403))
    .toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.screenshot({
    path: resolve(evidenceDir, 'ic-observed-403-390-light.png'),
    animations: 'disabled',
  })
  expect(network.writes).toEqual([])
})

test('CY 共享详情页运行期撤权后卸载最近项目', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('cy', '最近项目撤权')
  await openDetail(page, 'cy', workspaceId)
  await expect(page.getByRole('heading', { name: '最近项目 1 个项目', exact: true })).toBeVisible()
  await expect(page.getByTestId('detail-project-item')).toContainText(project.name)

  await revokeEntitlement(services.apiBase, owner.cookie, workspaceId, 'cy')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByTestId('workbench-access-denied')).toBeVisible({ timeout: 3000 })
  await assertNoStaleDetail(page, project.name)
  await assertPrimaryFocus(page)
  expect(network.writes).toEqual([])
})

test('服务异常时隐藏旧内容，显式重试后可恢复正式详情', async ({ page }) => {
  const network = trackNetwork(page)
  const { workspaceId, project } = await seedSpace('jm', '服务异常')
  await openDetail(page, 'jm', workspaceId)

  await page.route(
    (url) => url.pathname === '/api/workbench',
    (route) => route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } }),
    { times: 1 },
  )
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByTestId('workbench-access-unavailable')).toBeVisible({ timeout: 3000 })
  await expect(page.getByRole('heading', { name: '工作台暂不可用' })).toBeVisible()
  await assertNoStaleDetail(page, project.name)
  const primary = await assertPrimaryFocus(page)
  await expect(primary).toHaveText('重试')
  await captureMatrix(page, 'unavailable')

  await primary.click()
  await expect(page.getByTestId('workbench-detail')).toBeVisible()
  await expect(page.getByTestId('detail-project-item')).toContainText(project.name)
  await expect(page.getByTestId('detail-permission')).toHaveText('可读写')
  expect(network.writes).toEqual([])
})

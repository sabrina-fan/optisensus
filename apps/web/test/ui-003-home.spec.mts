import { seedWorkspaceMembership } from '../../../infrastructure/database/support/workspace-fixtures.mts'
import { expect, test, type Page } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  revokeEntitlement,
  listProjects,
  inviteMember,
  acceptInvitation,
} from './support/permissions-web-api.mts'
import { loginBrowserAccount, submitBrowserLogin } from './support/permissions-web-browser.mts'
import { permissionScreenshot } from './support/permissions-web-fixtures.mts'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

let services: WebServices
let data: WebPermissionData
test.beforeAll(async () => {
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

async function createFirst(page: Page) {
  await page.getByRole('button', { name: '新建项目' }).click()
  const name = page.getByLabel('项目名称')
  await name.fill('海岸的声音')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '新建项目' })).toBeFocused()
  await page.getByRole('button', { name: '新建项目' }).click()
  await name.fill('海岸的声音')
  await page.route('**/workbenches/jm/projects', (route) => route.fulfill({ status: 503, json: {} }), {
    times: 1,
  })
  const submit = page.getByRole('button', { name: '创建并打开' })
  await submit.click()
  const failure = page.getByRole('dialog').getByRole('alert')
  await expect(failure).toBeVisible()
  await expect(failure).toHaveText('无法创建项目，请稍后重试。')
  await expect(name).toHaveValue('海岸的声音')
  await submit.click()
  await expect(page.getByTestId('narration-project-name')).toHaveText('海岸的声音')
}

test('UI-003 单台空空间真实创建、刷新、返回、继续与撤权', async ({ page }) => {
  const { apiBase, webBase } = services
  const owner = data.accounts.invitee
  const space = await createWorkspace(apiBase, owner.email, '声音工作室')
  await grantEntitlement(apiBase, owner.cookie, space, 'jm')
  await loginBrowserAccount(page, webBase, owner.email)
  await expect(page.getByTestId('workbench-link')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: '创作空间' })).toBeVisible()
  await createFirst(page)
  const result = await listProjects(apiBase, owner.cookie, space, 'jm')
  expect(result.projects).toHaveLength(1)
  const url = webBase + '/workbench/jm/projects/' + result.projects[0]?.id + '/narration?workspaceId=' + space
  await expect(page).toHaveURL(url)
  await page.reload()
  await expect(page.getByTestId('narration-workspace-name')).toHaveText('声音工作室')
  await page.goBack()
  await page.getByRole('link', { name: /继续创作.*海岸的声音/ }).click()
  await expect(page).toHaveURL(url)
  await revokeEntitlement(apiBase, owner.cookie, space, 'jm')
  await page.goBack()
  await expect(page.getByTestId('workspace-empty')).toBeVisible()
  await expect(page.getByText('海岸的声音')).toHaveCount(0)
  await page.goto(url)
  await expect(page.getByTestId('narration-denied')).toBeVisible()
})

test('UI-003 多台中文作品入口、普通账号零诊断与平台管理员按需连接诊断', async ({ page }) => {
  let probes = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/platform-probe')) probes++
  })
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  await expect(page.getByTestId('workbench-link')).toHaveCount(3)
  for (const name of ['无限画布', 'CY·Studio', '即梦工作台']) {
    await expect(page.getByTestId('workbench-page').getByText(name, { exact: true })).toBeVisible()
  }
  await expect(page.getByTestId('probe-button')).toHaveCount(0)
  await expect(page.getByTestId('probe-status')).toHaveCount(0)
  await expect(page.getByTestId('workbench-entry')).toHaveCount(0)
  await page.reload({ waitUntil: 'networkidle' })
  expect(probes).toBe(0)

  const admin = await ensurePlatformAdminSession(services.apiBase)
  await page.context().clearCookies()
  const [name, ...rest] = admin.cookie.split('=')
  await page.context().addCookies([{ name: name!, value: rest.join('='), url: services.webBase }])
  await page.goto(services.webBase + '/workbench', { waitUntil: 'networkidle' })
  const probeButton = page.getByTestId('probe-button')
  await expect(probeButton).toBeVisible()
  expect(probes).toBe(0)
  await probeButton.click()
  await expect(page.getByTestId('probe-status')).toHaveAttribute('data-state', 'error')
  await expect(page.getByTestId('workbench-entry')).toBeHidden()
  await expect(page.getByTestId('probe-service')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(probeButton).toBeFocused()
  expect(probes).toBe(1)
  await seedWorkspaceMembership(services.identityUrl, {
    id: 'membership-diagnostic-platform-admin',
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
  expect(probes).toBe(2)
  await page.keyboard.press('Escape')
  await expect(probeButton).toBeFocused()
  await expect(page.getByTestId('probe-service')).toBeHidden()
  await expect(page.getByTestId('probe-service')).toHaveCount(0)
})

test('UI-003 只读工作空间不显示创建或管理操作', async ({ page }) => {
  const { apiBase, webBase } = services
  const viewer = data.accounts.cy
  await inviteMember(apiBase, data.accounts.jm.cookie, data.workspaces.jm, viewer.email, 'viewer')
  await loginBrowserAccount(page, webBase, viewer.email)
  const space = page.locator(`[data-testid="workspace-item"][data-workspace-id="${data.workspaces.jm}"]`)
  await expect(space).toHaveCount(1)
  await expect(space.getByTestId('workspace-role')).toHaveText('逐台授权')
  await expect(space.getByTestId('workbench-permission')).toHaveText('只读用户 · 只读')
  await expect(space.getByRole('link', { name: /查看作品/ })).toBeVisible()
  await expect(space.getByRole('button', { name: '新建项目' })).toHaveCount(0)
  await expect(space.getByTestId('workspace-admin-link')).toHaveCount(0)
  await space.getByRole('link', { name: /查看作品/ }).click()
  await expect(page.getByTestId('narration-permission')).toHaveText('只读')
})

test('UI-003 连续切换主题期间作品名和创建操作的文字保持可读', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.jm.email)
  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    await page.emulateMedia({ reducedMotion, colorScheme: 'light' })
    const ratios = await page.evaluate(async () => {
      function luminance(rgb: string) {
        const [r = 0, g = 0, b = 0] = (rgb.match(/\d+/gu) ?? [])
          .map((n) => Number(n) / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      function contrast(target: Element) {
        const color = luminance(getComputedStyle(target).color)
        let bg = target
        while (getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)' && bg.parentElement)
          bg = bg.parentElement
        const back = luminance(getComputedStyle(bg).backgroundColor)
        return (Math.max(color, back) + 0.05) / (Math.min(color, back) + 0.05)
      }
      const toggle = document.querySelector<HTMLButtonElement>('[data-testid="theme-toggle"]')
      const title = document.querySelector('[data-testid="project-item"]')
      const create = document.querySelector('[data-testid="workbench-link"] button')
      if (!toggle || !title || !create) throw Error('缺少作品或主题入口')
      const readings: number[] = []
      for (let i = 0; i < 3; i++) {
        toggle.click()
        const start = performance.now()
        do {
          await new Promise(requestAnimationFrame)
          readings.push(contrast(title), contrast(create))
        } while (performance.now() - start < 240)
      }
      return Math.min(...readings)
    })
    expect(ratios, reducedMotion).toBeGreaterThanOrEqual(4.5)
  }
})

async function landingAccount(kind: 'ic' | 'cy' | 'jm' | 'multi', role: 'member' | 'viewer' | 'admin') {
  const { apiBase } = services
  const user = await createSessionAccount(
    apiBase,
    'landing-' + kind + '-' + role + '@example.test',
    '创作伙伴',
  )
  const owner = data.accounts[kind]
  const space = data.workspaces[kind]
  const invite = await inviteMember(apiBase, owner.cookie, space, user.email, role)
  await acceptInvitation(apiBase, user.cookie, invite)
  return { user, owner, space }
}

for (const kind of ['ic', 'cy', 'jm'] as const) {
  test('UI-003 普通用户登录直达唯一工作台，返回总览和后退保持归属 ' + kind, async ({ page }) => {
    const role = kind === 'jm' ? 'viewer' : 'member'
    const { user, space } = await landingAccount(kind, role)
    const { webBase } = services
    const url = webBase + '/workbench/' + kind + '?workspaceId=' + space
    const visits: string[] = []
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) visits.push(frame.url())
    })
    await submitBrowserLogin(page, webBase, user.email)
    await expect(page).toHaveURL(url)
    await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-role', role)
    await expect(page.getByTestId('detail-permission')).toHaveAttribute(
      'data-can-write',
      String(role === 'member'),
    )
    expect(visits).not.toContain(webBase + '/workbench')
    await permissionScreenshot(page, 'landing-' + kind + '.png')
    await page.reload()
    await expect(page).toHaveURL(url)
    await page.getByRole('link', { name: '返回总览', exact: true }).click()
    await expect(page).toHaveURL(webBase + '/workbench')
    await expect(page.getByTestId('workbench-user')).toContainText(user.email)
    await expect(page.getByTestId('workspace-admin-link')).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('workbench-link')).toHaveCount(1)
    await page.goBack()
    await expect(page).toHaveURL(url)
    await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-workspace-id', space)
  })
}

test('UI-003 同台多空间、多台和管理角色首次登录均保留总览', async ({ page }) => {
  const { apiBase, webBase } = services
  const { user, owner } = await landingAccount('cy', 'viewer')
  const second = await createWorkspace(apiBase, owner.email, '第二剪辑空间')
  await grantEntitlement(apiBase, owner.cookie, second, 'cy')
  const invitation = await inviteMember(apiBase, owner.cookie, second, user.email, 'viewer')
  await acceptInvitation(apiBase, user.cookie, invitation)
  await submitBrowserLogin(page, webBase, user.email)
  await expect(page).toHaveURL(webBase + '/workbench')
  await expect(page.getByTestId('workspace-item')).toHaveCount(2)
  await expect(page.getByTestId('workbench-link')).toHaveCount(2)
  await permissionScreenshot(page, 'landing-two-spaces.png')
  const multi = await landingAccount('multi', 'member')
  await submitBrowserLogin(page, webBase, multi.user.email)
  await expect(page).toHaveURL(webBase + '/workbench')
  await expect(page.getByTestId('workbench-link')).toHaveCount(3)
  await permissionScreenshot(page, 'landing-multi.png')
  const admin = await landingAccount('ic', 'admin')
  for (const account of [admin.user, admin.owner]) {
    await submitBrowserLogin(page, webBase, account.email)
    await expect(page).toHaveURL(webBase + '/workbench')
    await expect(page.getByTestId('workspace-admin-link')).toBeVisible()
  }
})

test('UI-003 平台管理员仅有一个普通成员空间也不跳过资料发布', async ({ page }) => {
  const admin = await ensurePlatformAdminSession(services.apiBase)
  const invite = await inviteMember(
    services.apiBase,
    data.accounts.ic.cookie,
    data.workspaces.ic,
    admin.email,
    'member',
  )
  await acceptInvitation(services.apiBase, admin.cookie, invite)
  const response = await page.request.get(services.webBase + '/login/complete', {
    headers: { Cookie: admin.cookie },
    maxRedirects: 0,
  })
  expect(response.status()).toBe(303)
  expect(response.headers().location).toBe('/workbench')
})

test('UI-003 登录分流忽略外部和伪造目标，撤权后旧直达拒绝、再登录留总览', async ({ page }) => {
  const { apiBase, webBase } = services
  const owner = data.accounts.ic
  const space = await createWorkspace(apiBase, owner.email, '撤权空间')
  await grantEntitlement(apiBase, owner.cookie, space, 'ic')
  const user = await createSessionAccount(apiBase, 'landing-revoked@example.test', '临时成员')
  const invite = await inviteMember(apiBase, owner.cookie, space, user.email, 'viewer')
  await acceptInvitation(apiBase, user.cookie, invite)
  const target = '/workbench/ic?workspaceId=' + space
  const entry = webBase + '/login/complete?next=//outside.invalid&workspaceId=fake&workbench=cy'
  const guest = await page.request.get(entry, { maxRedirects: 0 })
  expect(guest.headers().location).toBe('/login')
  await submitBrowserLogin(page, webBase, user.email)
  await expect(page).toHaveURL(webBase + target)
  const redirect = await page.request.get(entry, { maxRedirects: 0 })
  expect(redirect.headers().location).toBe(target)
  expect(redirect.headers()['cache-control']).toContain('no-store')
  await revokeEntitlement(apiBase, owner.cookie, space, 'ic')
  await page.reload()
  await expect(page.getByTestId('workbench-denied')).toBeVisible()
  await permissionScreenshot(page, 'landing-revoked.png')
  await submitBrowserLogin(page, webBase, user.email)
  await expect(page).toHaveURL(webBase + '/workbench')
  await expect(page.getByTestId('workspace-empty')).toBeVisible()
  await expect(page.getByTestId('workbench-link')).toHaveCount(0)
})

test('UI-003 三台名称完整同排，成员管理入口与画布库同主题且易点按', async ({ page }, info) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const cards = page.getByTestId('workbench-link')
  await expect(cards).toHaveCount(3)
  for (const width of [390, 768, 360, 661, 1024, 1440]) {
    const colorScheme = width === 768 || width === 360 ? 'dark' : 'light'
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 900 })
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    const links = cards.getByRole('link', { name: '成员管理' })
    await expect(links).toHaveCount(3)
    const color = await cards
      .getByRole('link', { name: '画布库' })
      .evaluate((el) => getComputedStyle(el).color)
    const titles = await cards.locator('strong').evaluateAll((nodes) =>
      nodes.map((node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return range.getClientRects().length === 1 && node.scrollWidth <= node.clientWidth
      }),
    )
    expect.soft(titles, String(width)).toEqual([true, true, true])
    const actions = await links.evaluateAll(
      (nodes, expected) =>
        nodes.every(
          (node) => getComputedStyle(node).color === expected && node.getBoundingClientRect().height >= 30,
        ),
      color,
    )
    expect.soft(actions, String(width)).toBe(true)
    if (width === 390 || width === 768)
      await page.screenshot({ path: info.outputPath('overview-' + width + '.png'), fullPage: true })
  }
})

import { checkDeletedCanvasReturn, checkLegacyProjectReturn } from './support/ui-home-return.mts'
import { expect, test, type Page } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import {
  acceptInvitation,
  createProject,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
  revokeEntitlement,
} from './support/permissions-web-api.mts'
import { login } from './support/qa-ica-browser.mts'
import { ensurePlatformAdminSession } from './support/platform-admin-web.ts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

let services: WebServices
let data: WebPermissionData
let canvasId: string

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
  const path = '/v1/workbench/workspaces/' + data.workspaces.multi + '/workbenches/ic/canvases'
  const reply = await permissionApiRequest(services.apiBase, path, {
    method: 'POST',
    cookie: data.accounts.multi.cookie,
    body: { name: '海岸影像合成画布' },
  })
  expect(reply.status).toBe(201)
  canvasId = (reply.body.canvas as { id: string }).id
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

test('UI-UX-ALL 三宽双主题作品封面优先，调整布局不重复读取画布或写入', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/ic/canvas/') || path.startsWith('/api/workbench/'))
      calls.push(request.method() + ' ' + path)
  })
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const home = page.getByTestId('workbench-page')
  await expect(home.getByRole('link', { name: '海岸影像合成画布' })).toBeVisible()
  await expect(home.getByText('加载预览')).toHaveCount(0)
  const project = home.getByTestId('project-list').first().getByRole('link').first()
  const canvas = home.getByRole('link', { name: '海岸影像合成画布' })
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      await page.screenshot({ path: '../../.cache/ux-home-1229/home-' + width + '-' + colorScheme + '.png' })
      await expect.soft(project).toBeInViewport({ ratio: 0.5 })
      expect.soft((await project.boundingBox())!.width).toBeGreaterThan(140)
      expect.soft((await project.boundingBox())!.height).toBeLessThan(95)
      const box = (await canvas.boundingBox())!
      expect.soft(box.height).toBeGreaterThanOrEqual(44)
      if (width === 390) expect.soft(box.y).toBeLessThan(415)
    }
  }
  expect(calls.filter((call) => call.endsWith('/canvases'))).toEqual([
    'GET /api/ic/canvas/' + data.workspaces.multi + '/canvases',
  ])
  const covers = calls.filter((call) => call.endsWith('/cover'))
  expect(covers).toHaveLength(3)
  expect(new Set(covers).size).toBe(3)
  expect(calls.filter((call) => !call.startsWith('GET '))).toEqual([])
})

test('UI-UX-ALL 画布摘要失败后仅重试本空间，创建草稿跨排版保留', async ({ page }) => {
  const path = '/api/ic/canvas/' + data.workspaces.multi + '/canvases'
  const methods: string[] = []
  await page.route('**' + path, async (route) => {
    methods.push(route.request().method())
    if (methods.length === 1) await route.fulfill({ status: 503, json: {} })
    else await route.continue()
  })
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const home = page.getByTestId('workbench-page')
  await home.getByRole('button', { name: '重试' }).press('Enter')
  await expect(home.getByRole('link', { name: '海岸影像合成画布' })).toBeVisible()
  const create = home.getByRole('button', { name: '新建图片工作流' })
  await create.press('Enter')
  const name = page.getByRole('textbox', { name: '项目名称' })
  await name.fill('未提交的工作流')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(name).toHaveValue('未提交的工作流')
  await name.press('Escape')
  await expect(create).toBeFocused()
  expect(methods).toEqual(['GET', 'GET'])
})

test('UI-003 从创作空间续开实际画布，普通图片工作流仍可单独打开', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const recent = page.getByRole('region', { name: '最近画布' })
  const target = recent.getByRole('link', { name: /海岸影像合成画布/u })
  await expect(target).toHaveAttribute(
    'href',
    '/ic-001/canvas?workspaceId=' + data.workspaces.multi + '&canvasId=' + canvasId,
  )
  await target.click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvasId)
  await page.reload()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvasId)
  await page.goBack()
  await expect(target).toBeVisible()
  const workflow = page.getByTestId('workbench-page').getByRole('link', { name: /图片工作流/u })
  await expect(workflow).toHaveAttribute(
    'href',
    new RegExp('/' + data.projects.multiIc.id + '/image-workflows[?]'),
  )
})

test('UI-003 未开通画布的空间不请求画布摘要', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/workbenches/ic/canvases')) calls.push(request.method())
  })
  await loginBrowserAccount(page, services.webBase, data.accounts.jm.email)
  await expect(page.getByRole('region', { name: '最近画布' })).toHaveCount(0)
  await expect(page.getByTestId('workbench-link')).toHaveCount(1)
  expect(calls).toEqual([])
})

async function inspectCards(page: Page, width: number, colorScheme: 'light' | 'dark') {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
  const home = page.getByTestId('workbench-page')
  await expect(page.getByRole('link', { name: /Optisensus 创作平台 首页/u })).toBeVisible()
  const cards = home.getByTestId('workbench-link')
  const kinds = await cards.evaluateAll((items) => items.map((item) => item.getAttribute('data-workbench')))
  expect(kinds).toEqual(['ic', 'cy', 'jm'])
  for (const tile of await cards.all()) await expect(tile).toBeInViewport()
  const recent = home.getByRole('region', { name: '继续创作' })
  await expect(recent.getByTestId('project-item')).toHaveCount(3)
  const library = await home.getByRole('link', { name: '画布库', exact: true }).boundingBox()
  const workflow = await home.getByRole('button', { name: '新建图片工作流' }).boundingBox()
  expect(Math.abs(workflow!.y - library!.y)).toBeLessThan(2)
  await expect(home.getByRole('region', { name: '最近画布' }).getByRole('link')).toBeVisible()
  await expect(home.getByText('加载预览')).toHaveCount(0)
  const project = recent.getByRole('link', { name: /继续创作 · 多工作台 CY 项目/u })
  await expect(project).toHaveAccessibleName(/工程剪辑 · \d{4}-\d{2}-\d{2} 暂无成品图/u)
  const lastCard = await cards.last().boundingBox()
  const recentBox = await recent.boundingBox()
  expect(recentBox!.y).toBeGreaterThanOrEqual(lastCard!.y + lastCard!.height - 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: '../../.cache/ui-home/overview-' + colorScheme + '-' + width + '.png' })
}

test('UI-003 双主题首屏可达全部获权工作台，最近作品有独立区域', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  for (const width of [1440, 768, 390])
    for (const theme of ['light', 'dark'] as const) await inspectCards(page, width, theme)
})

async function keyboardResume(page: Page, platform: boolean) {
  const { apiBase, webBase } = services
  const owner = platform ? await ensurePlatformAdminSession(apiBase) : data.accounts.invitee
  const space = await createWorkspace(apiBase, owner.email, '剪辑空间')
  await grantEntitlement(apiBase, owner.cookie, space, 'cy')
  const project = await createProject(apiBase, owner.cookie, space, 'cy', '海岸作品' + 'W'.repeat(196))
  await page.setViewportSize({ width: 320, height: 540 })
  if (platform) {
    await login(page, webBase, owner.cookie)
    await page.goto(webBase + '/workbench')
  } else await loginBrowserAccount(page, webBase, owner.email)
  const link = page.getByRole('link', { name: /继续创作 · 海岸作品/u })
  const previous = page.getByRole('button', { name: '新建项目' })
  await previous.focus()
  await page.keyboard.press('Tab')
  await expect(link).toBeFocused()
  const scroll = await page.evaluate(() => window.scrollY)
  expect(scroll).toBeGreaterThan(0)
  await page.keyboard.press('Enter')
  const url = webBase + '/workbench/cy/projects/' + project.id + '/editor?workspaceId=' + space
  await expect(page).toHaveURL(url)
  for (const again of [false, true]) {
    if (again) {
      await page.goForward()
      await expect(page).toHaveURL(url)
    }
    await page.goBack()
    await expect(link).toBeFocused()
    await expect
      .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - scroll))
      .toBeLessThan(2)
  }
  await page.keyboard.press('Shift+Tab')
  await expect(previous).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(link).toBeFocused()
  await page.keyboard.press('Tab')
}

test('UI-003 键盘续开长名作品，前进后退恢复原项目、滚动位置和相邻 Tab', async ({ page }) => {
  await keyboardResume(page, false)
  await expect(page.getByTestId('probe-button')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /继续创作 · 海岸作品/u })).not.toBeFocused()
})

test('UI-003 平台管理员键盘续开后能继续 Tab 到连接诊断', async ({ page }) => {
  await keyboardResume(page, true)
  await expect(page.getByTestId('probe-button')).toBeFocused()
})

test('UI-003 已在首页主动点别处或指针打开项目，返回不重复抢焦点', async ({ page }) => {
  const home = services.webBase + '/workbench'
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const link = page.getByRole('link', { name: /继续创作 · 多工作台 CY 项目/u })
  const url =
    services.webBase +
    '/workbench/cy/projects/' +
    data.projects.multiCy.id +
    '/editor?workspaceId=' +
    data.workspaces.multi
  await link.press('Enter')
  await expect(page).toHaveURL(url)
  await page.goBack()
  await expect(link).toBeFocused()
  await page.getByTestId('theme-toggle').click()
  await page.goForward()
  await expect(page).toHaveURL(url)
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(link).not.toBeFocused()
  await link.click()
  await expect(page).toHaveURL(url)
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(link).not.toBeFocused()
  await page.goForward()
  await expect(page).toHaveURL(url)
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(link).not.toBeFocused()
  await page.goto(home, { waitUntil: 'networkidle' })
  await expect(link).not.toBeFocused()
})

test('UI-UX-ALL 键盘定位空间不离开总览，下一次 Tab 进入该空间操作', async ({ page }) => {
  const { apiBase, webBase } = services
  const owner = data.accounts.cy
  const space = await createWorkspace(apiBase, owner.email, '北岸工作室')
  await grantEntitlement(apiBase, owner.cookie, space, 'jm')
  await loginBrowserAccount(page, webBase, owner.email)
  const home = page.getByTestId('workbench-page')
  const jump = home.getByRole('link', { name: '北岸工作室', exact: true })
  await jump.press('Enter', { timeout: 5000 })
  const section = home.locator('[data-workspace-id="' + space + '"][data-testid="workspace-item"]')
  await expect(section.getByRole('heading', { name: '北岸工作室' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(section.getByTestId('workspace-admin-link')).toBeFocused()
  expect(new URL(page.url()).pathname).toBe('/workbench')
})

test('UI-003 同名跨空间只恢复原链接，切空间、刷新或撤权后不选替代作品', async ({ page }) => {
  const { apiBase, webBase } = services
  const owner = data.accounts.cy
  const space = await createWorkspace(apiBase, owner.email, '另一个剪辑空间')
  await grantEntitlement(apiBase, owner.cookie, space, 'cy')
  const project = await createProject(apiBase, owner.cookie, space, 'cy', data.projects.cy.name)
  await page.setViewportSize({ width: 390, height: 844 })
  await loginBrowserAccount(page, webBase, owner.email)
  const same = page.getByRole('link', { name: /继续创作 · CY 单工作台项目/u })
  await expect(same).toHaveCount(2)
  const path = '/workbench/cy/projects/' + project.id + '/editor?workspaceId=' + space
  const target = page.locator('a[href="' + path + '"]')
  await target.press('Enter')
  await expect(page).toHaveURL(webBase + path)
  await page.goBack()
  await expect(target).toBeFocused()
  await page.reload({ waitUntil: 'networkidle' })
  await expect(target).not.toBeFocused()
  await target.press('Enter')
  await expect(page).toHaveURL(webBase + path)
  await page.goBack()
  await expect(target).toBeFocused()
  await page.getByTestId('nav-toggle').click()
  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await nav.getByRole('combobox').selectOption(data.workspaces.cy)
  await nav.getByRole('link', { name: /CY·Studio/u }).click()
  await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-workspace-id', data.workspaces.cy)
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(target).not.toBeFocused()
  await target.press('Enter')
  await expect(page).toHaveURL(webBase + path)
  await revokeEntitlement(apiBase, owner.cookie, space, 'cy')
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(target).toHaveCount(0)
  await expect(same).toHaveCount(1)
  await expect(same).not.toBeFocused()
})

test('UI-003 换账号后即使仍有同一作品的查看权也不移交键盘焦点', async ({ page }) => {
  const { apiBase, webBase } = services
  const { jm, ic } = data.accounts
  const invitation = await inviteMember(apiBase, jm.cookie, data.workspaces.jm, ic.email, 'viewer')
  await acceptInvitation(apiBase, ic.cookie, invitation)
  await loginBrowserAccount(page, webBase, jm.email)
  const target = page.getByRole('link', { name: /继续创作 · JM 单工作台项目/u })
  await target.press('Enter')
  await expect(page.getByTestId('narration-project-name')).toHaveText(data.projects.jm.name)
  const other = await page.context().newPage()
  try {
    await loginBrowserAccount(other, webBase, ic.email)
  } finally {
    await other.close()
  }
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-user')).toContainText(ic.email)
  const shared = page.getByRole('link', { name: /查看作品 · JM 单工作台项目/u })
  await expect(shared).toBeVisible()
  await expect(shared).not.toBeFocused()
  await shared.scrollIntoViewIfNeeded()
  await expect(shared).toHaveAccessibleName(/口播与带看 · \d{4}-\d{2}-\d{2} 暂无成品图/u)
})

test('UI-003 最近画布等授权列表返回再归焦，等待中移焦后不抢回', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const link = page.getByRole('link', { name: '海岸影像合成画布' })
  for (const move of [false, true]) {
    await link.press('Enter')
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvasId)
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const path = '**/api/ic/canvas/' + data.workspaces.multi + '/canvases'
    await page.route(
      path,
      async (route) => {
        await gate
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await page.goBack()
      await expect(page.getByText('正在读取画布…')).toBeVisible()
      if (move) {
        const toggle = page.getByTestId('theme-toggle')
        await toggle.focus()
        await toggle.blur()
      }
    } finally {
      release()
    }
    await expect(link).toBeVisible()
    if (move) await expect(link).not.toBeFocused()
    else await expect(link).toBeFocused()
  }
})

test('UI-UX-ALL 已打开画布项目被删除后，返回不把焦点转交给同名项目', async ({ page }) => {
  await checkDeletedCanvasReturn(page, services, data)
})

test('UI-UX-ALL 无 Navigation API 键盘返回精确归焦，刷新与鼠标往返不抢焦', async ({ page }) => {
  await checkLegacyProjectReturn(page, services, data)
})

test('UI-003 画布后退时换号不继承焦点，撤权不显示入口或请求列表', async ({ page }) => {
  const { apiBase, webBase } = services
  const { multi, invitee } = data.accounts
  const space = data.workspaces.multi
  const invite = await inviteMember(apiBase, multi.cookie, space, invitee.email, 'viewer')
  await acceptInvitation(apiBase, invitee.cookie, invite)
  await loginBrowserAccount(page, webBase, multi.email)
  const link = page.getByRole('link', { name: '海岸影像合成画布' })
  await link.press('Enter')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvasId)
  const other = await page.context().newPage()
  try {
    await blockExternal(other, webBase, services.blocked)
    await loginBrowserAccount(other, webBase, invitee.email)
  } finally {
    await other.close()
  }
  await page.goBack()
  await expect(page.getByTestId('workbench-user')).toContainText(invitee.email)
  await expect(link).toBeVisible()
  await expect(link).not.toBeFocused()
  const initialList = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      response.url().endsWith('/api/ic/canvas/' + space + '/canvases'),
  )
  await link.press('Enter')
  await expect(page.getByTestId('canvas-permission')).toHaveAttribute('data-can-write', 'false')
  expect((await initialList).status()).toBe(200)
  await expect(
    page.locator('[data-testid="canvas-item"][data-canvas-id="' + canvasId + '"]'),
  ).toHaveAttribute('data-selected', 'true')
  await revokeEntitlement(apiBase, multi.cookie, space, 'ic')
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/ic/canvas/' + space + '/canvases')) calls.push(request.method())
  })
  await page.goBack({ waitUntil: 'networkidle' })
  await expect(page.getByTestId('workbench-user')).toContainText(invitee.email)
  await expect(link).toHaveCount(0)
  await expect(page.getByRole('region', { name: '最近画布' })).toHaveCount(0)
  expect(calls).toEqual([])
})

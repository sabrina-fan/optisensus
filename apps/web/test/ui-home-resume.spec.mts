import { expect, test, type Page } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { permissionApiRequest } from './support/permissions-web-api.mts'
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

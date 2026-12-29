import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { blockExternal } from './support/identity-web-support.mts'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import {
  acceptInvitation,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  permissionApiRequest,
  removeMember,
  type SessionAccount,
} from './support/permissions-web-api.mts'

let services: WebServices
let owner: SessionAccount
let workspace: string
let other: string
let first: string
let target: string
let outside: string

function collection(id: string) {
  return '/v1/workbench/workspaces/' + id + '/workbenches/ic/canvases'
}

async function create(id: string, name: string) {
  const result = await permissionApiRequest(services.apiBase, collection(id), {
    method: 'POST',
    cookie: owner.cookie,
    body: { name },
  })
  expect(result.status).toBe(201)
  return (result.body.canvas as { id: string }).id
}

test.beforeAll(async () => {
  services = await startWebServices()
  const api = services.apiBase
  owner = await createSessionAccount(api, 'recent-owner@example.test', '画布所有者')
  workspace = await createWorkspace(api, owner.email, '海岸工作空间')
  other = await createWorkspace(api, owner.email, '山林工作空间')
  for (const id of [workspace, other]) await grantEntitlement(api, owner.cookie, id, 'ic')
  first = await create(workspace, '晨光')
  target = await create(workspace, '海岸影像合成画布')
  outside = await create(other, '山林')
})
test.afterAll(async () => {
  await services?.close()
})

async function signIn(page: Page, account: SessionAccount) {
  const { cookie } = account
  const split = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: services.webBase }])
}

test.beforeEach(async ({ page }) => {
  await blockExternal(page, services.webBase, services.blocked)
  await signIn(page, owner)
})
test.afterEach(() => {
  expect(services.blocked).toEqual([])
})

function library(id = workspace) {
  return services.webBase + '/ic-001/canvas?workspaceId=' + id
}
function direct(id: string) {
  return library() + '&canvasId=' + id
}

test('UI-004 直达非首项，刷新和后退仍保持指定画布，旧管理入口不变', async ({ page }) => {
  const opened: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/canvases/')) opened.push(r.url())
  })
  await page.goto(direct(target))
  const detail = page.getByTestId('canvas-detail')
  await expect(detail).toHaveAttribute('data-canvas-id', target)
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByTestId('board') })
      .locator('strong')
      .filter({ hasText: '海岸影像合成画布' }),
  ).toBeVisible()
  await page.reload()
  await expect(detail).toHaveAttribute('data-canvas-id', target)
  expect(opened.some((url) => url.endsWith('/' + first))).toBe(false)
  await page.goto(library())
  await expect(detail).toHaveAttribute('data-canvas-id', first)
  await page.goBack()
  await expect(detail).toHaveAttribute('data-canvas-id', target)
  await page.screenshot({ path: test.info().outputPath('resume.png') })
})

test('UI-004 跨空间和已删除目标给出返回画布库入口，不能打开首项', async ({ page }) => {
  const deleted = await create(workspace, '待移除')
  const result = await permissionApiRequest(services.apiBase, collection(workspace) + '/' + deleted, {
    method: 'DELETE',
    cookie: owner.cookie,
    body: { expectedVersion: 1 },
  })
  expect(result.status).toBe(200)
  const opened: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/canvases/')) opened.push(r.url())
  })
  for (const id of [outside, deleted]) {
    await page.goto(direct(id))
    await expect(page.getByRole('alert').filter({ hasText: '无法打开' })).toBeVisible()
    await expect(page.getByTestId('board')).toHaveCount(0)
  }
  expect(opened).toEqual([])
  await page.getByRole('link', { name: '返回画布库' }).click()
  await expect(page).toHaveURL(library())
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', first)
})

test('UI-004 空值、重复目标和未指定空间的直达链接均不自动选择画布', async ({ page }) => {
  for (const url of [
    direct(''),
    direct(first) + '&canvasId=' + target,
    services.webBase + '/ic-001/canvas?canvasId=' + target,
  ]) {
    await page.goto(url)
    await expect(page.getByRole('link', { name: '返回画布库' })).toBeVisible()
    await expect(page.getByTestId('board')).toHaveCount(0)
  }
})

test('UI-004 只读员工可续看指定画布，撤权后刷新不可见', async ({ page }) => {
  const api = services.apiBase
  const peer = await createSessionAccount(api, 'recent-viewer@example.test', '画布查看者')
  const invite = await inviteMember(api, owner.cookie, workspace, peer.email, 'viewer')
  await acceptInvitation(api, peer.cookie, invite)
  await signIn(page, peer)
  await page.goto(direct(target))
  await expect(page.getByTestId('canvas-permission')).toHaveAttribute('data-can-write', 'false')
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
  await removeMember(api, owner.cookie, workspace, peer.userId)
  await page.reload()
  await expect(page.getByTestId('canvas-archive-denied')).toBeVisible()
  await expect(page.getByTestId('board')).toHaveCount(0)
})

// 仅挂载卡片。列表、详情和会话全部走正式 Web 路由。
async function mountCard(page: Page, id: string, full = false) {
  const entry = fileURLToPath(new URL('./recent-fixture.tsx', import.meta.url))
  const source = `
 import {createRoot} from 'react-dom/client'
 import {RecentCanvases} from '../app/workbench/ic-start/RecentCanvases.tsx'
 import {useRecentCanvases} from '../app/workbench/ic-start/useRecentCanvases.ts'
 function Directory({workspaceId}) {
   const {recent} = useRecentCanvases(workspaceId)
   return Array.isArray(recent) ? <ol>{recent.map(item=><li key={item.id}>{item.name}</li>)}</ol> : <output>{recent}</output>
 }
 const View = location.pathname.endsWith('/full') ? Directory : RecentCanvases
 const root=createRoot(document.body)
 const show=workspaceId=>root.render(<View workspaceId={workspaceId}/>)
 window.addEventListener('switch-space',e=>show(e.detail))
 show(${JSON.stringify(id)})`
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    oxc: { jsx: { runtime: 'automatic' } },
    plugins: [
      {
        name: 'recent-fixture',
        resolveId: (key) => (key === entry ? key : null),
        load: (key) => (key === entry ? source : null),
      },
    ],
    build: { write: false, rolldownOptions: { input: entry } },
  })
  if (Array.isArray(result) || !('output' in result)) throw Error('卡片样例构建失败')
  const url = services.webBase + '/recent-fixture'
  const js = result.output.find((item) => item.type === 'chunk')
  const css = result.output.find((item) => item.type === 'asset' && item.fileName.endsWith('.css'))
  if (!js || css?.type !== 'asset') throw Error('缺少卡片样式或脚本')
  const fixture = full ? url + '/full' : url
  await page.route(fixture, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><meta charset="utf-8"><style>' +
        String(css.source) +
        '</style><body><script type="module" src="/recent-fixture.js"></script>',
    }),
  )
  await page.route(url + '.js', (route) => route.fulfill({ contentType: 'text/javascript', body: js.code }))
  await page.goto(fixture)
}

test('UI-003 最近画布只请求本空间摘要，按最近修改排序，空空间和切换不串项', async ({ page }) => {
  const api = services.apiBase
  const empty = await createWorkspace(api, owner.email, '空白空间')
  await grantEntitlement(api, owner.cookie, empty, 'ic')
  const details: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/canvases/')) details.push(r.url())
  })
  await mountCard(page, workspace)
  const card = page.getByRole('region', { name: '最近画布' })
  const recent = card.getByRole('link').first()
  await expect(recent).toHaveAttribute('href', direct(target).slice(services.webBase.length))
  await expect(recent).toContainText('海岸影像合成画布')
  expect(details).toEqual([])
  await recent.click()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', target)
  await page.goBack()
  await expect(recent).toContainText('海岸影像合成画布')
  const change = (id: string) =>
    page.evaluate((space) => {
      window.dispatchEvent(new CustomEvent('switch-space', { detail: space }))
    }, id)
  await change(empty)
  await expect(card).toContainText('暂无画布')
  await expect(card.getByRole('link')).toHaveCount(0)
  await change(other)
  await expect(recent).toContainText('山林')
  await expect(card).not.toContainText('海岸影像合成画布')
  await change(workspace)
  await expect(recent).toContainText('海岸影像合成画布')
  await expect(card).not.toContainText('山林')
})

test('UI-004 直达请求迟到也不能覆盖后来手选的画布', async ({ page }) => {
  const pattern = '**/canvases/' + target
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(pattern, async (route) => {
    await hold
    await route.continue()
  })
  const request = page.waitForRequest(pattern, { timeout: 10000 })
  try {
    await page.goto(direct(target))
    await request
    await page.locator('[data-canvas-id="' + first + '"][data-testid="canvas-item"]').click()
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', first)
  } catch (error) {
    release()
    throw error
  }
  const response = page.waitForResponse(pattern, { timeout: 10000 })
  release()
  await (await response).finished()
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', first)
  await expect(page).toHaveURL(direct(first))
  await page.reload()
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', first)
})

test('UI-003 未开通 IC 的工作空间没有最近画布入口，也不能直达', async ({ page }) => {
  const id = await createWorkspace(services.apiBase, owner.email, '仅剪辑空间')
  await grantEntitlement(services.apiBase, owner.cookie, id, 'cy')
  const listed = page.waitForResponse('**/api/ic/canvas/' + id + '/canvases', { timeout: 15000 })
  await mountCard(page, id)
  expect((await listed).status()).toBe(403)
  await expect(page.getByRole('region', { name: '最近画布' })).toHaveCount(0)
  await page.goto(library(id) + '&canvasId=' + target)
  await expect(page.getByTestId('canvas-archive-denied')).toBeVisible()
  await expect(page.getByTestId('board')).toHaveCount(0)
})

test('UI-004 无参数画布库保留空间切换', async ({ page }) => {
  await page.goto(services.webBase + '/ic-001/canvas')
  const select = page.getByTestId('workspace-select')
  for (const [space, canvas] of [
    [workspace, first],
    [other, outside],
    [workspace, first],
  ] as const) {
    await select.selectOption(space)
    await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', canvas)
  }
})

test('UI-UX-ALL 完整目录和首页各只读一次，首页保留最近三项', async ({ page }) => {
  const api = services.apiBase
  const id = await createWorkspace(api, owner.email, '四幅画布')
  await grantEntitlement(api, owner.cookie, id, 'ic')
  for (const name of ['晨', '午', '暮', '夜']) await create(id, name)
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/ic/canvas/' + id + '/canvases')) calls.push(request.method())
  })
  await mountCard(page, id, true)
  await expect(page.getByRole('listitem')).toHaveText(['夜', '暮', '午', '晨'])
  await mountCard(page, id)
  const links = page.getByRole('region', { name: '最近画布' }).getByRole('link')
  await expect(links).toHaveCount(3)
  await expect(links).toContainText(['夜', '暮', '午'])
  expect(calls).toEqual(['GET', 'GET'])
})

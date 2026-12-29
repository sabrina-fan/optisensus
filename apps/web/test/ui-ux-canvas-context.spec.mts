import { expect, test, type Page } from '@playwright/test'
import { create, owner } from './support/ic-005-services.mts'
import { startWebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { login } from './support/qa-ica-browser.mts'
import {
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  acceptInvitation,
} from './support/permissions-web-api.mts'

let services: Awaited<ReturnType<typeof startWebServices>>
test.beforeAll(async () => {
  services = await startWebServices()
})
test.afterAll(async () => {
  await services?.close()
})
test.use({ viewport: { width: 1440, height: 900 } })

async function start(page: Page, name: string) {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  const user = await owner(services.apiBase, name)
  await login(page, services.webBase, user.headers.Cookie)
  return { user, blocked, url: services.webBase + '/ic-001/canvas?workspaceId=' + user.workspace }
}
async function menu(page: Page, href?: string) {
  const button = page.getByRole('button', { name: '创作工具' })
  await button.press('Enter')
  await expect(button).toHaveAttribute('aria-expanded', 'true')
  const cy = page.getByRole('link', { name: '工程剪辑 · 选择 CY 项目' })
  if (href) await expect(cy).toHaveAttribute('href', href)
  else expect.soft(await cy.count()).toBe(0)
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
}
async function lesson(page: Page) {
  await page.getByText('随包创作资料', { exact: true }).press('Enter')
  await page.getByRole('button', { name: '合成布景' }).press('Enter')
  await expect(page.getByRole('heading', { name: '合成布景' })).toBeVisible()
  return page.getByRole('link', { name: '查看导演台' })
}

test('UI-004 同空间授权才显示 CY，导演台只接受当前可写画布', async ({ page }) => {
  const { apiBase: api } = services
  const { user, url, blocked } = await start(page, 'studio-entry')
  const item = {
    id: 'bnd_' + crypto.randomUUID(),
    key: 'studio',
    kind: 'ic-director',
    source: 'ic',
    title: '合成布景',
    visibility: 'shared',
    version: 1,
    revision: 1,
    mediaCount: 0,
    payload: {},
    media: [],
  }
  await page.route('**/workbenches/ic/bundles**', (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/bundles') ? { items: [item], canWrite: true } : { item },
    }),
  )
  await page.goto(url)
  await expect(page.getByTestId('canvas-empty')).toBeVisible()
  expect.soft(await (await lesson(page)).count()).toBe(0)
  const draft = await create(user, '海岸', false)
  await page.reload()
  await menu(page)
  const director = await lesson(page)
  const href = '/ic-005/director-lab?workspaceId=' + user.workspace + '&canvasId=' + draft.id
  expect.soft(await director.getAttribute('href')).toBe(href)
  await page.screenshot({ path: test.info().outputPath('lesson.png') })
  await director.press('Enter')
  await expect(page).toHaveURL(services.webBase + href)
  await expect(page.getByTestId('director-version')).toBeVisible()
  await page.goto(url)
  const other = await createWorkspace(api, user.email, '另一个空间')
  await grantEntitlement(api, user.headers.Cookie, other, 'cy')
  await page.reload()
  await menu(page)
  await grantEntitlement(api, user.headers.Cookie, user.workspace, 'cy')
  await page.reload()
  await menu(page, '/workbench/cy?workspaceId=' + user.workspace)
  const viewer = await createSessionAccount(api, 'studio-viewer@example.test', '读者')
  const invitation = await inviteMember(api, user.headers.Cookie, user.workspace, viewer.email, 'viewer')
  await acceptInvitation(api, viewer.cookie, invitation)
  await login(page, services.webBase, viewer.cookie)
  await page.reload()
  await expect(page.getByTestId('board-status')).toContainText('只读')
  expect.soft(await (await lesson(page)).count()).toBe(0)
  expect(blocked).toEqual([])
})

test('UI-004 属性草稿与嵌套菜单不误存，离线后手动重试，旧版本冲突不覆盖', async ({ page }) => {
  const { user, url, blocked } = await start(page, 'studio-retry')
  const draft = await create(user, '配音', false)
  await page.goto(url + '&canvasId=' + draft.id)
  const board = page.getByTestId('board')
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'PUT') writes.push(req.url())
  })
  await board.press('Control+s')
  await page.getByRole('button', { name: '添加文本', exact: true }).click()
  await page.getByTestId('board-node').press('Enter')
  const title = page.getByLabel('节点名称', { exact: true })
  await title.fill('保留这一段')
  await title.press('Meta+s')
  await expect(title).toHaveValue('保留这一段')
  await page.getByRole('button', { name: '应用修改' }).click()
  await page.getByTestId('workspace-select').focus()
  await expect(page.getByTestId('workspace-select')).not.toBeFocused()
  await expect(page.getByRole('button', { name: '画布库', exact: true })).toBeDisabled()
  expect(writes).toEqual([])
  await page.route('**/document', (route) => route.abort('internetdisconnected'), { times: 1 })
  await board.press('Control+s')
  await expect(page.getByTestId('board-status')).toContainText('网络异常')
  await expect(board).toContainText('保留这一段')
  await page.getByRole('button', { name: '新建节点' }).press('Enter')
  await page.keyboard.press('Meta+s')
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  expect(writes).toHaveLength(2)
  const other = await page.context().newPage()
  await blockExternal(other, services.webBase, blocked)
  await other.goto(page.url())
  await expect(other.getByTestId('board')).toContainText('保留这一段')
  await other.getByRole('button', { name: '添加文本', exact: true }).click()
  await other.getByTestId('board-save').click()
  await expect(other.getByTestId('canvas-version')).toHaveText('v3')
  await other.close()
  await page.getByRole('button', { name: '添加图片', exact: true }).click()
  const conflict = page.waitForResponse((r) => r.url().endsWith('/document'))
  await board.press('Control+s')
  expect((await conflict).status()).toBe(412)
  await expect(page.getByTestId('board-status')).toContainText('画布项目版本已变化')
  await page.screenshot({ path: test.info().outputPath('conflict.png') })
  await expect(page.getByTestId('board-status')).toContainText('有未保存的修改')
  await expect(board.locator('[data-kind="image"][data-node]')).toHaveCount(1)
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  expect(writes).toHaveLength(3)
  // 文档真实版本冲突为 412，另用本地响应覆盖 409 后的草稿保护。
  await page.route(
    '**/document',
    (route) => route.fulfill({ status: 409, json: { code: 'CONFLICT', message: '模拟冲突，保留当前修改' } }),
    { times: 1 },
  )
  await board.press('Control+s')
  await expect(page.getByTestId('board-status')).toContainText('模拟冲突，保留当前修改')
  await expect(board.locator('[data-kind="image"][data-node]')).toHaveCount(1)
  await expect(page.getByTestId('canvas-version')).toHaveText('v2')
  expect(writes).toHaveLength(4)
  expect(blocked).toEqual([])
})

test('UI-004 已保存画布修改属性尚未应用，取消离开保留输入且不写入', async ({ page }) => {
  const { user, url, blocked } = await start(page, 'studio-properties')
  const draft = await create(user, '预演', true)
  await page.goto(url + '&canvasId=' + draft.id)
  const updates: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'PUT') updates.push(req.url())
  })
  const node = page.getByTestId('board-node').first()
  await node.focus()
  await node.getByRole('button', { name: '属性', exact: true }).press('Enter')
  const title = page.getByLabel('节点名称', { exact: true })
  await title.fill('尚未应用')
  await title.press('Control+s')
  const leaving = page.waitForEvent('dialog', { timeout: 5000 })
  const reload = page.evaluate(() => window.location.reload())
  const dialog = await leaving
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await reload
  await expect(title).toHaveValue('尚未应用')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('board-save')).toBeDisabled()
  expect(updates).toEqual([])
  expect(blocked).toEqual([])
})

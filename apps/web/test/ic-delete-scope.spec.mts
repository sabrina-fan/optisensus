import { expect, test, type Page } from '@playwright/test'
import { batchSuite, independent, projects } from './support/ic-canvas-batch.mts'
import {
  canvasPath,
  canvasesPath,
  openWorkspace,
  recordCanvasRequests,
  seedWorkspace,
  signInAs,
  doubleSubmit,
} from './support/ui-ic-canvas-archive-fixture.mts'
import { permissionApiRequest, createSessionAccount, inviteMember } from './support/permissions-web-api.mts'

const fixture = batchSuite('scope', 3)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const check = (page: Page, id: string) => page.locator('input[data-batch-id="' + id + '"]')
const list = (page: Page) => page.locator('input[data-batch-id]')

test('IC-DELETE-SCOPE 独立 HTML 三选二，删除只影响指定版本，未选画布可重开', async ({ page }) => {
  const state = fixture()
  await independent(page, state)
  const [a, b, c] = state.canvases
  await check(page, b!.id).check()
  await check(page, a!.id).check()
  const requests = recordCanvasRequests(page, state.workspaceId)
  await button(page, '删除选中').click()
  await expect(page.getByRole('dialog')).toContainText('选中的 2 张画布')
  await button(page, '取消').click()
  expect(requests).toEqual([])
  await button(page, '删除选中').click()
  await doubleSubmit(button(page, '确认删除'))
  await expect(page.locator('output')).toContainText('分镜 2 · 已删除')
  await expect(page.locator('output')).toContainText('分镜 1 · 已删除')
  await expect(list(page)).toHaveCount(1)
  expect(requests.filter((x) => x.startsWith('DELETE')).map((x) => x.split('/').at(-1))).toEqual([
    b!.id,
    a!.id,
  ])
  await page.reload()
  await expect(check(page, c!.id)).toBeVisible()
  await expect(list(page)).toHaveCount(1)
})

test('IC-DELETE-SCOPE 项目页取消零写入，逐项失败只重试未删项', async ({ page }, info) => {
  const base = fixture()
  const { workspace, ids } = await seedWorkspace(base, '山景', 3)
  const [a, b, c] = ids
  const requests = recordCanvasRequests(page, workspace)
  await projects(page, { ...base, workspaceId: workspace })
  await check(page, b!).check()
  await check(page, a!).check()
  const remove = button(page, '删除选中')
  const dialog = page.getByRole('dialog')
  await remove.click({ timeout: 6000 })
  await expect(dialog).toContainText('选中的 2 张画布')
  await button(page, '取消').click()
  expect(requests.filter((x) => x.startsWith('DELETE'))).toEqual([])
  await expect(list(page)).toHaveCount(3)
  let failed = false
  await page.route('**/canvases/' + a, async (route) => {
    if (failed || route.request().method() !== 'DELETE') return route.continue()
    failed = true
    await route.fulfill({ status: 503, json: { code: 'TEMPORARY', message: '暂时不可用' } })
  })
  await remove.click()
  await doubleSubmit(button(page, '确认删除'))
  await expect(dialog).toContainText('山景 画布 2 · 已删除')
  await expect(dialog).toContainText('山景 画布 1 · 未删除')
  await page.screenshot({ path: info.outputPath('retry.png') })
  await button(page, '重试失败项').click()
  await expect(dialog).toContainText('山景 画布 1 · 已删除')
  await button(page, '完成').click()
  await expect(list(page)).toHaveCount(1)
  await page.reload()
  await expect(check(page, c!)).toBeVisible()
  expect(requests.filter((x) => x.startsWith('DELETE')).map((x) => x.split('/').at(-1))).toEqual([b, a, a])
})

test('IC-DELETE-SCOPE 归档列表删除全部冻结范围，版本变化与后增画布保留', async ({ page }, info) => {
  const base = fixture()
  const { workspace, ids } = await seedWorkspace(base, '江景', 2)
  const { services, account } = base
  const requests = recordCanvasRequests(page, workspace)
  await openWorkspace(page, base, workspace, ids[0])
  await expect(page.getByTestId('canvas-detail')).toHaveAttribute('data-canvas-id', ids[0]!)
  await button(page, '删除全部').click({ timeout: 6000 })
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('全部 2 张画布')
  await expect(dialog).toContainText('江景')
  await page.screenshot({ path: info.outputPath('scope.png') })
  const renamed = await permissionApiRequest(services.apiBase, canvasPath(workspace, ids[1]!), {
    method: 'PATCH',
    cookie: account.cookie,
    body: { name: '雨后', expectedVersion: 1 },
  })
  expect(renamed.status).toBe(200)
  const created = await permissionApiRequest(services.apiBase, canvasesPath(workspace), {
    method: 'POST',
    cookie: account.cookie,
    body: { name: '新画布' },
  })
  expect(created.status).toBe(201)
  await doubleSubmit(button(page, '确认删除'))
  await expect(dialog).toContainText('江景 画布 1 · 已删除')
  await expect(dialog).toContainText('江景 画布 2 · 未删除')
  await button(page, '完成').click()
  await expect(page.getByTestId('canvas-item')).toHaveCount(2)
  await expect(page.getByTestId('canvas-item').filter({ hasText: '雨后' })).toBeVisible()
  await expect(page.getByTestId('canvas-item').filter({ hasText: '新画布' })).toBeVisible()
  await expect(check(page, ids[0]!)).toHaveCount(0)
  expect(requests.filter((x) => x.startsWith('DELETE')).map((x) => x.split('/').at(-1))).toEqual([ids[0]])
})

test('IC-DELETE-SCOPE 只读两处列表无删除入口', async ({ page }) => {
  const base = fixture()
  const { workspace, ids } = await seedWorkspace(base, '只读', 1)
  const api = base.services.apiBase
  const viewer = await createSessionAccount(api, 'scope-viewer@example.test', '只读')
  await inviteMember(api, base.account.cookie, workspace, viewer.email, 'viewer')
  await signInAs(page, base, viewer)
  for (const entry of ['projects', 'archive']) {
    if (entry === 'projects') await projects(page, { ...base, workspaceId: workspace })
    else await openWorkspace(page, base, workspace)
    await check(page, ids[0]!).check()
    await expect(button(page, '删除选中')).toHaveCount(0)
    await expect(button(page, '删除全部')).toHaveCount(0)
  }
})

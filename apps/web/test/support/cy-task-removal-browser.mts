import { test, type TestContext } from 'node:test'
import { chromium, expect, type Page, type Locator } from '@playwright/test'
import { resolve } from 'node:path'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  permissionApiRequest,
} from './permissions-web-api.mts'
import { root } from './identity-fixtures.mts'
import { blockExternal } from './identity-web-support.mts'
import { startEditApprovalWebServices } from './cy-006-edit-approval-web-services.mts'
import { startStudioWebServices, openStudio, uploadPdf } from './cy-011-book-studio-flow.mts'
import { prepareDraft } from './cy-015-book-studio-batch-flow.mts'

async function isolated(t: TestContext, web: string, origins: string[]) {
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1360, height: 920 } })
  const blocked: string[] = []
  await blockExternal(page, new URL(web).origin, blocked, origins)
  t.after(() => expect(blocked).toEqual([]))
  return page
}

async function viewerCheck(
  page: Page,
  s: { apiBase: string; workspaceId: string },
  testId: string,
  origins: string[],
) {
  const viewer = await createSessionAccount(s.apiBase, 'viewer-task@example.test', '任务只读成员')
  const cookie = (await page.context().cookies()).map((c) => c.name + '=' + c.value).join('; ')
  const invite = await inviteMember(s.apiBase, cookie, s.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(s.apiBase, viewer.cookie, invite)
  const tab = await page.context().browser()!.newPage()
  try {
    const blocked: string[] = []
    const url = new URL(page.url()).origin
    await blockExternal(tab, url, blocked, origins)
    const split = viewer.cookie.indexOf('=')
    await tab
      .context()
      .addCookies([{ name: viewer.cookie.slice(0, split), value: viewer.cookie.slice(split + 1), url }])
    await tab.goto(page.url())
    await expect(tab.getByTestId(testId).first()).toBeVisible()
    await expect(tab.getByRole('button', { name: '移除任务' })).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await tab.close()
  }
}

async function staleDialog(
  page: Page,
  s: Awaited<ReturnType<typeof startEditApprovalWebServices>>,
  id: string,
) {
  const trigger = page.getByRole('button', { name: '移除任务', exact: true })
  await trigger.click()
  const path =
    '/v1/workbench/workspaces/' +
    s.workspaceId +
    '/workbenches/cy/projects/' +
    s.projectId +
    '/edits/' +
    id +
    '/rechoose'
  const updated = await permissionApiRequest(s.apiBase, path, {
    method: 'POST',
    cookie: s.cookie,
    body: { version: 1 },
  })
  expect(updated.status).toBe(200)
  const dialog = page.getByRole('dialog', { name: '移除任务' })
  await dialog.getByRole('button', { name: '确认移除' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/更新|版本/u)
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.getByTestId('edit-list-item')).toHaveCount(1)
}

async function checkCard(page: Page, card: Locator, kind: string, version = 1) {
  const posts: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/remove')) posts.push(r.postDataJSON())
  })
  const trigger = card.getByRole('button', { name: '移除任务', exact: true })
  await expect(trigger).toBeVisible()
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '移除任务' })
  await expect(dialog).toContainText('不可撤销')
  await expect(dialog).toContainText('成片')
  await page.screenshot({ path: resolve(root, '.cache/cy-task-removal-1228', kind + '.png') })
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toBeHidden()
  expect(posts).toEqual([])
  await trigger.click()
  await dialog.getByRole('button', { name: '确认移除' }).click()
  await expect(dialog).toBeHidden()
  expect(posts).toEqual([{ confirmed: true, version }])
}

test('CY-008 移除当前审批后切换到同名流程并可清空列表', { timeout: 150000 }, async (t) => {
  const s = await startEditApprovalWebServices()
  t.after(() => s.close())
  const page = await isolated(
    t,
    s.webBase,
    [s.apiBase, s.platform.url].map((url) => new URL(url).origin),
  )
  await page.goto(s.webBase + '/login')
  await page.getByTestId('login-email').fill(s.email)
  await page.getByTestId('login-password').fill(s.password)
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.goto(
    s.webBase + '/workbench/cy/projects/' + s.projectId + '/edit-approvals?workspaceId=' + s.workspaceId,
  )
  await page.getByTestId('edit-options-snapshot-select').selectOption(s.snapshotId)
  const items = page.getByTestId('edit-list-item')
  for (const count of [1, 2]) {
    await page.getByTestId('edit-create-button').click()
    await expect(items).toHaveCount(count)
  }
  await viewerCheck(
    page,
    s,
    'edit-list-item',
    [s.apiBase, s.platform.url].map((url) => new URL(url).origin),
  )
  const id = await items.first().getAttribute('data-edit-id')
  await checkCard(page, items.last().locator('..'), 'edit')
  await expect(items).toHaveCount(1)
  await expect(items).toHaveAttribute('data-edit-id', id!)
  await expect(page.getByTestId('edit-detail')).toHaveAttribute('data-edit-id', id!)
  await staleDialog(page, s, id!)
  await page.reload()
  await expect(items).toHaveAttribute('data-version', '2')
  await checkCard(page, items.first().locator('..'), 'last', 2)
  await expect(page.getByTestId('edit-list-empty')).toBeVisible()
  await expect(page.getByTestId('edit-detail-empty')).toBeVisible()
})

test('CY-008 图书移除制作记录后成片仍可查', { timeout: 170000 }, async (t) => {
  const s = await startStudioWebServices()
  t.after(() => s.close())
  const page = await isolated(t, s.webBase, s.allowedOrigins)
  await openStudio(page, s)
  await uploadPdf(page)
  await prepareDraft(page)
  await page.getByTestId('creation-mode-smart').click()
  await page.getByTestId('creation-submit').click()
  const card = page.getByTestId('creation-run')
  await expect(card).toHaveAttribute('data-status', 'completed', { timeout: 90000 })
  await viewerCheck(page, s, 'creation-run', s.allowedOrigins)
  const run = await card.getAttribute('data-run-id')
  await checkCard(page, card, 'book')
  await expect(page.getByTestId('creation-no-runs')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('creation-no-runs')).toBeVisible()
  await expect(page.getByTestId('book-studio-export-creation')).toHaveAttribute('data-run-id', run!)
  await page.getByTestId('creation-mode-smart').click()
  await page.getByTestId('creation-batch-add').click()
  await page.getByTestId('creation-batch-enroll').uncheck()
  await page.getByTestId('creation-batch-submit').click()
  const total = page.getByTestId('creation-batch-total')
  await expect(total).toHaveText('总数 1', { timeout: 90000 })
  await expect(card).toHaveAttribute('data-status', 'completed')
  await checkCard(page, card, 'batch')
  await expect(page.getByTestId('creation-batch-run-item')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('creation-no-runs')).toBeVisible()
  await expect(total).toHaveText('总数 1')
  await expect(page.getByTestId('creation-batch-run-item')).toHaveCount(0)
})

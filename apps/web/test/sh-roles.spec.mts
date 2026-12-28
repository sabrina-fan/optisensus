import { expect, test, type Page } from '@playwright/test'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { grantEntitlement, createProject, permissionApiRequest } from './support/permissions-web-api.mts'

async function session(page: Page, s: ModelWebServices, cookie: string) {
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked)
  const split = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ url: s.webBase, name: cookie.slice(0, split), value: cookie.slice(split + 1) }])
  await page.goto(s.webBase + '/workbench')
  return blocked
}

async function roles(s: ModelWebServices, path: string, body?: unknown) {
  const response = await permissionApiRequest(
    s.apiBase,
    '/v1/workspaces/' + s.workspaceId + '/roles' + path,
    { cookie: s.adminCookie, method: body ? 'POST' : 'GET', body },
  )
  expect(response.status).toBe(200)
  return response.body
}

async function migrate(s: ModelWebServices) {
  await grantEntitlement(s.apiBase, s.ownerCookie, s.workspaceId, 'jm')
  const jm = await createProject(s.apiBase, s.ownerCookie, s.workspaceId, 'jm', '只读样例')
  const plan = await roles(s, '/preview')
  await roles(s, '/activate', { revision: plan.revision })
  const rows = plan.rows as { workbench: string; entitlementId: string; userId: string }[]
  async function set(workbench: string, role: string | null) {
    const entitlementId = rows.find((row) => row.workbench === workbench)?.entitlementId
    await roles(s, '/assign', { workbench, entitlementId, userId: s.memberUserId, role })
  }
  await set('ic', 'admin')
  await set('jm', 'viewer')
  return { set, projects: { ...s.projects, jm: jm.id } }
}

test('同一账号三台独立权限与旧会话降级', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const { set } = await migrate(s)
    const blocked = await session(page, s, s.memberCookie)
    const tile = (bench: string) =>
      page.locator('[data-testid="workbench-link"][data-workbench="' + bench + '"]')
    for (const [bench, label] of [
      ['ic', '工作台管理员'],
      ['cy', '普通用户'],
      ['jm', '只读用户'],
    ] as const) {
      await expect(tile(bench)).toContainText(label)
      await expect(tile(bench).getByRole('button', { name: /新建/ })).toHaveCount(bench === 'jm' ? 0 : 1)
    }
    await tile('cy').locator('a').first().click()
    await expect(page.getByTestId('detail-role')).toHaveText('普通用户')
    await set('cy', 'viewer')
    await page.getByRole('button', { name: /新建项目/ }).click()
    await page.getByRole('dialog').getByRole('textbox').fill('禁止落库')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /创建/ })
      .click()
    await expect(page.getByTestId('detail-role')).toHaveText('只读用户')
    await expect(page.getByRole('button', { name: /新建项目/ })).toHaveCount(0)
    await set('cy', null)
    await page.reload()
    await expect(page.getByTestId('detail-role')).toHaveCount(0)
    await page.goto(s.webBase + '/workbench')
    await expect(tile('ic')).toBeVisible()
    await expect(tile('cy')).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

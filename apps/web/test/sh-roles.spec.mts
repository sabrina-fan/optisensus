import { seedEntry, authorized } from './support/gallery-web-api.mts'
import {
  acceptInvitation,
  createSessionAccount,
  inviteMember,
  createWorkspace,
} from './support/permissions-web-api.mts'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { grantEntitlement, createProject, permissionApiRequest } from './support/permissions-web-api.mts'

async function session(page: Page, s: ModelWebServices, cookie: string) {
  const blocked: string[] = []
  await blockExternal(page, s.webBase, blocked)
  const split = cookie.indexOf('=')
  const name = cookie.slice(0, split)
  await page.context().addCookies([{ url: s.webBase, name, value: cookie.slice(split + 1) }])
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
const memberName = 'SH-004 普通成员'
async function revoke(target: Locator, s: ModelWebServices) {
  await expect(target.getByText(memberName, { exact: true })).toBeVisible()
  await expect(target.getByText(s.memberUserId, { exact: true })).toBeVisible()
  await expect(target).not.toContainText(s.memberEmail)
  await target.getByRole('combobox').selectOption('remove')
  await target.getByRole('button').click()
  await expect(target).toHaveCount(0)
}

test('平台管理预览及成员授权', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const outsider = await createSessionAccount(s.apiBase, 'other@example.test', '合成外部用户')
    const invitation = await inviteMember(s.apiBase, s.ownerCookie, s.workspaceId, outsider.email, 'admin')
    const blocked = await session(page, s, s.adminCookie)
    await page.getByRole('link', { name: '平台权限管理' }).click({ timeout: 5000 })
    await page.getByRole('link', { name: /SH-004 模型空间/ }).click()
    await expect(page.getByRole('heading', { name: '迁移预览' })).toBeVisible()
    await expect(page.getByText(memberName, { exact: true })).toHaveCount(2)
    await expect(page.getByText(s.memberUserId, { exact: true })).toHaveCount(2)
    await expect(page.getByText('所有者 → 工作台管理员', { exact: true })).toHaveCount(2)
    await expect(page.getByText('成员 → 普通用户', { exact: true })).toHaveCount(2)
    await narrow(page, 'preview')
    await expect(page.getByText(/待作废邀请 1 个/)).toBeVisible()
    await grantEntitlement(s.apiBase, s.ownerCookie, s.workspaceId, 'jm')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: '确认切换' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toContainText('授权依据已变化')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: '确认切换' }).click()
    const ic = page.getByTestId('opening-ic')
    await expect(ic).toBeVisible()
    const old = await permissionApiRequest(s.apiBase, '/v1/invitations/' + invitation + '/accept', {
      cookie: outsider.cookie,
      method: 'POST',
    })
    expect(old.status).toBe(404)
    const target = ic.locator('[data-user="' + s.memberUserId + '"]')
    await expect(target.getByRole('combobox')).toHaveValue('member')
    await revoke(target, s)
    await expect(ic).not.toContainText(memberName)
    await ic.getByLabel('授权邮箱').fill(s.memberEmail)
    await ic.getByLabel('个人角色').first().selectOption('admin')
    await ic.getByRole('button', { name: '授予权限' }).click()
    await expect(target.getByRole('combobox')).toHaveValue('admin')
    await narrow(page, 'platform')
    page.once('dialog', (dialog) => dialog.accept())
    await ic.getByRole('button', { name: '关闭工作台' }).click()
    await ic.getByRole('button', { name: '开通工作台' }).click()
    await expect(ic.getByRole('button', { name: '关闭工作台' })).toBeVisible()
    await expect(ic.locator('[data-user]')).toHaveCount(0)
    const check = await permissionApiRequest(
      s.apiBase,
      '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/ic/projects',
      { cookie: s.memberCookie },
    )
    expect(check.status).toBe(403)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

async function narrow(page: Page, label: string) {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const theme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.screenshot({ path: test.info().outputPath(label + '-' + theme + '.png'), fullPage: true })
  }
}

test('工作台管理员仅调本台已授权普通和只读成员', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const longName = 'Studio'.repeat(9)
    const user = await createSessionAccount(s.apiBase, 'long@example.test', longName)
    const invite = await inviteMember(s.apiBase, s.ownerCookie, s.workspaceId, user.email, 'viewer')
    await acceptInvitation(s.apiBase, user.cookie, invite)
    const other = await createSessionAccount(s.apiBase, 'else@example.test', '合成另空间')
    const otherSpace = await createWorkspace(s.apiBase, other.email, '隔离空间')
    await grantEntitlement(s.apiBase, other.cookie, otherSpace, 'ic')
    const { set } = await migrate(s)
    await set('ic', 'member')
    const blocked = await session(page, s, s.ownerCookie)
    await expect(page.getByText('隔离空间')).toHaveCount(0)
    await expect(page.getByRole('link', { name: '平台权限管理' })).toHaveCount(0)
    await page
      .locator('[data-testid="workbench-link"][data-workbench="ic"]')
      .getByRole('link', { name: '成员管理' })
      .click()
    const target = page.locator('[data-user="' + s.memberUserId + '"]')
    await expect(target.getByRole('combobox')).toHaveValue('member')
    await expect(page.getByTestId('opening-cy')).toHaveCount(0)
    await expect(page.getByLabel('授权邮箱')).toHaveCount(0)
    await expect(target.locator('option[value=admin]')).toHaveCount(0)
    await target.getByRole('combobox').selectOption('viewer')
    await target.getByRole('button').click()
    await expect(page.getByText('更改已保存。')).toBeVisible()
    await page.reload()
    await expect(target.getByRole('combobox')).toHaveValue('viewer')
    await expect(page.getByText('SH-004 管理员', { exact: true })).toBeVisible()
    await expect(page.getByText(longName, { exact: true })).toBeVisible()
    await narrow(page, 'members')
    await revoke(target, s)
    await expect(page.getByRole('main')).not.toContainText(memberName)
    await page.goto(s.webBase + '/workbench/ic?workspaceId=' + otherSpace)
    await expect(page.getByTestId('workbench-detail')).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('平台管理员保护与开通新空间', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const blocked = await session(page, s, s.adminCookie)
    await page.getByRole('link', { name: '平台权限管理' }).click()
    await page.getByText('账号与平台管理员').click()
    const form = page.getByRole('form', { name: '撤销平台管理员' })
    await form.getByLabel('账号邮箱').fill('platform-admin@example.test')
    page.once('dialog', (dialog) => dialog.accept())
    await form.getByRole('button').click()
    await expect(page.getByRole('main').getByRole('alert')).toContainText('必须保留至少一名有效平台管理员。')
    for (const label of ['任命平台管理员', '撤销平台管理员']) {
      const detail = page.locator('details').filter({ hasText: '账号与平台管理员' })
      if (!(await detail.evaluate((el) => el.hasAttribute('open')))) await detail.locator('summary').click()
      const account = page.getByRole('form', { name: label })
      await account.getByLabel('账号邮箱').fill(s.memberEmail)
      page.once('dialog', (dialog) => dialog.accept())
      const applied = page.waitForResponse(
        (reply) => reply.request().method() === 'POST' && reply.url().includes('/admin/roles'),
      )
      await account.getByRole('button').click()
      await applied
      await expect(page.getByText('更改已保存。')).toBeVisible()
      await page.goto(s.webBase + '/admin/roles')
    }
    await page.getByLabel('空间名称').fill('新建独立空间')
    await page.getByRole('button', { name: '新建空间' }).click()
    await page.getByRole('link', { name: /新建独立空间/ }).click()
    const jm = page.getByTestId('opening-jm')
    await jm.getByRole('button', { name: '开通工作台' }).click()
    await expect(jm.getByLabel('授权邮箱')).toBeVisible()
    await expect(jm.locator('[data-user]')).toHaveCount(0)
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})
function workflowUrl(s: ModelWebServices, key: string, project: string) {
  return `${s.webBase}/workbench/${key}/projects/${project}/workflows?workspaceId=${s.workspaceId}`
}
async function publishAsPlatform(
  page: Page,
  s: ModelWebServices,
  projects: Record<'ic' | 'cy' | 'jm', string>,
) {
  const forbidden: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.includes('/projects') && !path.endsWith('/workflows') && !path.includes('/workflows/'))
      forbidden.push(path)
    if (path.includes('/runs')) forbidden.push(path)
  })
  const blocked = await session(page, s, s.adminCookie)
  await page.getByRole('link', { name: '平台权限管理' }).click()
  await page.getByRole('link', { name: /SH-004 模型空间/ }).click()
  for (const key of ['cy', 'jm'] as const) {
    const panel = page.getByTestId('opening-' + key)
    await panel.getByLabel('项目编号').fill(projects[key], { timeout: 5000 })
    await panel.getByRole('button', { name: '维护工作流' }).click()
    await panel.getByRole('button', { name: '发布新工作流' }).click()
    await expect(panel.getByText('已发布版本 v1')).toBeVisible()
    await panel.getByRole('button', { name: '发布新版本' }).click()
    await expect(panel.getByText('已发布版本 v2')).toBeVisible()
    await expect(panel.getByRole('button', { name: '运行已发布版本' })).toHaveCount(0)
  }
  expect(forbidden).toEqual([])
  await page.goto(workflowUrl(s, 'cy', projects.cy))
  await expect(page.getByTestId('workflows-denied')).toBeVisible()
  return blocked
}
test('平台只维护定义，三台按授权发布、运行或只读', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const { projects, set } = await migrate(s)
    const blocked = await publishAsPlatform(page, s, projects)
    await page.context().clearCookies()
    const userBlocked = await session(page, s, s.memberCookie)
    for (const key of ['ic', 'jm', 'cy'] as const) {
      await page.goto(workflowUrl(s, key, projects[key]))
      await expect(page.getByTestId('workflow-sample')).toBeVisible()
      const create = page.getByRole('button', { name: '发布新工作流' })
      const run = page.getByRole('button', { name: '运行已发布版本' })
      if (key === 'ic') {
        await create.click()
        await expect(page.getByText('已发布版本 v1')).toBeVisible()
      } else {
        await expect(page.getByText('当前版本 v2')).toBeVisible()
        await expect(create).toHaveCount(0)
        await expect(page.getByTestId('workflow-start-run')).toBeDisabled()
      }
      if (key === 'jm') await expect(run).toHaveCount(0)
      else {
        await run.click()
        await expect(page.getByTestId('workflow-run')).toBeVisible()
      }
    }
    await set('cy', 'viewer')
    await page.getByRole('button', { name: '运行已发布版本' }).click()
    await expect(page.getByTestId('workflows-permission')).toHaveText('只读')
    expect([...blocked, ...userBlocked]).toEqual([])
  } finally {
    await s.close()
  }
})

test('普通用户可创作但不能改共享模板和节点映射', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const { set } = await migrate(s)
    await set('ic', 'member')
    const blocked = await session(page, s, s.memberCookie)
    await page.goto(s.webBase + '/workbench/cy?workspaceId=' + s.workspaceId)
    await page.getByRole('button', { name: '风格图鉴', exact: true }).click()
    await expect(page.getByTestId('gallery-template-name')).toBeDisabled()
    await page.goto(
      s.webBase + '/workbench/ic/projects/' + s.projects.ic + '/image-workflows?workspaceId=' + s.workspaceId,
    )
    await expect(page.getByTestId('image-workflow-template-select')).toBeDisabled()
    await expect(page.getByTestId('image-workflows-permission')).toContainText('可读写')
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('工作台管理员降级后的旧页面不能写图鉴共享模板', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    const { set } = await migrate(s)
    await set('cy', 'admin')
    await seedEntry(s.apiBase, s.ownerCookie, s.workspaceId, {
      entryKey: 'OPUS-001',
      library: 'opus',
      name: '合成',
      family: 'OPUS',
      note: '本机',
      coverSource: 'source',
      previewSource: 'source',
      authorization: authorized('LIC-OPUS-001'),
    })
    const blocked = await session(page, s, s.memberCookie)
    await page.goto(s.webBase + '/workbench/cy?workspaceId=' + s.workspaceId)
    await page.getByRole('button', { name: '风格图鉴', exact: true }).click()
    await page.getByTestId('gallery-template-name').fill('禁止写入')
    await page.getByTestId('gallery-template-entry').selectOption('OPUS-001')
    await set('cy', 'member')
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/gallery/templates') && r.request().method() === 'POST',
    )
    await page.getByTestId('gallery-template-create').click()
    expect((await response).status()).toBe(403)
    await expect(page.getByTestId('detail-role')).toHaveText('普通用户')
    await expect(page.getByTestId('gallery-template-name')).toBeDisabled()
    const read = await permissionApiRequest(
      s.apiBase,
      '/v1/workbench/workspaces/' + s.workspaceId + '/workbenches/cy/gallery/templates',
      { cookie: s.ownerCookie },
    )
    expect(read.status).toBe(200)
    expect(read.body.templates).toEqual([])
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('按台配置与无权空间不能回落到其他空间', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    await migrate(s)
    const blocked = await session(page, s, s.memberCookie)
    const base = s.webBase + '/workbench/settings/models?workspaceId='
    for (const key of ['ic', 'cy', 'jm']) {
      await page.goto(base + s.workspaceId + '&workbench=' + key)
      await expect(page.getByTestId('model-settings-permission')).toHaveAttribute(
        'data-can-manage',
        String(key === 'ic'),
      )
    }
    await page.goto(base + 'ws_not_authorized')
    await expect(page.getByTestId('model-settings-denied')).toBeVisible()
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

test('画布助手只接受指定授权空间，模型配置拒绝重复范围', async ({ page }) => {
  const s = await startModelWebServices()
  try {
    await migrate(s)
    const blocked = await session(page, s, s.memberCookie)
    const url = s.webBase + '/ic-010/assistant-lab?workspaceId='
    await page.goto(url + 'ws_missing')
    await expect(page.getByTestId('assistant-lab-denied')).toBeVisible()
    await page.goto(url + s.workspaceId)
    await expect(
      page
        .getByTestId('assistant-workspace-select')
        .locator('option:checked')
        .filter({ hasText: '工作台管理员' }),
    ).toHaveCount(1)
    await page.goto(
      s.webBase + '/workbench/settings/models?workspaceId=' + s.workspaceId + '&workspaceId=ws_missing',
    )
    await expect(page.getByTestId('model-settings-denied')).toBeVisible()
    expect(blocked).toEqual([])
  } finally {
    await s.close()
  }
})

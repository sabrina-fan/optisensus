import { expect, type Page } from '@playwright/test'
import { permissionPasswords } from './permissions-web-fixtures.mts'

const ROLE_TEXT = {
  owner: '所有者',
  admin: '管理员',
  member: '成员',
  viewer: '查看者',
} as const

type Role = keyof typeof ROLE_TEXT

type ExpectedWorkbench = {
  workbench: string
  label: string
  projectNames: string[]
  canWrite?: boolean
}

export type ExpectedOverview = {
  workspaceId: string
  workspaceName: string
  role: Role
  workbenches: ExpectedWorkbench[]
}

export type ExpectedDetail = {
  workspaceId: string
  workspaceName: string
  workbench: string
  label: string
  role: Role
  projectNames: string[]
  canWrite?: boolean
}

function canWriteForRole(role: Role): boolean {
  return role !== 'viewer'
}

export async function submitBrowserLogin(page: Page, webBase: string, email: string): Promise<void> {
  await page.context().clearCookies()
  await page.goto(`${webBase}/login`, { waitUntil: 'networkidle' })
  await submitLoginForm(page, email, permissionPasswords.changed)
}

export async function submitLoginForm(page: Page, email: string, password: string) {
  await page.getByTestId('login-email').fill(email)
  await page.getByTestId('login-password').fill(password)
  await page.getByTestId('login-submit').click()
}

// 既有流程从总览开始。单台成员先走详情页上的正式返回入口。
export async function returnToOverviewAfterLogin(page: Page): Promise<void> {
  await expect(page.getByTestId('workbench-page').or(page.getByTestId('workbench-detail'))).toBeVisible()
  if (await page.getByTestId('workbench-detail').isVisible()) {
    await page.getByRole('link', { name: '返回总览', exact: true }).click()
  }
}

export async function loginBrowserAccount(page: Page, webBase: string, email: string): Promise<void> {
  await submitBrowserLogin(page, webBase, email)
  await returnToOverviewAfterLogin(page)
  await expect(page).toHaveURL(/\/workbench$/u)
  await expect(page.getByTestId('workbench-user')).toContainText(email)
}

async function assertWorkbenchLink(
  workspace: ReturnType<Page['getByTestId']>,
  expected: ExpectedWorkbench,
  defaultCanWrite: boolean,
): Promise<void> {
  const canWrite = expected.canWrite ?? defaultCanWrite
  const link = workspace.locator(`[data-testid="workbench-link"][data-workbench="${expected.workbench}"]`)
  await expect(link).toHaveCount(1)
  await expect(link.getByTestId('workbench-link-label')).toHaveText(expected.label)
  await expect(link.getByTestId('workbench-permission')).toHaveAttribute('data-can-write', String(canWrite))
  await expect(link.getByTestId('workbench-permission')).toHaveText(canWrite ? '可读写' : '只读')
  const list = workspace.locator(`[data-testid="project-list"][data-workbench="${expected.workbench}"]`)
  await expect(list).toHaveCount(1)
  await expect(list).toHaveAttribute(
    'data-workspace-id',
    (await workspace.getAttribute('data-workspace-id'))!,
  )
  const projects = list.getByTestId('project-item')
  await expect(projects).toHaveCount(expected.projectNames.length)
  const names = await projects.allTextContents()
  expect(names.sort()).toEqual([...expected.projectNames].sort())
  for (const project of await projects.all()) {
    await expect(project).toHaveAttribute('data-can-write', String(canWrite))
  }
}

export async function assertOverview(page: Page, expected: ExpectedOverview): Promise<void> {
  await expect(page.getByTestId('workbench-page')).toBeVisible()
  await expect(page.getByTestId('workspace-item')).toHaveCount(1)
  const workspace = page.getByTestId('workspace-item')
  await expect(workspace).toHaveAttribute('data-workspace-id', expected.workspaceId)
  await expect(workspace).toHaveAttribute('data-role', expected.role)
  await expect(workspace.getByTestId('workspace-name')).toHaveText(expected.workspaceName)
  await expect(workspace.getByTestId('workspace-role')).toHaveAttribute('data-role', expected.role)
  await expect(workspace.getByTestId('workspace-role')).toHaveText(ROLE_TEXT[expected.role])
  await expect(workspace.getByTestId('workbench-link')).toHaveCount(expected.workbenches.length)
  const defaultCanWrite = canWriteForRole(expected.role)
  for (const item of expected.workbenches) {
    await assertWorkbenchLink(workspace, item, defaultCanWrite)
  }
}

export async function assertDetail(page: Page, expected: ExpectedDetail): Promise<void> {
  const card = page.getByTestId('workbench-detail')
  await expect(card).toBeVisible()
  await expect(card).toHaveAttribute('data-workspace-id', expected.workspaceId)
  await expect(card).toHaveAttribute('data-workbench', expected.workbench)
  await expect(card).toHaveAttribute('data-role', expected.role)
  await expect(page.getByTestId('detail-workspace-name')).toHaveText(expected.workspaceName)
  await expect(page.getByTestId('detail-workbench-label')).toHaveText(expected.label)
  await expect(page.getByTestId('detail-role')).toHaveAttribute('data-role', expected.role)
  await expect(page.getByTestId('detail-role')).toHaveText(ROLE_TEXT[expected.role])
  const canWrite = expected.canWrite ?? canWriteForRole(expected.role)
  await expect(page.getByTestId('detail-permission')).toHaveAttribute('data-can-write', String(canWrite))
  await expect(page.getByTestId('detail-permission')).toHaveText(canWrite ? '可读写' : '只读')
  const items = page.getByTestId('detail-project-item')
  await expect(items).toHaveCount(expected.projectNames.length)
  const names = await items.locator('span').first().allTextContents()
  expect(names.sort()).toEqual([...expected.projectNames].sort())
  const permissions = page.getByTestId('detail-project-permission')
  await expect(permissions).toHaveCount(expected.projectNames.length)
  for (const permission of await permissions.all()) {
    await expect(permission).toHaveAttribute('data-can-write', String(canWrite))
  }
}

export async function assertDeniedPage(page: Page, forbiddenTexts: readonly string[]): Promise<void> {
  await expect(page.getByTestId('workbench-denied')).toBeVisible()
  await expect(page.getByTestId('workbench-denied')).toContainText('无权访问该工作台')
  await expect(page.getByTestId('workbench-detail')).toHaveCount(0)
  const content = await page.locator('body').innerText()
  for (const text of forbiddenTexts) {
    expect(content, `拒绝页不得泄露对象元数据 ${text}`).not.toContain(text)
  }
}

export async function assertBodyExcludes(page: Page, texts: readonly string[]): Promise<void> {
  const content = await page.locator('body').innerText()
  for (const text of texts) {
    expect(content, `页面不得显示未授权内容 ${text}`).not.toContain(text)
  }
}

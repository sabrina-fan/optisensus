import { expect, test, type Page } from '@playwright/test'
import { blockExternal } from './support/identity-web-support.mts'
import { startModelWebServices, type ModelWebServices } from './support/sh-004-models-web-services.mts'
import { assertPageHealthy } from './support/ui-001-layout-audit.mts'

let services: ModelWebServices

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  services = await startModelWebServices()
})

test.afterAll(async () => {
  await services?.close()
})

async function addSession(page: Page, cookie: string): Promise<void> {
  const split = cookie.indexOf('=')
  await page
    .context()
    .addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: services.webBase }])
}

async function assertLayout(page: Page, title: string) {
  const root = page.getByTestId('admin-roles-layout')
  await expect(root).toBeVisible()
  await expect(root).toHaveAttribute('data-mode', 'embedded')
  await expect(root).toHaveAttribute('data-container', 'none')
  expect(await root.evaluate((el) => getComputedStyle(el).containerType)).toBe('normal')
  const layout = page.locator('[data-layout="management"]')
  await expect(layout).toBeVisible()
  await expect(layout).toHaveAttribute('data-scroll', 'flow')
  await expect(layout).toHaveAttribute('data-mode', 'embedded')
  await expect(layout).toHaveAttribute('data-container', 'none')
  await expect(layout.getByRole('heading', { level: 1, name: title })).toBeVisible()
  const region = layout.getByRole('region', { name: title })
  await expect(region).toBeVisible()
  await expect(region.getByRole('heading', { level: 1 })).toHaveCount(0)
  return { layout, region }
}

test('平台权限页由 management 布局承载页头提示与目录和空间内容', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await addSession(page, services.adminCookie)
  await page.goto(services.webBase + '/admin/roles?notice=done', { waitUntil: 'networkidle' })
  const { layout, region } = await assertLayout(page, '平台权限管理')
  await expect(layout.getByRole('status')).toHaveText('更改已保存。')
  await expect(region.getByRole('link', { name: '视频估价' })).toBeVisible()
  await expect(region.getByRole('region', { name: '密码重置审核' })).toBeVisible()
  await expect(region.getByRole('heading', { name: '工作空间' })).toBeVisible()
  const summary = region.locator('summary', { hasText: '账号与平台管理员' })
  await summary.focus()
  await summary.press('Enter')
  const grant = region.getByRole('form', { name: '任命平台管理员' })
  await expect(grant).toBeVisible()
  await expect(region.getByRole('form', { name: '撤销平台管理员' })).toBeVisible()
  const dialogs: string[] = []
  page.once('dialog', (dialog) => {
    dialogs.push(dialog.message())
    return dialog.dismiss()
  })
  await grant.getByLabel('账号邮箱').fill(services.memberEmail)
  await grant.getByRole('button', { name: '任命平台管理员' }).press('Enter')
  expect(dialogs[0]).toContain('任命平台管理员')
  await expect(page).toHaveURL(/\/admin\/roles\?notice=done$/u)
  await page.goto(services.webBase + '/admin/roles', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: /SH-004 模型空间/ }).click()
  await expect(page).toHaveURL(/\/admin\/roles\?space=/u)
  const space = await assertLayout(page, '平台权限管理')
  await expect(space.region.getByRole('link', { name: /全部空间/ })).toBeVisible()
  for (const key of ['ic', 'cy', 'jm']) {
    await expect(space.region.getByTestId('opening-' + key)).toBeVisible()
  }
  expect(blocked).toEqual([])
})

test('权限页普通成员与匿名访问保持拒绝，窄屏布局无遮挡和横向溢出', async ({ page }) => {
  const blocked: string[] = []
  await blockExternal(page, services.webBase, blocked)
  await addSession(page, services.memberCookie)
  await page.goto(services.webBase + '/admin/roles', { waitUntil: 'networkidle' })
  await expect(page).toHaveURL(/\/workbench$/u)
  await page.context().clearCookies()
  await page.goto(services.webBase + '/admin/roles', { waitUntil: 'networkidle' })
  await expect(page).toHaveURL(/\/login$/u)
  await addSession(page, services.adminCookie)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(services.webBase + '/admin/roles', { waitUntil: 'networkidle' })
  await assertLayout(page, '平台权限管理')
  await assertPageHealthy(page, '权限页窄屏')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  expect(blocked).toEqual([])
})

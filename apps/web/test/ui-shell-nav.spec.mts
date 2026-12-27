import { expect, test, type Locator } from '@playwright/test'
import { startWebServices, type WebServices } from './support/identity-web-services.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { createWorkspace, grantEntitlement } from './support/permissions-web-api.mts'
import { loginBrowserAccount } from './support/permissions-web-browser.mts'
import { prepareWebPermissions, type WebPermissionData } from './support/permissions-web-setup.mts'

let services: WebServices
let data: WebPermissionData

test.beforeAll(async () => {
  services = await startWebServices()
  data = await prepareWebPermissions(services.apiBase)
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

function reachable(control: Locator) {
  return control.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(left + width / 2, top + height / 2))
  })
}

test('UI-003 跳转链接获焦时切换宽度，菜单仍能打开，退出归焦，回车跳到正文', async ({ page }) => {
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const skip = page.getByRole('link', { name: '跳到主要内容' })
  const menu = page.getByTestId('nav-toggle')
  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  for (const width of [768, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(menu).toBeVisible()
    expect(await reachable(skip)).toBe(true)
    expect(await reachable(menu)).toBe(true)
  }
  await menu.click()
  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await expect(nav.getByRole('link').first()).toBeFocused()
  await expect(nav.locator('a[data-nav-workbench]')).toContainText(['无限画布', 'CY·Studio', '即梦工作台'])
  for (const kind of ['ic', 'cy', 'jm']) {
    await expect(nav.locator('a[href^="/workbench/' + kind + '?"]')).toHaveAttribute(
      'href',
      '/workbench/' + kind + '?workspaceId=' + data.workspaces.multi,
    )
  }
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(skip).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
})

test('UI-003 登录页桌面分栏、窄屏上下排布，切换主题和尺寸保留表单', async ({ page }) => {
  await page.goto(services.webBase + '/login')
  const art = page.getByRole('img', { name: '沙丘暮色样片' })
  const email = page.getByTestId('login-email')
  const submit = page.getByTestId('login-submit')
  await email.fill('creator@example.test')
  await expect(art).toBeVisible()
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 844 })
    const a = await art.boundingBox()
    const f = await email.boundingBox()
    if (!a || !f) throw new Error('登录插画或表单未布局')
    if (width > 860) {
      expect(a.width / width).toBeCloseTo(0.525, 2)
      expect(f.x).toBeGreaterThan(a.x + a.width)
      expect(f.width).toBeLessThanOrEqual(380)
    } else {
      expect(a.y + a.height).toBeLessThanOrEqual(f.y)
    }
    await page.getByTestId('theme-toggle').click()
    await expect(email).toHaveValue('creator@example.test')
    await expect(submit).toBeInViewport({ ratio: 1 })
    expect(await reachable(submit)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})

test('UI-003 桌面紧凑顶栏只显示授权工作台，三台共享同一行且正文居中', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const header = page.getByRole('banner').first()
  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  const main = page.getByRole('main')
  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 900 })
    const bar = await header.boundingBox()
    const content = await main.boundingBox()
    if (!bar || !content) throw new Error('未找到公共顶栏或正文')
    expect(bar.height).toBeLessThanOrEqual(56)
    expect(Math.abs(content.x * 2 + content.width - width)).toBeLessThan(2)
    for (const name of ['无限画布', 'CY·Studio', '即梦工作台']) {
      const link = nav.getByRole('link', { name: new RegExp(name, 'u') })
      await expect(link).toBeVisible()
      expect(await reachable(link)).toBe(true)
      expect((await link.boundingBox())?.y).toBeLessThan(bar.y + bar.height)
    }
  }
  await loginBrowserAccount(page, services.webBase, data.accounts.ic.email)
  await expect(nav.locator('a[data-nav-workbench]')).toHaveCount(1)
  await expect(nav.getByRole('link', { name: /无限画布/u })).toBeVisible()
})

test('UI-003 多空间切换导航只保留所选空间的链接，跨宽度收起后不残留遮罩', async ({ page }) => {
  const { apiBase, webBase } = services
  const account = data.accounts.invitee
  const a = await createWorkspace(apiBase, account.email, '海岸剪辑')
  const b = await createWorkspace(apiBase, account.email, '海岸口播')
  await grantEntitlement(apiBase, account.cookie, a, 'cy')
  await grantEntitlement(apiBase, account.cookie, b, 'jm')
  await loginBrowserAccount(page, webBase, account.email)
  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  const select = nav.getByRole('combobox', { name: '切换工作空间导航' })
  await select.selectOption(a)
  await expect(nav.getByRole('link', { name: /CY·Studio/u })).toHaveAttribute(
    'href',
    '/workbench/cy?workspaceId=' + a,
  )
  await expect(nav.getByRole('link', { name: /即梦工作台/u })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  const menu = page.getByTestId('nav-toggle')
  await menu.click()
  await select.selectOption(b)
  await expect(nav.getByRole('link', { name: /CY·Studio/u })).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  const jm = nav.getByRole('link', { name: /即梦工作台/u })
  await jm.click()
  await expect(page.getByTestId('workbench-detail')).toHaveAttribute('data-workspace-id', b)
  await expect(jm).toHaveAttribute('aria-current', 'page')
  await expect(select).toHaveValue(b)
})

test('UI-003 窄屏抽屉双向循环焦点并阻止程序聚焦背景，关闭后恢复操作', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const menu = page.getByTestId('nav-toggle')
  const links = page.getByRole('navigation', { name: '工作台切换与导航' }).getByRole('link')
  const theme = page.getByTestId('theme-toggle')
  const signOut = page.getByTestId('sign-out-button')
  await menu.press('Enter')
  await expect(links.first()).toBeFocused()
  for (const i of [1, 2, 3, 0]) {
    await page.keyboard.press('Tab')
    await expect(links.nth(i)).toBeFocused()
  }
  await page.keyboard.press('Shift+Tab')
  await expect(links.last()).toBeFocused()
  for (const target of [theme, signOut, page.locator('main')]) {
    await target.evaluate((el) => el.focus())
    await expect(links.last()).toBeFocused()
  }
  await page.mouse.click(365, 410)
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await menu.click()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  const preference = await theme.getAttribute('data-theme-preference')
  await theme.click()
  await expect(theme).not.toHaveAttribute('data-theme-preference', preference ?? '')
  await signOut.click()
  await expect(page.getByTestId('login-email')).toBeVisible()
})

test('UI-003 抽屉切为桌面后焦点仍在导航，窄屏键盘切路由后背景恢复', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loginBrowserAccount(page, services.webBase, data.accounts.multi.email)
  const menu = page.getByTestId('nav-toggle')
  const nav = page.getByRole('navigation', { name: '工作台切换与导航' })
  await menu.click()
  await expect(nav.getByRole('link').first()).toBeFocused()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('link').first()).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await menu.press('Enter')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('workbench-detail')).toHaveAttribute(
    'data-workspace-id',
    data.workspaces.multi,
  )
  await expect(page).toHaveURL(services.webBase + '/workbench/jm?workspaceId=' + data.workspaces.multi)
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(nav).toBeHidden()
  await page.getByTestId('theme-toggle').focus()
  await expect(page.getByTestId('theme-toggle')).toBeFocused()
})
